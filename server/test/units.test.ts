import { describe, expect, it } from "vitest";
import { formatAmount, parseAmount } from "../src/amount";
import { matchContact, normalizeNickname } from "../src/contacts";
import { loadEnv } from "../src/env";
import { hashPin, verifyPin } from "../src/pin";
import { normalizePhone, phoneHash } from "../src/phone";
import { HMAC_KEY, PEPPER } from "./fakes";

describe("phone", () => {
  it("normalizes to E.164", () => {
    expect(normalizePhone("+251 91 123 4567")).toBe("+251911234567");
    expect(normalizePhone(" +1 (201) 555-0123 ")).toBe("+12015550123");
    expect(normalizePhone("0911234567")).toBeNull(); // no country code
    expect(normalizePhone("not a number")).toBeNull();
  });

  it("matches a fixed HMAC-SHA256 vector (32 bytes, the vault seed)", () => {
    const h = phoneHash(HMAC_KEY, "+251911234567");
    expect(h.length).toBe(32);
    expect(h.toString("hex")).toBe("007c5441c2016db633175b8de5ac3dbe778b8be03eb5dd629c660ef9c51f5fc2");
  });
});

describe("amount parser", () => {
  it.each([
    ["5", 5_000_000n],
    ["5.5", 5_500_000n],
    ["0.000001", 1n],
    ["1000000", 1_000_000_000_000n],
  ])("accepts %s", (s, base) => expect(parseAmount(s)).toBe(base));

  it.each([
    "0",
    "0.0",
    "-1",
    "1e3",
    "5,5",
    "5.0000001",
    "",
    " ",
    "5.",
    ".5",
    "05",
    "1000000.000001",
    "99999999",
    "NaN",
    "Infinity",
    "0x10",
  ])("rejects %j", (s) => expect(parseAmount(s)).toBeNull());

  it("formats base units without floats", () => {
    expect(formatAmount(5_000_000n)).toBe("5");
    expect(formatAmount(5_500_000n)).toBe("5.5");
    expect(formatAmount(1n)).toBe("0.000001");
    expect(formatAmount(0n)).toBe("0");
  });
});

describe("contacts", () => {
  const cs = ["abebe", "sara bekele", "sara tesfaye", "ｃｈａｌｔｕ"].map((n) => ({
    nickname_norm: normalizeNickname(n)!,
  }));

  it("normalizes with NFKC, lowercase and trim", () => {
    expect(normalizeNickname("  ABEBE  ")).toBe("abebe");
    expect(normalizeNickname("ｃｈａｌｔｕ")).toBe("chaltu");
    expect(normalizeNickname("Sara   Bekele")).toBe("sara bekele");
    expect(normalizeNickname("")).toBeNull();
    expect(normalizeNickname("x".repeat(41))).toBeNull();
  });

  it("matches case-insensitively, flags ambiguity and unknowns", () => {
    expect(matchContact(cs, normalizeNickname("AbEbE")!).kind).toBe("one");
    expect(matchContact(cs, "chaltu").kind).toBe("one");
    expect(matchContact(cs, "sara").kind).toBe("ambiguous");
    expect(matchContact(cs, "sara bekele").kind).toBe("one");
    expect(matchContact(cs, "kebede").kind).toBe("none");
    expect(matchContact(cs, "abe").kind).toBe("none"); // no partial-word guesses
  });
});

describe("pin", () => {
  it("hashes with a per-user salt and verifies in constant time", async () => {
    const a = await hashPin("4821", PEPPER);
    const b = await hashPin("4821", PEPPER);
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(a.hash).not.toContain("4821");
    expect(await verifyPin("4821", a.hash, a.salt, PEPPER)).toBe(true);
    expect(await verifyPin("4822", a.hash, a.salt, PEPPER)).toBe(false);
    expect(await verifyPin("4821", a.hash, a.salt, PEPPER.replace("0", "1"))).toBe(false); // wrong pepper
  });
});

describe("env", () => {
  const good = {
    SOLANA_RPC_URL: "https://api.devnet.solana.com",
    OPERATOR_SECRET_KEY: JSON.stringify(Array(64).fill(7)),
    PHONE_HMAC_KEY: HMAC_KEY,
    PIN_PEPPER: PEPPER,
    TOOL_SECRET: "t".repeat(32),
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "s".repeat(40),
    DEMO_SHOW_REJECTIONS: "false",
    PORT: "8787",
  };

  it("loads a valid env", () => expect(loadEnv(good).port).toBe(8787));

  it("fails fast on missing or short secrets without echoing values", () => {
    const bad = { ...good, TOOL_SECRET: "short-secret-value", PIN_PEPPER: undefined };
    expect(() => loadEnv(bad)).toThrow(/TOOL_SECRET must be at least 32/);
    expect(() => loadEnv(bad)).toThrow(/PIN_PEPPER is missing/);
    try {
      loadEnv(bad);
    } catch (e) {
      expect((e as Error).message).not.toContain("short-secret-value");
    }
  });
});
