# M6 report: README, security story, demo script, submission pack

Date: 28 Nov 2026 (written 18:35 EAT). All times below are Africa/Nairobi (EAT, UTC+3).

**Verdict: GO WITH CHANGES** for recording and submitting. The documents, checks and audit are done. The one blocking
item is in your hands: the first live call through the outbound agent (Part 0) has not happened. It is step 1 of the
recording plan, with a labeled fallback.

## 1. Part 0: prove the call

| Step | Result |
|---|---|
| Warm the server | Done. `/healthz` at 14:54, 14:55, 14:56, 14:57 UTC: all `{"ok":true,"rpc":true,"operator_sol":1.26558876,"low_balance":false}` |
| Operator SOL above 1 | Yes, 1.266 SOL |
| Supabase project active | Yes, `dialo` is `ACTIVE_HEALTHY` |
| Live `call-me.ts` call to the enrolled phone | **Not run.** You answered "Can't take a call". |
| `get_balance` returns the user's vault | **Not observed** |
| "Sent 1 test USDC to Abebe." by keypad PIN | **Not observed.** No conversation id, no signature |
| Dashboard row within seconds | **Not observed** for this path (observed for HTTP-driven sends in M4 and M5) |
| Transcript review (PIN redacted, no address) | **Not run** for this path (done for the M3 call: PIN shown as `<REDACTED>`, never repeated) |

**Fallback, per the brief:** the documents say plainly that the outbound "Dialo calls you" agent is configured,
read back from ElevenLabs and lint-tested, but **not yet proven on a live call**. The only live call so far (M3,
`conv_1801m8gj4jnpecsaf0zk3z9fqa7d`) acted as the Twilio number's demo vault `2hzH…U5rC`.

- `docs/DEMO_SCRIPT.md` is **gated**: its recording plan starts with this test call.
- If the test call fails, `scripts/call-me.ts <phone> --demo-vault` reproduces the M3 behaviour. That mode uses the
  inbound agent, so whoever answers acts as the Twilio number's vault. The script prints a warning, and the demo script
  requires the overlay **"Demo vault, not my number"** and a spoken line. **If you use it, the video must say so.**

Code change for this, outside the "must not change" list: `scripts/call-me.ts` gained the `--demo-vault` flag (it
picks the inbound agent and prints the warning). Root `tsc` (which covers `scripts/`) and prettier pass, and it still refuses an unenrolled number. It changes no agent, tool or server
behavior.

## 2. Part 1: fresh-clone test

A clean `git clone https://github.com/lijnati/Dialo.git` at `fa421c4` (M5 head), into an empty directory, using only
`--frozen-lockfile` installs and no `.env` files:

| Command | Result |
|---|---|
| `cd server && pnpm install --frozen-lockfile` | exit 0 |
| `pnpm typecheck`, `pnpm lint` | exit 0 |
| `pnpm test` | **94 passed** |
| `pnpm build` | exit 0 |
| `cd web && pnpm install --frozen-lockfile` | exit 0 |
| `pnpm typecheck`, `pnpm lint` | exit 0 |
| `pnpm test` | **38 passed** |
| `pnpm build` | compiled; bundle secret scan **3 passed** |
| root `yarn install --frozen-lockfile` (WSL) | exit 0 (16 min on a Windows-mounted disk) |
| `anchor build` (WSL) | exit 0 (9 min 46 s cold compile) |
| `anchor test --skip-build` (WSL) | **46 passing** |
| root `tsc -p tsconfig.json` (WSL) | no errors |
| root `prettier --check` (WSL) | **failed on 13 files**, fixed (below) |
| `pnpm golden-path` | **not run in the clone**: it needs the team's admin and operator keys. It passed in the working repo at 11:43 UTC with 0 RPC 429s (M5) |

**Prerequisites found:**

- Node 22+ and pnpm 11 for server and web.
- Rust, Solana CLI and Anchor CLI 1.2.2 with yarn 1.x for the program. On Windows, run these in WSL; the root
  `node_modules` bin shims do not run from Git Bash.

**Documentation fixes made:**

- The README's "Run locally" section states these prerequisites. It says the tests need no secrets, and that
  `golden-path` needs your own keys.
- The README explains how to point a local dashboard at the public devnet values.

**Slow but not broken:** ESLint in `web/` took several minutes in the temp directory, against seconds in the working
repo, most likely antivirus scanning of `%TEMP%`. It passed.

**One real failure, fixed: line endings.** The repository stores LF, but a Windows clone with `core.autocrlf=true`
checks files out with CRLF, and `prettier --check` then flags 13 files. Added `.gitattributes` (`* text=auto eol=lf`,
images and `.so` binary). With it, the same clone re-checked out LF and printed "All matched files use Prettier code
style!". No file content changed (the index was already all LF).

**Discrepancy, not fixed: compute units.** The fresh-clone build measured `transfer CU: 22702`; M1 and the working
repo's build measured 15,202. Both are under the 100,000 the test asserts. The cause is not known (likely a different
SBF toolchain or cache: the working repo printed "platform-tools (v1.58) is not installed"). The README and SUBMISSION
now give both numbers.

