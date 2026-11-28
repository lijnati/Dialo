// Reliability and latency runs against the DEPLOYED server over HTTPS (the URL in voice/agent.config.json, or
// --url). Admin-only, local: enrollment needs ADMIN_KEYPAIR_PATH and the tool secret from server/.env.
//
//   npx tsx ../scripts/reliability.ts [--cycles 10] [--label warm]
//     Each cycle enrolls a fresh fictional number (+1 NPA 555 01xx), then: get_balance, prepare_send 5 + confirm_send,
//     prepare_send 50 + confirm_send (over the 20 cap: rejected on chain), add_recipient (pending).
//   npx tsx ../scripts/reliability.ts --latency 20 [--label before]
//     One fresh vault, N x (get_balance, prepare_send 0.1, confirm_send).
//
// Respects the server's per-vault rate limit by pacing calls, never by raising it. Writes a table to stdout and
// docs/reliability/<label>-<timestamp>.json. Output has no phone numbers, PINs or secrets (vaults are shortened).
import { randomInt } from "crypto";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { Keypair } from "@solana/web3.js";
import { enroll, loadServerEnv } from "./enroll";

const ROOT = path.resolve(__dirname, "..");
const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const CFG = JSON.parse(readFileSync(path.join(ROOT, "voice/agent.config.json"), "utf8"));
const URL_BASE = (arg("--url") ?? CFG.metadata.server_url).replace(/\/$/, "");
// The voice agent gives up after these (voice/agent.config.json response_timeout_secs).
const AGENT_TIMEOUT_S: Record<string, number> = Object.fromEntries(
  CFG.tools.map((t: { name: string; response_timeout_secs?: number }) => [t.name, t.response_timeout_secs ?? 20])
);
const BAD_CODES = new Set(["network_busy", "processing", "internal_error", "rate_limited", "unauthorized"]);
const MIN_GAP_MS = 3_200; // 20 calls/min/vault server limit -> at most one call per 3 s per vault
const out = (l = "") => process.stdout.write(l + "\n");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

type Rec = { cycle: number; step: string; tool: string; http: number; code: string; ms: number; flag: string | null };
const recs: Rec[] = [];

