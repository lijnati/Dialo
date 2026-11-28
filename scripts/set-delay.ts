// Admin-only, local, DEVNET only: sets the new-recipient delay (config.new_recipient_delay_secs) with update_config.
// The operator key cannot do this (invariant 1); the admin key is read from ADMIN_KEYPAIR_PATH and never leaves here.
// Usage (from server/): npx tsx ../scripts/set-delay.ts <seconds>      e.g. 120 for the demo, 86400 for 24 h
// Applies to recipients the service adds AFTER the change; already-pending recipients keep their activates_at.
import { AnchorProvider, Program, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { readFileSync } from "fs";
import path from "path";
import { loadServerEnv } from "./enroll";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const MIN = 60;
const MAX = 7 * 86_400;

async function main() {
  const secs = Number(process.argv[2]);
  if (!Number.isInteger(secs) || secs < MIN || secs > MAX)
    throw new Error(`usage: set-delay.ts <seconds ${MIN}-${MAX}>`);
  const env = loadServerEnv();
  const adminPath = process.env.ADMIN_KEYPAIR_PATH;
  if (!adminPath) throw new Error("ADMIN_KEYPAIR_PATH is required");
  const conn = new Connection(env.rpcUrl, "confirmed");
  if ((await conn.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("refusing: RPC is not devnet");

  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(adminPath, "utf8"))));
  const idl = JSON.parse(readFileSync(path.resolve(__dirname, "../idl/dialo.json"), "utf8"));
  const program = new Program(idl, new AnchorProvider(conn, new Wallet(admin), { commitment: "confirmed" }));
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const before: any = await (program.account as any).config.fetch(config);
  const sig = await (program.methods as any)
    .updateConfig(null, new (require("bn.js"))(secs))
    .accountsStrict({ admin: admin.publicKey, config })
    .rpc();
  const after: any = await (program.account as any).config.fetch(config);
  process.stdout.write(
    `new_recipient_delay_secs: ${before.newRecipientDelaySecs.toString()} -> ${after.newRecipientDelaySecs.toString()}\n` +
      `tx: https://explorer.solana.com/tx/${sig}?cluster=devnet\n`
  );
}

// Explicit exit: the confirmation websocket keeps the process alive otherwise.
main().then(
  () => process.exit(0),
  (e) => {
    process.stderr.write(`set-delay failed: ${(e as Error).message}\n`);
    process.exit(1);
  }
);
