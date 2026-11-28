import { describe, expect, it } from "vitest";
import {
  capMeter,
  countdown,
  errorMessage,
  formatAmount,
  recipientState,
  relativeTime,
  resolveSignature,
  shortAddress,
  toFeedItem,
  vaultFeed,
  WINDOW_SECS,
  type FeedRow,
} from "@/lib/format";

const SIG = "4n8N4QLDr3TDYsYJHLTiqZpDG7rpENjVBsz86BCQ62hJAQ3ERxtnyV4Jfg4yG7De4i5qWbxBkv8QUGVv2JkzDbd5";
const OTHER = "vJpD2RRbvgweZjs5aTqKDBvwTr2k8qVnc5hh9naxsaMfdEQG41v6HA7RtWoj7KmiYY4VPDHP4ZabBCL8RuCbDV3";
const VAULT = "2hzHwgLYWcEMLajeGBfqePfrF9nTqRes2B3m5yeGU5rC";
const row = (p: Partial<FeedRow>): FeedRow => ({
  id: 1,
  kind: "send",
  label: "",
  amount_display: null,
  signature: null,
  status: "confirmed",
  created_at: "2026-11-28T07:51:35.456Z",
  ...p,
});

describe("formatAmount (6 decimals, no floats)", () => {
  it.each([
    [0n, "0"],
    [1n, "0.000001"],
    [5_000_000n, "5"],
    [99_500_000n, "99.5"],
    [1_000_000_000_000n, "1,000,000"],
  ])("%s base units -> %s", (base, want) => expect(formatAmount(base)).toBe(want));
  it("handles u64 max without precision loss", () =>
    expect(formatAmount(18_446_744_073_709_551_615n)).toBe("18,446,744,073,709.551615"));
});

describe("capMeter", () => {
  it("shows spent inside the window", () => {
    const m = capMeter(5_000_000n, 20_000_000n, 1000, 1000 + 60);
    expect(m).toMatchObject({ spent: 5_000_000n, expired: false, pct: 25 });
  });
  it("shows 0 spent once the window expired", () => {
    const m = capMeter(20_000_000n, 20_000_000n, 1000, 1000 + WINDOW_SECS);
    expect(m).toMatchObject({ spent: 0n, expired: true, pct: 0 });
  });
  it("clamps at 100% and survives a zero cap", () => {
    expect(capMeter(30n, 20n, 0, 1).pct).toBe(100);
    expect(capMeter(0n, 0n, 0, 1).pct).toBe(0);
  });
});

describe("countdown and pending -> active flip", () => {
  it("formats mm:ss and hh:mm:ss", () => {
    expect(countdown(59)).toBe("00:59");
    expect(countdown(3599)).toBe("59:59");
    expect(countdown(3600)).toBe("01:00:00");
    expect(countdown(3725)).toBe("01:02:05");
  });
  it("is null at and after activation", () => {
    expect(countdown(0)).toBeNull();
    expect(countdown(-5)).toBeNull();
  });
  it("flips from pending to active by itself as time passes", () => {
    expect(recipientState(VAULT, 2000, 1999)).toMatchObject({ active: false, countdown: "00:01" });
    expect(recipientState(VAULT, 2000, 2000)).toMatchObject({ active: true, countdown: null });
  });
});

describe("errorMessage", () => {
  it("maps known IDL errors to plain words", () => {
    expect(errorMessage("CapExceeded")).toBe("Blocked by the Dialo program: daily limit (CapExceeded)");
    expect(errorMessage("RecipientNotActive")).toContain("still waiting");
    expect(errorMessage("Frozen")).toContain("wallet is frozen");
  });
  it("falls back to the raw name for unknown errors", () =>
    expect(errorMessage("SomethingNew")).toBe("Blocked by the Dialo program (SomethingNew)"));
});

describe("shortAddress and relativeTime", () => {
  it("keeps first 4 and last 4", () => expect(shortAddress(VAULT)).toBe("2hzH…U5rC"));
  it("relative times", () => {
    const now = 1_000_000_000;
    expect(relativeTime(now - 3000, now)).toBe("just now");
    expect(relativeTime(now - 42_000, now)).toBe("42 s ago");
    expect(relativeTime(now - 120_000, now)).toBe("2 min ago");
    expect(relativeTime(now - 3 * 3600_000, now)).toBe("3 h ago");
    expect(relativeTime(now - 86_400_000, now)).toBe("1 day ago");
    expect(relativeTime(now + 5000, now)).toBe("just now"); // clock skew
  });
});

describe("toFeedItem for each type", () => {
  it("send", () => {
    const i = toFeedItem(row({ kind: "send", label: "sent to BijM…x1Jy", amount_display: "5 test USDC" }), SIG);
    expect(i).toMatchObject({ tone: "sent", title: "Sent 5 test USDC to BijM…x1Jy", signature: SIG });
  });
  it("rejected", () => {
    const i = toFeedItem(row({ kind: "rejected", label: "rejected: CapExceeded", amount_display: "50 test USDC" }), SIG);
    expect(i.tone).toBe("rejected");
    expect(i.title).toBe("Blocked by the Dialo program: daily limit (CapExceeded)");
    expect(i.detail).toContain("50 test USDC");
  });
  it("add_recipient", () => {
    const i = toFeedItem(row({ kind: "add_recipient", label: "recipient DpsL…U9QJ added" }), SIG);
    expect(i).toMatchObject({ tone: "pending", title: "New recipient DpsL…U9QJ added" });
    expect(i.detail).toContain("Added by the service"); // owner-added recipients are active at once (M1)
  });
  it("freeze and locked", () => {
    expect(toFeedItem(row({ kind: "freeze", label: "vault 2hzH…U5rC frozen" }), null).title).toBe("Wallet frozen");
    const l = toFeedItem(row({ kind: "locked", label: "vault 2hzH…U5rC locked" }), null);
    expect(l.title).toBe("Wallet locked after wrong PINs");
    expect(l.title + l.detail).not.toMatch(/\d/); // no lock counters
    expect(l.detail).toBe("Frozen on chain. No money can leave until the owner or admin unfreezes.");
  });
  it("unknown kind shows the label", () =>
    expect(toFeedItem(row({ kind: "other", label: "x" }), null)).toMatchObject({ tone: "neutral", title: "x" }));
});

describe("signature resolution and vault filter", () => {
  const known = new Set([SIG]);
  it("resolves exact, prefix, and never invents", () => {
    expect(resolveSignature(SIG, known)).toBe(SIG);
    expect(resolveSignature("4n8N4QLDr3", known)).toBe(SIG);
    expect(resolveSignature(OTHER, known)).toBeNull();
    expect(resolveSignature("zzzz", known)).toBeNull();
    expect(resolveSignature(null, known)).toBeNull();
  });
  it("keeps only rows proven to belong to the vault, newest first", () => {
    const rows = [
      row({ id: 1, kind: "send", label: "sent to a", signature: SIG }),
      row({ id: 2, kind: "rejected", label: "rejected: CapExceeded", signature: OTHER }),
      row({ id: 3, kind: "locked", label: "vault 2hzH…U5rC locked" }),
      row({ id: 4, kind: "locked", label: "vault 3TA2…7G5m locked" }),
      row({ id: 5, kind: "rejected", label: "rejected: CapExceeded", signature: null }),
    ];
    expect(vaultFeed(rows, known, VAULT).map((i) => i.id)).toEqual([3, 1]);
  });
});
