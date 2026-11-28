#!/usr/bin/env python3
"""Pre-submission audit for a hackathon repo.

Usage:
  python submission_audit.py --repo . [--start 2026-10-10T00:00:00+00:00] [--end 2026-11-02T23:59:00-08:00]

Checks (read-only, never modifies the repo):
  - README exists and has key sections, demo/video and live links
  - LICENSE present
  - .env-style files tracked by git, and likely secrets in tracked files
  - .env.example present when code reads environment variables
  - placeholder text left in docs/UI (lorem ipsum, TODO in README, <...> template slots)
  - commits outside the hackathon window (pre-existing code disclosure risk)
  - contract addresses mentioned in README (evidence for Web3 judges)
Exit code 1 if any FAIL, else 0.
"""
import argparse
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

SECRET_PATTERNS = [
    (re.compile(r"-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----"), "PEM private key"),
    (re.compile(r"\bsk-(?:ant-|proj-)?[A-Za-z0-9_\-]{20,}"), "API secret key (sk-...)"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "AWS access key"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}"), "GitHub token"),
    (re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}"), "Slack token"),
    (re.compile(r"(?i)(private[_-]?key|mnemonic|seed[_-]?phrase)\s*[:=]\s*['\"]?(0x)?[0-9a-fA-F]{64}"), "hex private key assignment"),
    (re.compile(r"(?i)(mnemonic|seed[_-]?phrase)\s*[:=]\s*['\"]([a-z]+\s){11,23}[a-z]+"), "seed phrase"),
]
TEXT_EXT = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".sol", ".rs", ".go", ".json", ".toml",
            ".yaml", ".yml", ".md", ".env", ".sh", ".txt", ".html", ".css", ".move"}
README_SECTIONS = {
    "how it works": r"how it works|architecture",
    "run locally": r"run locally|getting started|quick ?start|setup|installation",
    "sponsor / built with": r"sponsor|built with|integration|powered by",
    "real vs simulated or limitations": r"real vs|simulated|limitations|known issues",
    "built during hackathon": r"built during|during the hackathon|hackathon scope|what we built",
}

results = []


def add(level, msg):
    results.append((level, msg))


def git(repo, *args):
    try:
        out = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, timeout=60)
        return out.stdout if out.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def tracked_files(repo: Path):
    out = git(repo, "ls-files")
    if out is None:
        add("WARN", "Not a git repository (or git unavailable): cannot check tracked files or commit window.")
        return [p for p in repo.rglob("*") if p.is_file() and "node_modules" not in p.parts and ".git" not in p.parts]
    return [repo / line for line in out.splitlines() if line]


