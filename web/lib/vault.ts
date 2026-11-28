// Decodes the Vault account by the layout in idl/dialo.json (copied from the repo's committed IDL). A test checks
// this against @anchor-lang/core's BorshAccountsCoder on real devnet bytes, so the browser does not need Anchor.
import idl from "@/idl/dialo.json";
import { PublicKey } from "@solana/web3.js";

export type VaultView = {
  owner: string;
  dailyCap: bigint;
  windowStart: number;
  spentInWindow: bigint;
  frozen: boolean;
  /** Only ever shown as the binary "Locked" badge, never as a number. */
  pinLocked: boolean;
  recipients: { wallet: string; activatesAt: number }[];
};

const PIN_LOCKOUT = 3; // programs/dialo/src/state.rs
const DISC = Uint8Array.from(idl.accounts.find((a) => a.name === "Vault")!.discriminator);

export function decodeVault(data: Uint8Array): VaultView {
  if (data.length < 8 + 32 + 32 + 8 + 8 + 8 + 1 + 1 + 4 || !DISC.every((b, i) => data[i] === b)) {
    throw new Error("not a Dialo Vault account");
  }
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 8 + 32; // discriminator, phone_hash (never read)
  const key = () => {
    const k = new PublicKey(data.subarray(o, o + 32)).toBase58();
    o += 32;
    return k;
  };
  const u64 = () => {
    const x = v.getBigUint64(o, true);
    o += 8;
    return x;
  };
  const i64 = () => {
    const x = Number(v.getBigInt64(o, true));
    o += 8;
    return x;
  };
  const owner = key();
  const dailyCap = u64();
  const windowStart = i64();
  const spentInWindow = u64();
  const frozen = data[o++] === 1;
  const failed = data[o++]!;
  const n = v.getUint32(o, true);
  o += 4;
  const recipients = [];
  for (let i = 0; i < n; i++) recipients.push({ wallet: key(), activatesAt: i64() });
  return { owner, dailyCap, windowStart, spentInWindow, frozen, pinLocked: frozen && failed >= PIN_LOCKOUT, recipients };
}
