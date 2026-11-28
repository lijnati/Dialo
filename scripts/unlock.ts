// Admin recovery: unfreezes a vault on chain (if frozen) and clears the DB PIN lock and attempt counter.
// Idempotent. Local only: the admin key comes from ADMIN_KEYPAIR_PATH and must never be on the server host.
// Usage (from server/): npx tsx ../scripts/unlock.ts <+E.164 phone | vault address>
import { AnchorProvider, Program, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { readFileSync } from "fs";
import path from "path";
import { normalizePhone, phoneHash } from "../server/src/phone";
import { SupabaseStore } from "../server/src/supabase-store";
import { loadServerEnv } from "./enroll";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const out = (l: string) => process.stdout.write(l + "\n");

async function main() {
  const target = process.argv[2];
  if (!target) throw new Error("usage: unlock.ts <+E.164 phone | vault address>");
  const env = loadServerEnv();
  const adminPath = process.env.ADMIN_KEYPAIR_PATH;
  if (!adminPath) throw new Error("ADMIN_KEYPAIR_PATH is required (local admin key; never set it on the server host)");

  const conn = new Connection(env.rpcUrl, "confirmed");
  if ((await conn.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("refusing to run: RPC is not devnet");
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(adminPath, "utf8"))));
  const idl = JSON.parse(readFileSync(path.resolve(__dirname, "../idl/dialo.json"), "utf8"));
  const program = new Program(idl, new AnchorProvider(conn, new Wallet(admin), { commitment: "confirmed" }));
  const acct: any = program.account;
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const cfg = await acct.config.fetch(config);
  if (!cfg.admin.equals(admin.publicKey)) throw new Error("ADMIN_KEYPAIR_PATH is not the config admin");

  // Accept a phone number (hashed with the server HMAC key) or a vault address (read its stored phone_hash).
  let vault: PublicKey;
  let hashHex: string;
  if (target.startsWith("+")) {
    const e164 = normalizePhone(target);
    if (!e164) throw new Error("not a valid international phone number");
    const h = phoneHash(env.phoneHmacKey, e164);
    hashHex = h.toString("hex");
    vault = PublicKey.findProgramAddressSync([Buffer.from("vault"), h], program.programId)[0];
  } else {
    vault = new PublicKey(target);
    const v = await acct.vault.fetch(vault);
    hashHex = Buffer.from(v.phoneHash).toString("hex");
  }

  const v = await acct.vault.fetchNullable(vault);
  if (!v) throw new Error(`no vault at ${vault.toBase58()}`);
  if (v.frozen) {
    const sig = await (program.methods as any)
      .unfreeze()
      .accountsStrict({ authority: admin.publicKey, config, vault })
      .rpc();
    out(`unfroze ${vault.toBase58()}: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
  } else {
    out(`vault ${vault.toBase58()} is not frozen (on-chain failed PIN count: ${v.failedPinCount})`);
  }

  const store = new SupabaseStore(env.supabaseUrl, env.supabaseServiceRoleKey);
  const r = await store.sb
    .from("users")
    .update({ pin_attempts: 0, locked_at: null })
    .eq("phone_hash", hashHex)
    .select("id");
  if (r.error) throw new Error(`db: ${r.error.message}`);
  out(r.data.length ? "DB PIN lock and attempt counter cleared" : "no DB user for this vault (nothing to clear)");
}

main().catch((e) => {
  process.stderr.write(`${(e as Error).message}\n`);
  process.exit(1);
});