**Program id in a fresh clone:** `anchor keys list` shows a new random keypair (`4QYk…`), because
`target/deploy/dialo-keypair.json` is gitignored. Tests still pass (LiteSVM loads the program at the declared id).
Judges must not run `anchor keys sync` or deploy expecting the devnet address; the README says the devnet program is
`GzuuX…`.

Apart from prettier, no command failed. No env var was needed for tests or builds. The "Verify without running anything" table in the
README links the program, the config PDA, the mint, both demo vaults, and 7 transactions from M1, M3, M4 and M5.

## 3. Files written

| File | Words | Notes |
|---|---|---|
| `README.md` | 2,141 | First screen: name, tagline, problem/solution, `[VIDEO_URL]`, dashboard, program id, sponsors. Mermaid diagram + `docs/img/architecture.png` |
| `docs/SECURITY.md` | 1,444 | 8 attackers, each with tests or transactions. Slightly over 2 pages. |
| `docs/DEMO_SCRIPT.md` | 1,324 | **Narration: 359 words** (counted by script over the narration column), 8 segments, every overlay 6 words or fewer |
| `docs/SUBMISSION.md` | 1,563 | All form answers, sponsor evidence table with file and line links |
| `LICENSE` | | MIT |
| `.gitattributes` | | LF line endings on every OS (fixes prettier on Windows clones) |
| `docs/architecture.mmd` | | Mermaid source of the diagram |
| `scripts/submission_audit.py` | | added on request before M6 |

No em dashes and no emoji in any of the four documents (checked by script).

## 4. Submission audit (real output)

Before (working tree after M5, no README):

```
[FAIL] No README.md. Judges read this first.
[WARN] No LICENSE file. Many hackathons require an open-source license.
[PASS] No obvious secrets found in tracked files.
[PASS] All 41 commits are after the hackathon start.

Summary: 1 FAIL, 1 WARN. Fix FAIL items before submitting.
```

After writing the docs, before fixes (`--start 2026-11-27T00:00:00+03:00`):

```
[WARN] README missing a 'run locally' section.
[WARN] No LICENSE file. Many hackathons require an open-source license.
[PASS] README lists on-chain addresses (0 EVM-style).
[PASS] No obvious secrets found in tracked files.
[PASS] All 41 commits are after the hackathon start.

Summary: 0 FAIL, 2 WARN. No blocking issues found by the script; still run the manual checklist.
```

The heading was renamed to "Run locally". LICENSE was only untracked; the script reads tracked files. After the fix,
with the new files tracked:

```
[PASS] README lists on-chain addresses (0 EVM-style).
[PASS] No obvious secrets found in tracked files.
[PASS] All 41 commits are after the hackathon start.

Summary: 0 FAIL, 0 WARN. No blocking issues found by the script; still run the manual checklist.
```

**The deadline window check was skipped:** no deadline was given, so `--end` was not passed. Re-run it with the
confirmed deadline, for example `--end 2026-11-29T16:00:00+03:00` if that is right.

**Repo hygiene (M5 Part G, re-run on the final tree and history):**

- Tracked: no `.env*` other than `.env.example`, and no keypair or `.pem` files.
- Files ever added to history matching env/keypair: only `.env.example`.
- None of the 12 live secret values from the local `server/.env` and `web/.env.local` appears in history or in any file
  about to be committed (new docs and scripts included).

## 5. Skeptical judge review

The published judging criteria are unknown, so these use generic criteria (out of 10).

| Judge | Idea | Execution | Use of Solana | Demo | Polish | Single biggest weakness |
|---|---|---|---|---|---|---|
| Sponsor DevRel engineer | 8 | 7 | 8 | 5 | 7 | The headline flow ("Dialo calls you" as your own wallet) has not run live with the new agent; the one live call acted as the Twilio number's vault |
| Senior engineer | 7 | 8 | 8 | 5 | 7 | Trust still rests on one upgrade key, and PIN digits pass through the voice platform's tool-call records |
| Product judge | 8 | 6 | 6 | 4 | 6 | No user evidence: the audience is a hypothesis, and fees, on-ramps and enrollment for a real user are not addressed |

Demo scores are low because no video exists yet; they depend entirely on the recording.

**Fixes ranked by value per hour** (all fit in the remaining time):

1. The test call, then the recording (the demo score hinges on it). About 2 to 3 hours, yours.
2. Make the repo public, if the rules allow or require it. Every code link in SUBMISSION.md 404s for judges until then.
   2 minutes.
3. Paste `[VIDEO_URL]` into the README and SUBMISSION, and fill the `[UNKNOWN]` fields from the form. 15 minutes.
4. Take fresh dashboard screenshots after the recording. The current main screenshot is the M4 build, which still shows
   the older wording ("Waiting period started…"). 15 minutes.
5. Add an external keep-warm ping on `/healthz` (for example UptimeRobot, every 5 minutes) for the judging period.
   10 minutes.

## 6. Claims softened or removed

