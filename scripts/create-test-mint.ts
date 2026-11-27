// Creates a self-made 6-decimal DEVNET mint labeled "test USDC" (not real USDC) and mints to a wallet.
// Usage: ts-node scripts/create-test-mint.ts --to <wallet> [--amount 1000] [--mint <existing mint>]
// Payer and mint authority: ANCHOR_WALLET or ~/.config/solana/id.json.
import { getOrCreateAssociatedTokenAccount, createMint, mintTo } from "@solana/spl-token";
import { clusterApiUrl, Connection, Keypair, PublicKey } from "@solana/web3.js";
import { existsSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";

export const LABEL = "test USDC (self-made devnet mint, not real USDC)";
const DECIMALS = 6;
const OUT = path.resolve(__dirname, "../idl/test-mint.devnet.json");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function loadKeypair(p = process.env.ANCHOR_WALLET ?? path.join(os.homedir(), ".config/solana/id.json")) {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
}

async function main() {
  const conn = new Connection(process.env.RPC_URL ?? clusterApiUrl("devnet"), "confirmed");
  if (!(await conn.getGenesisHash()).startsWith("EtWTRABZaYq6iMfeYKouRu166VU2xqa1")) {
    throw new Error("refusing to run: RPC is not devnet");
  }
  const payer = loadKeypair();
  const existing = arg("mint") ?? (existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")).mint : undefined);
  const mint = existing
    ? new PublicKey(existing)
    : await createMint(conn, payer, payer.publicKey, null, DECIMALS, undefined, { commitment: "confirmed" });
  if (!existing) {
    writeFileSync(
      OUT,
      JSON.stringify({ label: LABEL, cluster: "devnet", mint: mint.toBase58(), decimals: DECIMALS }, null, 2) + "\n"
    );
    console.log(`created ${LABEL}: ${mint.toBase58()} (saved to idl/test-mint.devnet.json)`);
  }
  const to = arg("to");
  if (to) {
    const amount = BigInt(Math.round(Number(arg("amount") ?? "1000") * 10 ** DECIMALS));
    const dest = await getOrCreateAssociatedTokenAccount(conn, payer, mint, new PublicKey(to), true);
    const sig = await mintTo(conn, payer, mint, dest.address, payer, amount);
    console.log(`minted ${amount} base units of ${LABEL} to ${to} (ata ${dest.address.toBase58()}): ${sig}`);
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