if (!/^https:\/\//.test(URL_BASE)) throw new Error("server URL must be https");
const env = loadServerEnv();
if (!process.env.ADMIN_KEYPAIR_PATH) throw new Error("ADMIN_KEYPAIR_PATH is required (enrollment)");

let lastCall = 0;
async function call(cycle: number, step: string, tool: string, phone: string, body: Record<string, string>) {
  const wait = lastCall + MIN_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  const t0 = performance.now();
  let http = 0;
  let j: any = {};
  let flag: string | null = null;
  try {
    const r = await fetch(`${URL_BASE}/tools/${tool}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-dialo-secret": env.toolSecret },
      body: JSON.stringify({ caller_id: phone, ...body }),
      signal: AbortSignal.timeout(60_000),
    });
    http = r.status;
    j = await r.json().catch(() => ({}));
  } catch (e) {
    flag = `fetch_error:${(e as Error).name}`;
  }
  const ms = Math.round(performance.now() - t0);
  const code = String(j.code ?? "none");
  if (!flag && BAD_CODES.has(code)) flag = code;
  if (!flag && ms > (AGENT_TIMEOUT_S[tool] ?? 20) * 1000) flag = "agent_timeout";
  recs.push({ cycle, step, tool, http, code, ms, flag });
  return j;
}

const AREA = ["201", "202", "212", "213", "305", "312", "415", "617", "646", "718"];
async function freshVault(cycle: number) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const phone = `+1${AREA[randomInt(AREA.length)]}555${String(randomInt(100, 200)).padStart(4, "0")}`;
    const pin = String(randomInt(1000, 10000));
    try {
      const en = await enroll({
        phone,
        pin,
        contacts: [
          { name: "Abebe", wallet: Keypair.generate().publicKey.toBase58(), active: true },
          { name: "Chaltu", wallet: Keypair.generate().publicKey.toBase58(), active: false },
        ],
        fund: 100,
        log: () => {},
      });
      return { phone, pin, vault: en.vault };
    } catch (e) {
      const m = (e as Error).message;
      if (!/already|duplicate|exists|unique/i.test(m)) throw new Error(`cycle ${cycle} enroll: ${m.slice(0, 200)}`);
    }
  }
  throw new Error("no free fictional number after 5 tries");
}

function pct(xs: number[], p: number) {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! : 0;
}

async function cycles(n: number) {
  const results: { cycle: number; vault: string; pass: boolean; failures: string[] }[] = [];
  for (let c = 1; c <= n; c++) {
    const v = await freshVault(c);
    const fails: string[] = [];
    const want = (got: any, code: string, step: string) => {
      if (got.code !== code) fails.push(`${step}: ${got.code ?? "no code"} (want ${code})`);
    };
    want(await call(c, "balance", "get_balance", v.phone, {}), "balance", "balance");
    const p1 = await call(c, "send5", "prepare_send", v.phone, { recipient_name: "Abebe", amount: "5" });
    want(p1, "confirm_required", "prepare 5");
    want(
      await call(c, "send5", "confirm_send", v.phone, { intent_id: p1.data?.intent_id ?? "", pin: v.pin }),
      "sent",
      "confirm 5"
    );
    const p2 = await call(c, "overcap", "prepare_send", v.phone, { recipient_name: "Abebe", amount: "50" });
    want(p2, "confirm_required", "prepare 50");
    want(
      await call(c, "overcap", "confirm_send", v.phone, { intent_id: p2.data?.intent_id ?? "", pin: v.pin }),
      "daily_limit_reached",
      "confirm 50"
    );
    want(
      await call(c, "add", "add_recipient", v.phone, { recipient_name: "Chaltu" }),
      "recipient_pending",
      "add Chaltu"
    );
    for (const r of recs.filter((x) => x.cycle === c && x.flag)) fails.push(`${r.step}/${r.tool}: flag ${r.flag}`);
    results.push({ cycle: c, vault: short(v.vault), pass: fails.length === 0, failures: fails });
    out(`cycle ${c}/${n} vault ${short(v.vault)}: ${fails.length ? "FAIL " + fails.join("; ") : "PASS"}`);
    // Cleanup: nothing to undo on chain (no freeze in this cycle). The fictional DB user and devnet vault remain.
    if (c < n) await sleep(5_000);
  }
  return results;
}

async function latency(n: number) {
  const v = await freshVault(0);
  for (let i = 1; i <= n; i++) {
    await call(i, "lat", "get_balance", v.phone, {});
    const p = await call(i, "lat", "prepare_send", v.phone, { recipient_name: "Abebe", amount: "0.1" });
    await call(i, "lat", "confirm_send", v.phone, { intent_id: p.data?.intent_id ?? "", pin: v.pin });
    out(
      `run ${i}/${n}: ${recs
        .slice(-3)
        .map((r) => `${r.tool}=${r.code} ${r.ms}ms`)
        .join("  ")}`
    );
  }
  return [
    {
      cycle: 0,
      vault: short(v.vault),
      pass: recs.every((r) => !r.flag),
      failures: recs.filter((r) => r.flag).map((r) => `${r.tool}: ${r.flag}`),
    },
  ];
}

async function main() {
  const lat = arg("--latency");
  const label = arg("--label") ?? (lat ? "latency" : "cycles");
  const started = new Date();
  out(`== Dialo reliability: ${lat ? `latency x${lat}` : `${arg("--cycles") ?? 10} cycles`} against ${URL_BASE} ==`);
  const results = lat ? await latency(Number(lat)) : await cycles(Number(arg("--cycles") ?? 10));

  const tools = [...new Set(recs.map((r) => r.tool))];
  const summary = tools.map((t) => {
    const ms = recs.filter((r) => r.tool === t).map((r) => r.ms);
    return { tool: t, n: ms.length, median_ms: pct(ms, 50), p95_ms: pct(ms, 95), max_ms: Math.max(...ms) };
  });
  out("\n| tool | n | median ms | p95 ms | max ms |\n|---|---|---|---|---|");
  for (const s of summary) out(`| ${s.tool} | ${s.n} | ${s.median_ms} | ${s.p95_ms} | ${s.max_ms} |`);
  const passed = results.filter((r) => r.pass).length;
  const flagged = recs.filter((r) => r.flag);
  out(`\npass ${passed}/${results.length}; flagged calls: ${flagged.length}`);
  for (const f of flagged) out(`  cycle ${f.cycle} ${f.step}/${f.tool}: ${f.flag} (${f.ms} ms, http ${f.http})`);

  const dir = path.join(ROOT, "docs/reliability");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${label}-${started.toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        label,
        server: URL_BASE,
        started: started.toISOString(),
        finished: new Date().toISOString(),
        passed,
        total: results.length,
        summary,
        results,
        calls: recs,
      },
      null,
      2
    ) + "\n"
  );
  out(`wrote ${path.relative(ROOT, file)}`);
  process.exitCode = passed === results.length ? 0 : 1;
}

main().catch((e) => {
  process.stderr.write(`reliability failed: ${(e as Error).message}\n`);
  process.exitCode = 1;
});
