// Runs after `next build` (see package.json "build"). Fails if the built output contains any server secret name, or
// any secret value from server/.env when that file exists locally.
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const WEB = path.resolve(__dirname, "../..");
const OUT = path.join(WEB, ".next");
// "service_role" alone is not listed: supabase-js doc comments contain it. A real service-role JWT carries
// base64('"role":"service_role"'), which is listed instead. supabase-js also mentions the bare `sb_secret_` prefix,
// so only a prefix followed by a key body counts.
const KEY_SHAPES = [/sb_secret_[A-Za-z0-9_-]{16,}/];
const NAMES = ["SUPABASE_SERVICE_ROLE_KEY", "InJvbGUiOiJzZXJ2aWNlX3JvbGUi", "OPERATOR_SECRET_KEY", "TOOL_SECRET", "PHONE_HMAC_KEY", "PIN_PEPPER", "ADMIN_KEYPAIR"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) return f === "cache" ? [] : files(p);
    return /\.(js|mjs|cjs|html|json|txt|rsc|map|css|body|meta)$/.test(f) ? [p] : [];
  });
}

function serverEnvValues(): string[] {
  const p = path.resolve(WEB, "../server/.env");
  if (!existsSync(p)) return [];
  // SOLANA_RPC_URL: the server's private Helius key (M5); the web app has its own origin-restricted key.
  const keep = ["SOLANA_RPC_URL", "OPERATOR_SECRET_KEY", "PHONE_HMAC_KEY", "PIN_PEPPER", "TOOL_SECRET", "SUPABASE_SERVICE_ROLE_KEY", "ELEVENLABS_API_KEY", "TWILIO_AUTH_TOKEN"];
  return readFileSync(p, "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z_]+)=(.*)$/))
    .filter((m): m is RegExpMatchArray => !!m && keep.includes(m[1]!) && m[2]!.trim().length >= 16)
    .map((m) => m[2]!.trim().replace(/^["']|["']$/g, ""));
}

describe("built bundle has no server secrets", () => {
  it("a build exists", () => expect(existsSync(OUT), "run `pnpm build` first").toBe(true));
  const all = existsSync(OUT) ? files(OUT) : [];
  it("scans the build output", () => expect(all.length).toBeGreaterThan(10));
  const values = serverEnvValues();
  it("checks names and local server values", () => {
    const hits: string[] = [];
    for (const f of all) {
      const text = readFileSync(f, "utf8");
      for (const n of NAMES) if (text.includes(n)) hits.push(`${path.relative(WEB, f)}: ${n}`);
      for (const re of KEY_SHAPES) if (re.test(text)) hits.push(`${path.relative(WEB, f)}: ${re}`);
      for (const v of values) if (text.includes(v)) hits.push(`${path.relative(WEB, f)}: <value of a server secret>`);
    }
    expect(hits).toEqual([]);
  });
});
