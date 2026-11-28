// The dashboard is read-only. Fails if page source imports a wallet adapter or signer, or calls any write method of
// the Supabase client or the Solana RPC.
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const WEB = path.resolve(__dirname, "../..");
const DIRS = ["app", "components", "lib"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|jsx?|mjs)$/.test(f) ? [p] : [];
  });
}

const FORBIDDEN: [string, RegExp][] = [
  ["wallet adapter", /@solana\/wallet-adapter|@wallet-standard|@solana\/connector/],
  ["signer / keypair", /\bKeypair\b|\bsignTransaction\b|\bsignAllTransactions\b|\bsignMessage\b|\bnacl\b/],
  ["RPC write", /\bsendTransaction\b|\bsendRawTransaction\b|\bsendAndConfirm\w*|\brequestAirdrop\b/],
  ["Supabase write", /\.(insert|update|upsert|delete)\s*\(/],
  ["Supabase rpc()", /\.rpc\s*\(/],
  ["server secret name", /SERVICE_ROLE|OPERATOR_SECRET_KEY|TOOL_SECRET|PHONE_HMAC_KEY|PIN_PEPPER/],
];

describe("no-write rule", () => {
  const all = DIRS.flatMap((d) => files(path.join(WEB, d)));
  it("scans real source files", () => expect(all.length).toBeGreaterThan(4));
  for (const [what, re] of FORBIDDEN) {
    it(`no ${what} in web source`, () => {
      const hits = all.filter((f) => re.test(readFileSync(f, "utf8"))).map((f) => path.relative(WEB, f));
      expect(hits).toEqual([]);
    });
  }
  it("the rule itself catches a violation", () => {
    expect(FORBIDDEN.some(([, re]) => re.test(`supabase().from("feed_events").insert({})`))).toBe(true);
    expect(FORBIDDEN.some(([, re]) => re.test(`import { Keypair } from "@solana/web3.js"`))).toBe(true);
  });
});
