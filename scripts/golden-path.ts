// Runs the whole golden path against DEVNET with no voice: the real server code (HTTP layer, tools, Supabase,
// Solana) driven in-process over app.request(). Prints explorer links for every on-chain step.
// Usage (from server/): pnpm golden-path
//
// Each run enrolls a fresh fictional number (+1 201 555 01xx) so the 24h cap window starts clean; set GOLDEN_PHONE
// to reuse one. DEMO_SHOW_REJECTIONS is forced on so the over-cap send lands as a visible failed tx.
// The admin key (ADMIN_KEYPAIR_PATH) is used here only for enrollment and the final unfreeze cleanup.
import { AnchorProvider, Program, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { randomInt } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { createApp, RateLimiter } from "../server/src/app";
import { createLogger } from "../server/src/log";
import type { ProgramError } from "../server/src/ports";
import { DialoService, explorerTx } from "../server/src/service";
import { SolanaChain } from "../server/src/solana";
import { SupabaseStore } from "../server/src/supabase-store";
import { enroll, loadServerEnv } from "./enroll";

const ROOT = path.resolve(__dirname, "..");
const addrLink = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;
const out = (l = "") => process.stdout.write(l + "\n");

/** The real chain adapter, recording every signature it sends so the run can prove "sent once". */
class RecordingChain extends SolanaChain {
  sent: { label: string; signature: string }[] = [];
  transfersSent = 0;
  async sendRaw(raw: Uint8Array, skip: boolean): Promise<{ rejected: ProgramError | null }> {
    this.transfersSent += 1;
    return super.sendRaw(raw, skip);
  }
  async reportPin(h: Buffer, ok: boolean) {
    const s = await super.reportPin(h, ok);
    this.sent.push({ label: `report_pin(${ok})`, signature: s });
    return s;
  }
  async freeze(h: Buffer) {
    const s = await super.freeze(h);
    this.sent.push({ label: "freeze", signature: s });
    return s;
  }
}

function stableKey(name: string): Keypair {
  const dir = path.join(os.homedir(), ".config/dialo");
  const p = path.join(dir, name);
  if (!existsSync(p)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(p, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  }
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
}

let failures = 0;
function expectCode(step: string, got: { code: string }, want: string) {
  const ok = got.code === want;
  if (!ok) failures += 1;
  out(`  ${ok ? "PASS" : "FAIL"} ${step}: code=${got.code}${ok ? "" : ` (expected ${want})`}`);
}

async function main() {
  const env = loadServerEnv();
  const adminPath = process.env.ADMIN_KEYPAIR_PATH;
  if (!adminPath) throw new Error("ADMIN_KEYPAIR_PATH is required for enrollment and cleanup");

  const phone = process.env.GOLDEN_PHONE ?? `+1201555${String(randomInt(100, 200)).padStart(4, "0")}`;
  const pin = String(randomInt(1000, 10000));
  const wrongPins = [0, 1, 2].map((k) => String(((Number(pin) + 1111 * (k + 1)) % 9000) + 1000));
  const abebe = stableKey("golden-abebe.json").publicKey.toBase58();
  const chaltu = Keypair.generate().publicKey.toBase58(); // fresh each run: always lands as a new pending recipient

  out("== Dialo golden path (devnet, test USDC = self-made devnet mint, not real USDC) ==");
  out("enrolling a fresh fictional number...");
  const en = await enroll({
    phone,
    pin,
    contacts: [
      { name: "Abebe", wallet: abebe, active: true },
      { name: "Chaltu", wallet: chaltu, active: false },
    ],
    fund: 100,
    log: (l) => out(`  ${l}`),
  });
  for (const s of en.signatures) out(`  ${s.label}: ${explorerTx(s.signature)}`);
  out(`  vault: ${addrLink(en.vault)}`);

  // The real server stack, with rejections landing on chain.
  const log = createLogger();
  const chain = new RecordingChain(env.rpcUrl, env.operatorSecretKey);
  await chain.init();
  const store = new SupabaseStore(env.supabaseUrl, env.supabaseServiceRoleKey);
  const service = new DialoService({ store, chain, log, pinPepper: env.pinPepper, demoShowRejections: true });
  // One scripted "call" makes ~15 tool calls in well under a minute; a real caller gets the 10/min limit
  // (covered by the server's rate-limit test). Raised here only so one run fits in one window.
  const app = createApp({
    service,
    chain,
    log,
    toolSecret: env.toolSecret,
    phoneHmacKey: env.phoneHmacKey,
    rateLimiter: new RateLimiter(30),
  });
  const call = async (tool: string, body: Record<string, string>) => {
    const r = await app.request(`/tools/${tool}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-dialo-secret": env.toolSecret },
      body: JSON.stringify({ caller_id: phone, ...body }),
    });
    const j: any = await r.json();
    out(`  ${tool} -> ${j.code}: "${j.say}"`);
    if (j.data?.explorer) out(`    tx: ${j.data.explorer}`);
    return j;
  };

  out("\n0. /healthz");
  out(`  ${JSON.stringify(await (await app.request("/healthz")).json())}`);

  out("\n1. Balance read");
  expectCode("get_balance", await call("get_balance", {}), "balance");
  out(`    vault token account: ${addrLink(en.vaultAta)}`);

  out("\n2. Send 5 test USDC to Abebe");
  const p1 = await call("prepare_send", { recipient_name: "abebe", amount: "5" });
  expectCode("prepare_send", p1, "confirm_required");
  const s1 = await call("confirm_send", { intent_id: p1.data.intent_id, pin });
  expectCode("confirm_send", s1, "sent");
  const before = chain.transfersSent;
  out("  re-running confirm_send with the same intent id (wrong PIN on purpose: it must not matter)...");
  const s1b = await call("confirm_send", { intent_id: p1.data.intent_id, pin: wrongPins[0]! });
  expectCode("confirm_send (repeat)", s1b, "sent");
  const once = s1b.data?.signature === s1.data?.signature && chain.transfersSent === before;
  if (!once) failures += 1;
  out(`  ${once ? "PASS" : "FAIL"} same signature, transfers sent stayed at ${chain.transfersSent}`);

  out("\n3. Send 50 test USDC (over the 20 daily cap)");
  const p2 = await call("prepare_send", { recipient_name: "Abebe", amount: "50" });
  const s2 = await call("confirm_send", { intent_id: p2.data.intent_id, pin });
  expectCode("confirm_send", s2, "daily_limit_reached");
  out(`    remaining today: ${s2.data?.remaining} test USDC (failed tx above is the program's CapExceeded)`);

  out("\n4. Add Chaltu as a new recipient");
  const a1 = await call("add_recipient", { recipient_name: "Chaltu" });
  expectCode("add_recipient", a1, "recipient_pending");
  const p3 = await call("prepare_send", { recipient_name: "chaltu", amount: "1" });
  const s3 = await call("confirm_send", { intent_id: p3.data.intent_id, pin });
  expectCode("send to pending recipient", s3, "recipient_pending");

  out("\n5. Three wrong PINs");
  const p4 = await call("prepare_send", { recipient_name: "Abebe", amount: "1" });
  expectCode(
    "wrong PIN 1",
    await call("confirm_send", { intent_id: p4.data.intent_id, pin: wrongPins[0]! }),
    "wrong_pin"
  );
  expectCode(
    "wrong PIN 2",
    await call("confirm_send", { intent_id: p4.data.intent_id, pin: wrongPins[1]! }),
    "wrong_pin"
  );
  expectCode("wrong PIN 3", await call("confirm_send", { intent_id: p4.data.intent_id, pin: wrongPins[2]! }), "locked");
  out("  waiting for the queued report_pin / freeze transactions...");
  await service.queue.idle();
  for (const s of chain.sent) out(`  ${s.label}: ${explorerTx(s.signature)}`);
  const frozen = (await chain.getVault(en.phoneHash))?.frozen === true;
  if (!frozen) failures += 1;
  out(`  ${frozen ? "PASS" : "FAIL"} vault is frozen on chain`);
  expectCode("correct PIN while locked", await call("confirm_send", { intent_id: p4.data.intent_id, pin }), "locked");

  out("\n6. Cleanup (admin key, script only): unfreeze and clear the DB lock");
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(adminPath, "utf8"))));
  const idl = JSON.parse(readFileSync(path.join(ROOT, "idl/dialo.json"), "utf8"));
  const adminProgram = new Program(
    idl,
    new AnchorProvider(new Connection(env.rpcUrl, "confirmed"), new Wallet(admin), { commitment: "confirmed" })
  );
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], adminProgram.programId);
  if (!(await chain.getVault(en.phoneHash))?.frozen) {
    out("  vault not frozen, nothing to unfreeze");
  } else {
    const u = await (adminProgram.methods as any)
      .unfreeze()
      .accountsStrict({ authority: admin.publicKey, config, vault: new PublicKey(en.vault) })
      .rpc();
    out(`  unfreeze: ${explorerTx(u)}`);
  }
  const r = await store.sb.from("users").update({ pin_attempts: 0, locked_at: null }).eq("id", en.userId);
  if (r.error) throw new Error(`db: ${r.error.message}`);
  out("  DB lock cleared");

  out(`\n== ${failures === 0 ? "GOLDEN PATH OK" : `${failures} CHECK(S) FAILED`} ==`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  process.stderr.write(`${(e as Error).stack ?? e}\n`);
  process.exit(1);
});
