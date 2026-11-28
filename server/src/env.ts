import { z } from "zod";

const secret = (name: string) =>
  z.string({ required_error: `${name} is missing` }).min(32, `${name} must be at least 32 characters`);

const schema = z.object({
  SOLANA_RPC_URL: z.string({ required_error: "SOLANA_RPC_URL is missing" }).url("SOLANA_RPC_URL must be a URL"),
  // JSON array of 64 bytes, the format `solana-keygen` writes.
  OPERATOR_SECRET_KEY: secret("OPERATOR_SECRET_KEY").refine((v) => {
    try {
      const a = JSON.parse(v);
      return Array.isArray(a) && a.length === 64 && a.every((n) => Number.isInteger(n) && n >= 0 && n < 256);
    } catch {
      return false;
    }
  }, "OPERATOR_SECRET_KEY must be a JSON array of 64 bytes"),
  PHONE_HMAC_KEY: secret("PHONE_HMAC_KEY"),
  PIN_PEPPER: secret("PIN_PEPPER"),
  TOOL_SECRET: secret("TOOL_SECRET"),
  SUPABASE_URL: z.string({ required_error: "SUPABASE_URL is missing" }).url("SUPABASE_URL must be a URL"),
  SUPABASE_SERVICE_ROLE_KEY: secret("SUPABASE_SERVICE_ROLE_KEY"),
  DEMO_SHOW_REJECTIONS: z.enum(["true", "false"], {
    required_error: "DEMO_SHOW_REJECTIONS is missing",
    invalid_type_error: "DEMO_SHOW_REJECTIONS must be true or false",
  }),
  PORT: z
    .string({ required_error: "PORT is missing" })
    .regex(/^[1-9]\d{0,4}$/, "PORT must be a number from 1 to 65535")
    .transform(Number)
    .refine((p) => p <= 65535, "PORT must be a number from 1 to 65535"),
  // Per-vault tool calls per minute. Optional; one call uses ~6-8 tool calls.
  RATE_LIMIT_PER_MIN: z
    .string()
    .regex(/^[1-9]\d{0,3}$/, "RATE_LIMIT_PER_MIN must be a number from 1 to 9999")
    .default("20")
    .transform(Number),
});

export interface Env {
  rpcUrl: string;
  operatorSecretKey: Uint8Array;
  phoneHmacKey: string;
  pinPepper: string;
  toolSecret: string;
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  demoShowRejections: boolean;
  port: number;
  rateLimitPerMin: number;
}

/** Validates process env and throws one readable error listing every problem. Never echoes values. */
export function loadEnv(src: Record<string, string | undefined> = process.env): Env {
  const r = schema.safeParse(src);
  if (!r.success) {
    const msgs = r.error.issues.map((i) => `- ${i.message} (${i.path.join(".")})`);
    throw new Error(`invalid environment:\n${msgs.join("\n")}`);
  }
  const e = r.data;
  return {
    rpcUrl: e.SOLANA_RPC_URL,
    operatorSecretKey: Uint8Array.from(JSON.parse(e.OPERATOR_SECRET_KEY)),
    phoneHmacKey: e.PHONE_HMAC_KEY,
    pinPepper: e.PIN_PEPPER,
    toolSecret: e.TOOL_SECRET,
    supabaseUrl: e.SUPABASE_URL,
    supabaseServiceRoleKey: e.SUPABASE_SERVICE_ROLE_KEY,
    demoShowRejections: e.DEMO_SHOW_REJECTIONS === "true",
    port: e.PORT,
    rateLimitPerMin: e.RATE_LIMIT_PER_MIN,
  };
}