def parse_dt(v):
    return datetime.fromisoformat(v.replace("Z", "+00:00")) if v else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=".")
    ap.add_argument("--start", help="Hackathon start, ISO 8601 with offset")
    ap.add_argument("--end", help="Submission deadline, ISO 8601 with offset")
    a = ap.parse_args()
    repo = Path(a.repo).resolve()
    if not repo.is_dir():
        sys.exit(f"{repo} is not a directory")

    files = tracked_files(repo)
    rel = {str(f.relative_to(repo)) for f in files}

    # README
    readme = next((repo / n for n in ("README.md", "readme.md", "Readme.md") if (repo / n).exists()), None)
    if not readme:
        add("FAIL", "No README.md. Judges read this first.")
        text = ""
    else:
        text = readme.read_text(errors="ignore")
        low = text.lower()
        first = "\n".join(text.splitlines()[:25]).lower()
        for name, pat in README_SECTIONS.items():
            if not re.search(pat, low):
                add("WARN", f"README missing a '{name}' section.")
        if not re.search(r"youtu\.?be|loom\.com|vimeo\.com|video", first):
            add("WARN", "No demo video link in the first 25 lines of README.")
        if not re.search(r"https?://(?!github\.com)[^\s)]+", first):
            add("WARN", "No live app link in the first 25 lines of README.")
        if len(text.split()) < 150:
            add("WARN", f"README is short ({len(text.split())} words); judges use it to assess depth.")
        # Template slots like <Project Name> are case-sensitive (re.I would also match HTML tags like <picture>).
        if re.search(r"<[A-Z][A-Za-z ]{2,30}>", text) or re.search(r"\bTODO\b|\bTBD\b|lorem ipsum", text, re.I):
            add("FAIL", "README contains placeholders (<...>, TODO, TBD or lorem ipsum).")
        evm = re.findall(r"\b0x[a-fA-F0-9]{40}\b", text)
        if evm or re.search(r"(?i)program id|contract address", text):
            add("PASS", f"README lists on-chain addresses ({len(set(evm))} EVM-style).")
        elif re.search(r"(?i)solidity|foundry|hardhat|anchor|contract", low):
            add("WARN", "Project mentions contracts but README lists no deployed addresses/explorer links.")

    # License
    if not any(Path(r).name.upper().startswith(("LICENSE", "LICENCE", "COPYING")) for r in rel):
        add("WARN", "No LICENSE file. Many hackathons require an open-source license.")

    # Env files and secrets
    env_tracked = [r for r in rel if re.search(r"(^|/)\.env(\.[^/]*)?$", r) and not r.endswith((".example", ".sample", ".template"))]
    if env_tracked:
        add("FAIL", f"Env files tracked by git: {', '.join(sorted(env_tracked))}. Remove and rotate any keys in them.")
    reads_env = False
    hits = []
    for f in files:
        if f.suffix.lower() not in TEXT_EXT and not f.name.startswith(".env"):
            continue
        if "node_modules" in f.parts or "forge-std" in f.parts:
            continue
        try:
            if f.stat().st_size > 1_000_000:
                continue
            content = f.read_text(errors="ignore")
        except OSError:
            continue
        if re.search(r"process\.env|os\.environ|getenv|import\.meta\.env|vm\.env", content):
            reads_env = True
        if f.name.endswith((".example", ".sample", ".template")):
            continue
        for pat, label in SECRET_PATTERNS:
            if pat.search(content):
                hits.append(f"{f.relative_to(repo)} ({label})")
    if hits:
        add("FAIL", "Possible secrets committed: " + "; ".join(sorted(set(hits))[:10]))
    else:
        add("PASS", "No obvious secrets found in tracked files.")
    if reads_env and not any(r.endswith((".env.example", ".env.sample", ".env.template")) for r in rel):
        add("WARN", "Code reads environment variables but there is no .env.example.")

    # Placeholders in source/UI
    ph = []
    for f in files:
        if f.suffix.lower() in {".tsx", ".jsx", ".html", ".vue", ".svelte"}:
            try:
                if re.search(r"lorem ipsum|Your App Name|Acme Inc", f.read_text(errors="ignore"), re.I):
                    ph.append(str(f.relative_to(repo)))
            except OSError:
                pass
    if ph:
        add("WARN", "Template placeholder text in UI files: " + ", ".join(ph[:8]))

    # Commit window
    start, end = parse_dt(a.start), parse_dt(a.end)
    if start or end:
        log = git(repo, "log", "--format=%H|%aI|%s")
        if log:
            before, after = [], []
            for line in log.splitlines():
                h, d, s = line.split("|", 2)
                dt = datetime.fromisoformat(d)
                if start and dt < start:
                    before.append((h[:8], d[:10], s[:60]))
                if end and dt > end:
                    after.append((h[:8], d[:10], s[:60]))
            total = len(log.splitlines())
            if before:
                add("WARN", f"{len(before)}/{total} commits predate the hackathon start (oldest: {before[-1][1]}). "
                            "If rules forbid pre-existing code, disclose it and describe what was built during the event.")
            else:
                add("PASS", f"All {total} commits are after the hackathon start.")
            if after:
                add("FAIL", f"{len(after)} commits are after the deadline; judges may evaluate the deadline snapshot or disqualify.")
        else:
            add("WARN", "Could not read git log for the commit-window check.")
    else:
        add("INFO", "Pass --start/--end to check commits against the hackathon window.")

    order = {"FAIL": 0, "WARN": 1, "INFO": 2, "PASS": 3}
    for level, msg in sorted(results, key=lambda r: order[r[0]]):
        print(f"[{level}] {msg}")
    fails = sum(1 for l, _ in results if l == "FAIL")
    warns = sum(1 for l, _ in results if l == "WARN")
    print(f"\nSummary: {fails} FAIL, {warns} WARN. " + ("Fix FAIL items before submitting." if fails else "No blocking issues found by the script; still run the manual checklist."))
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
