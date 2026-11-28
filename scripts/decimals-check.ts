// One-off M5 check: decimal amounts end to end over HTTPS against the deployed server, on a fresh fictional vault.
// prepare_send + confirm_send for 0.5 and 5.5 test USDC; prints the say text and the balance before/after.
// Usage (from server/): npx tsx ../scripts/decimals-check.ts   (admin key needed for enrollment)
import { randomInt } from "crypto";
import { readFileSync } from "fs";
import path from "path";
import { Keypair } from "@solana/web3.js";
import { enroll, loadServerEnv } from "./enroll";

const ROOT = path.resolve(__dirname, "..");
const URL_BASE = JSON.parse(readFileSync(path.join(ROOT, "voice/agent.config.json"), "utf8")).metadata.server_url;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const env = loadServerEnv();
  const phone = `+1305555${String(randomInt(100, 200)).padStart(4, "0")}`;
  const pin = String(randomInt(1000, 10000));
  await enroll({
    phone,
    pin,
    contacts: [{ name: "Abebe", wallet: Keypair.generate().publicKey.toBase58(), active: true }],
    fund: 20,
    log: () => {},
  });
  const call = async (tool: string, body: Record<string, string> = {}) => {
    await sleep(3200);
    const r = await fetch(`${URL_BASE}/tools/${tool}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-dialo-secret": env.toolSecret },
      body: JSON.stringify({ caller_id: phone, ...body }),
    });
    const j: any = await r.json();
    console.log(`${tool} ${JSON.stringify(body.amount ?? "")} -> ${j.code}: "${j.say}"`);
    return j;
  };
  await call("get_balance");
  for (const amount of ["0.5", "5.5"]) {
    const p = await call("prepare_send", { recipient_name: "Abebe", amount });
    await call("confirm_send", { intent_id: p.data?.intent_id ?? "", pin });
  }
  await call("get_balance");
  process.exit(0);
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