| Claim | Change | Why |
|---|---|---|
| "Open source" in the demo narration | now "The code is MIT licensed" | the repo was private at the time (`gh repo view`: `PRIVATE`; anonymous fetch 404). **Update 28 Nov: made public** (`PUBLIC`, anonymous fetch 200) |
| `confirm_send` "median 2.6 to 2.7 s" | now "2.6 to 3.1 s per run, max 5.4 s across 60 calls" | run A's median was 3.06 s |
| "Dialo calls you" works | marked untested on a live call everywhere it appears (README table, SUBMISSION long description, DEMO_SCRIPT gate) | Part 0 not run |
| Statistics on feature phones and the usage gap | not used; only two World Bank Findex 2025 quotes, both on the fetched page | GSMA pages returned 403 to our fetch |
| "Who it is for" | labeled as a hypothesis; "we have not interviewed users" | no user research exists |
| "Inbound works" | "verified by configuration, read-back and tests only" | no live inbound call (Twilio trial limit) |
| "A transfer uses 15,202 compute units" | now "15,202 in M1, 22,702 in a fresh-clone build, under the asserted 100,000" | the fresh clone measured 22,702 |
| Full reproducibility by judges | "a full redeploy of your own program, mint and Supabase project has not been tested by a third party" | only the test and build commands were run from a fresh clone |

## 7. Remaining `[UNKNOWN]` and placeholder fields

- `docs/SUBMISSION.md`: tracks, judging criteria, team size limit, open-source requirement, deadline, video length
  limit, pre-existing code rule.
- `[VIDEO_URL]` in `README.md` and `docs/SUBMISSION.md`.
- `[update after the recording's test call]` in the SUBMISSION long description: replace it with the outcome.

## 8. Verdict: **GO WITH CHANGES**

- Documents, audit, hygiene and the fresh-clone checks are done (Anchor in the clone: 46 passing).
- **Single biggest risk:** the outbound agent's first live call is also the recording's first step. If ElevenLabs
  treats `system__called_number` or an `enable_auth` agent differently on a live outbound call, `get_balance` will
  answer "not set up" or read the wrong vault. You then lose recording time, or must use the labeled demo-vault
  fallback.

## 9. Handover checklist (Part 7)

The deadline is **unconfirmed**. CLAUDE.md assumes Sun 29 Nov 2026 16:00 EAT. Shift every time below if the form says
otherwise.

**Sat 28 Nov, evening (now to 22:00 EAT)**

- [ ] Confirm the deadline, judging criteria, tracks, video limit, open-source and pre-existing-code rules (Dev3pack
      Telegram or the submission form). Fill the `[UNKNOWN]` fields in `docs/SUBMISSION.md`.
- [ ] Decide on repo visibility. Make it public if allowed or required.
- [ ] Do not spend from the demo vault today, so the daily window is clean for recording.

**Sun 29 Nov, 08:00 to 08:45 EAT: pre-flight**

- [ ] Warm the server: `curl https://dialo-blush.vercel.app/healthz` once a minute for 3 minutes; `ok: true`,
      `operator_sol` above 1.
- [ ] Supabase project `dialo` is active (dashboard shows it, not paused).
- [ ] Recipient delay is 120 s (it is, since tx `3GYL827L…`; do not change it).
- [ ] Demo contacts: Abebe active, Sara pending (saved, not yet added).
- [ ] Vault balance at least 50 test USDC (100 now), not frozen, "0 of 20 test USDC today" on the dashboard.
- [ ] `DEMO_SHOW_REJECTIONS=true` on the `dialo` Vercel project.
- [ ] **One `call-me.ts` test call** (the gate): ask only for the balance. It must read your vault. Hang up without
      sending. If it fails, use `--demo-vault` and the fallback labels in `docs/DEMO_SCRIPT.md`.

**Sun 29 Nov, 09:00 to 11:00 EAT: recording**

- [ ] Takes per `docs/DEMO_SCRIPT.md`. If a take sends money, the window is used: wait 24 h, or enroll a fresh number.
- [ ] Record the voiceover separately. Burn in captions for the agent's lines.
- [ ] Mark every jump cut on screen ("Trial message cut", "2 minutes later").
- [ ] Export at or under the video limit (script targets 2:30; cap 2:45 unless the rules say otherwise).
- [ ] Upload unlisted. Open the link in a logged-out browser to test it.

**Sun 29 Nov, by 12:00 EAT (at least 4 hours before a 16:00 deadline): submission**

- [ ] Paste the video link into `README.md` and `docs/SUBMISSION.md`; replace the "[update after the recording's test
      call]" note; commit and push.
- [ ] Re-run `python scripts/submission_audit.py --repo . --start 2026-11-27T00:00:00+03:00 --end <deadline>`.
- [ ] Paste the answers from `docs/SUBMISSION.md`. Attach the video. Select only the tracks and bounties you genuinely
      qualify for.
- [ ] Submit. Save a screenshot of the confirmation.

**Until judging ends**

- [ ] Keep the server, the dashboard and the Supabase project alive: no pausing, no deleting. Check `/healthz` and the
      dashboard once a day (set a daily reminder).
- [ ] Do not rotate or delete the demo vault, the test mint, the operator key, the admin/upgrade key or the program
      keypair.
- [ ] Keep enough operator SOL for judges' activity (above 1 SOL).
