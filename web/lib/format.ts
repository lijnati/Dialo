// Pure display helpers. No I/O, no clocks: callers pass `now` so everything is testable.

export const DECIMALS = 6;
export const WINDOW_SECS = 86_400; // programs/dialo/src/state.rs WINDOW_SECS
export const CLUSTER = "devnet";

/** Base units -> "1,234.5" with no floats. */
export function formatAmount(base: bigint, decimals = DECIMALS): string {
  const neg = base < 0n;
  const abs = neg ? -base : base;
  const unit = 10n ** BigInt(decimals);
  const int = (abs / unit).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = (abs % unit).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${int}${frac ? "." + frac : ""}`;
}

export function shortAddress(a: string): string {
  return a.length <= 10 ? a : `${a.slice(0, 4)}…${a.slice(-4)}`;
}

export function explorerTx(sig: string): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=${CLUSTER}`;
}
export function explorerAddress(a: string): string {
  return `https://explorer.solana.com/address/${a}?cluster=${CLUSTER}`;
}

export type CapMeter = { spent: bigint; cap: bigint; pct: number; expired: boolean };

/** Mirrors transfer.rs: a window older than WINDOW_SECS counts as reset (0 spent). */
export function capMeter(spent: bigint, cap: bigint, windowStart: number, nowSec: number): CapMeter {
  const expired = nowSec - windowStart >= WINDOW_SECS;
  const s = expired ? 0n : spent;
  const pct = cap > 0n ? Math.min(100, Number((s * 10_000n) / cap) / 100) : 0;
  return { spent: s, cap, pct, expired };
}

/** Seconds left -> "mm:ss" or "hh:mm:ss"; null once active (<= 0). */
export function countdown(secondsLeft: number): string | null {
  if (secondsLeft <= 0) return null;
  const s = Math.ceil(secondsLeft);
  const p = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${p(h)}:${p(m)}:${p(s % 60)}` : `${p(m)}:${p(s % 60)}`;
}

export type RecipientState = { wallet: string; short: string; active: boolean; countdown: string | null };

export function recipientState(wallet: string, activatesAt: number, nowSec: number): RecipientState {
  const c = countdown(activatesAt - nowSec);
  return { wallet, short: shortAddress(wallet), active: c === null, countdown: c };
}

export function relativeTime(thenMs: number, nowMs: number): string {
  const s = Math.max(0, Math.floor((nowMs - thenMs) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86_400);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/** One table for IDL error names (idl/dialo.json errors) -> plain words. */
const ERROR_WORDS: Record<string, string> = {
  CapExceeded: "daily limit",
  RecipientNotActive: "new recipient is still waiting",
  Frozen: "wallet is frozen",
  InvalidRecipient: "recipient not allowed",
  RecipientNotFound: "recipient is not saved",
  InvalidAmount: "amount not allowed",
};

export function errorMessage(name: string): string {
  const words = ERROR_WORDS[name];
  return words ? `Blocked by the Dialo program: ${words} (${name})` : `Blocked by the Dialo program (${name})`;
}

// ---------- feed ----------

export type FeedKind = "send" | "rejected" | "add_recipient" | "freeze" | "locked";
export type FeedRow = {
  id: number;
  kind: FeedKind | string;
  label: string;
  amount_display: string | null;
  signature: string | null;
  status: string;
  created_at: string;
};

export type FeedTone = "sent" | "rejected" | "pending" | "frozen" | "neutral";
export type FeedItem = {
  id: number;
  tone: FeedTone;
  title: string;
  detail: string | null;
  signature: string | null;
  at: number;
};

const afterPrefix = (label: string, prefix: string) => (label.startsWith(prefix) ? label.slice(prefix.length) : label);

/** Server labels (server/src/service.ts feed()) -> what the page says. `signature` is the resolved full one. */
export function toFeedItem(row: FeedRow, signature: string | null): FeedItem {
  const base = { id: row.id, signature, at: Date.parse(row.created_at) };
  switch (row.kind) {
    case "send":
      return {
        ...base,
        tone: "sent",
        title: `Sent ${row.amount_display ?? ""} to ${afterPrefix(row.label, "sent to ")}`.replace(/\s+/g, " "),
        detail: null,
      };
    case "rejected": {
      const name = afterPrefix(row.label, "rejected: ").trim() || "Unknown";
      return {
        ...base,
        tone: "rejected",
        title: errorMessage(name),
        detail: row.amount_display ? `Tried to send ${row.amount_display}. No money moved.` : "No money moved.",
      };
    }
    case "add_recipient":
      return {
        ...base,
        tone: "pending",
        title: `New recipient ${afterPrefix(row.label, "recipient ").replace(/ added$/, "")} added`,
        detail: "Added by the service, so it waits before it can be paid. The program blocks payments until the wait ends.",
      };
    case "freeze":
      return { ...base, tone: "frozen", title: "Wallet frozen", detail: "No money can leave until it is unfrozen." };
    case "locked":
      return {
        ...base,
        tone: "frozen",
        title: "Wallet locked after wrong PINs",
        detail: "Frozen on chain. No money can leave until the owner or admin unfreezes.",
      };
    default:
      return { ...base, tone: "neutral", title: row.label, detail: null };
  }
}

const FULL_SIG = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

/** Full signature from the vault's own history, matched exactly or by prefix. Never invents one. */
export function resolveSignature(sig: string | null, known: ReadonlySet<string>): string | null {
  if (!sig) return null;
  if (known.has(sig)) return sig;
  if (FULL_SIG.test(sig)) return null; // full but not this vault's
  for (const k of known) if (k.startsWith(sig)) return k;
  return null;
}

/**
 * feed_events has no vault column, so rows are attributed to the demo vault by evidence: their signature appears
 * in getSignaturesForAddress(vault), or (locked/freeze rows) the label names the vault's short address.
 */
export function vaultFeed(rows: FeedRow[], known: ReadonlySet<string>, vault: string): FeedItem[] {
  const short = shortAddress(vault);
  const out: FeedItem[] = [];
  for (const r of rows) {
    const sig = resolveSignature(r.signature, known);
    const byLabel = (r.kind === "locked" || r.kind === "freeze") && r.label.includes(short);
    if (sig || byLabel) out.push(toFeedItem(r, sig));
  }
  return out.sort((a, b) => b.id - a.id);
}
