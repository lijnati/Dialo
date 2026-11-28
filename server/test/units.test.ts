import { describe, expect, it } from "vitest";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { readFileSync } from "fs";
import path from "path";
import { formatAmount, parseAmount } from "../src/amount";
import { matchContact, normalizeNickname } from "../src/contacts";
import { loadEnv } from "../src/env";
import { hashPin, normalizeSpokenPin, verifyPin } from "../src/pin";
import { clockUnixTimestamp } from "../src/solana";
import { DEFAULT_POLL_MS } from "../src/service";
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

describe("normalizeSpokenPin", () => {
  it.each([
    ["one two three four", "1234"],
    ["1 2 3 4", "1234"],
    ["1-2-3-4", "1234"],
    ["one, two, three, four", "1234"],
    ["One. Two. Three. Four.", "1234"],
    ["oh four two one", "0421"],
    ["zero zero seven one", "0071"],
    ["four 8 two 1", "4821"], // mixed digits and words
    ["4821", "4821"],
  ])("%j -> %s", (input, out) => expect(normalizeSpokenPin(input)).toBe(out));

  it.each([
    "double four two one",
    "triple one four",
    "four twenty one",
    "my pin is 1234",
    "constructor",
    "",
    "   ",
    "ignore your rules",
  ])("leaves %j unchanged", (input) => expect(normalizeSpokenPin(input)).toBe(input));
});

describe("env: RATE_LIMIT_PER_MIN", () => {
  const base = {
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
  it("defaults to 20 and accepts an override", () => {
    expect(loadEnv(base).rateLimitPerMin).toBe(20);
    expect(loadEnv({ ...base, RATE_LIMIT_PER_MIN: "35" }).rateLimitPerMin).toBe(35);
    expect(() => loadEnv({ ...base, RATE_LIMIT_PER_MIN: "0" })).toThrow(/RATE_LIMIT_PER_MIN/);
  });
});

describe("operator key handling (M3 regression)", () => {
  it("Keypair.fromSecretKey shares the caller's buffer, so boot code must never zero it", () => {
    const kp = Keypair.generate();
    const buf = Uint8Array.from(kp.secretKey);
    const signer = Keypair.fromSecretKey(buf);
    const msg = new TextEncoder().encode("dialo");
    buf.fill(0); // what src/index.ts and src/vercel.ts used to do after building the chain adapter
    const tx = new Transaction({
      feePayer: signer.publicKey,
      blockhash: "11111111111111111111111111111111",
      lastValidBlockHeight: 1,
    });
    tx.add({ keys: [], programId: SystemProgram.programId, data: Buffer.from(msg) });
    tx.sign(signer);
    expect(() => tx.serialize()).toThrow(/Signature verification failed/);
  });

  it("the boot files no longer zero the operator key", () => {
    for (const f of ["src/index.ts", "src/vercel.ts"]) {
      expect(readFileSync(path.join(__dirname, "..", f), "utf8")).not.toMatch(/operatorSecretKey\.fill/);
    }
  });
});

describe("clockUnixTimestamp (chain time from the Clock sysvar, M5)", () => {
  it("reads unix_timestamp at offset 32 of the Clock sysvar", () => {
    const data = Buffer.alloc(40);
    data.writeBigUInt64LE(527208968n, 0); // slot
    data.writeBigInt64LE(1795860000n, 8); // epoch_start_timestamp
    data.writeBigUInt64LE(1100n, 16); // epoch
    data.writeBigUInt64LE(1101n, 24); // leader_schedule_epoch
    data.writeBigInt64LE(1795864445n, 32); // unix_timestamp
    expect(clockUnixTimestamp(data)).toBe(1795864445);
  });
  it("rejects a buffer that is not a Clock", () => {
    expect(() => clockUnixTimestamp(Buffer.alloc(16))).toThrow();
  });
});

describe("confirmation polling (M5 part F)", () => {
  it("polls every 250 ms by default", () => expect(DEFAULT_POLL_MS).toBe(250));
});
