// Read-only devnet reads: the vault account, its token balance, and its recent signatures.
import { Connection, PublicKey } from "@solana/web3.js";
import { decodeVault, type VaultView } from "./vault";

export type VaultState = {
  vault: VaultView | null; // null: account does not exist on devnet
  balance: bigint;
};

export async function fetchVaultState(
  conn: Connection,
  vault: PublicKey,
  mint: PublicKey,
  programId: PublicKey
): Promise<VaultState> {
  const [info, tokens] = await Promise.all([
    conn.getAccountInfo(vault, "confirmed"),
    conn.getParsedTokenAccountsByOwner(vault, { mint }, "confirmed"),
  ]);
  const decoded = info && info.owner.equals(programId) ? decodeVault(info.data) : null;
  let balance = 0n;
  for (const t of tokens.value) balance += BigInt(t.account.data.parsed.info.tokenAmount.amount as string);
  return { vault: decoded, balance };
}

/** One light call; used to attribute feed rows to the vault as soon as a new row arrives. */
export async function fetchSignatures(conn: Connection, vault: PublicKey): Promise<ReadonlySet<string>> {
  const sigs = await conn.getSignaturesForAddress(vault, { limit: 100 }, "confirmed");
  return new Set(sigs.map((s) => s.signature));
}
