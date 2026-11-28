import { createHash, timingSafeEqual } from "crypto";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Logger } from "./log";
import { normalizePhone, phoneHash } from "./phone";
import { normalizeSpokenPin } from "./pin";
import type { ChainPort } from "./ports";
import type { DialoService, ToolResult } from "./service";

const callerId = z.string().min(3).max(32);
const name = z.string().min(1).max(80);

const schemas = {
  get_balance: z.object({ caller_id: callerId }).strict(),
  prepare_send: z.object({ caller_id: callerId, recipient_name: name, amount: z.string().min(1).max(32) }).strict(),
  confirm_send: z
    .object({ caller_id: callerId, intent_id: z.string().uuid(), pin: z.string().min(1).max(64) })
    .strict(),
  add_recipient: z.object({ caller_id: callerId, recipient_name: name }).strict(),
  freeze_wallet: z.object({ caller_id: callerId }).strict(),
} as const;
type ToolName = keyof typeof schemas;

/** Fixed-window counter per vault: `limit` calls per `windowMs`. In memory, so per process. */
export class RateLimiter {
  private hits = new Map<string, { start: number; count: number }>();
  constructor(private limit = 20, private windowMs = 60_000, private now = () => Date.now()) {}
  allow(key: string): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || t - h.start >= this.windowMs) {
      this.hits.set(key, { start: t, count: 1 });
      return true;
    }
    h.count += 1;
    return h.count <= this.limit;
  }
}

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
/** Constant time regardless of where the strings differ or how long they are. */
export function secretMatches(given: string | undefined, expected: string): boolean {
  return timingSafeEqual(digest(given ?? ""), digest(expected));
}

export interface AppDeps {
  service: DialoService;
  chain: ChainPort;
  log: Logger;
  toolSecret: string;
  phoneHmacKey: string;
  rateLimiter?: RateLimiter;
  rateLimitPerMin?: number;
}

export function createApp(d: AppDeps) {
  const app = new Hono();
  const limiter = d.rateLimiter ?? new RateLimiter(d.rateLimitPerMin ?? 20);

  app.onError((err, c) => {
    d.log.error({ err: err.message, path: c.req.path }, "unhandled error");
    return c.json({ ok: false, code: "internal_error", say: "Sorry, something went wrong on our side." }, 500);
  });

  app.get("/healthz", async (c) => {
    let rpc = false;
    let sol: number | null = null;
    try {
      sol = await d.chain.operatorSol();
      rpc = true;
    } catch {
      // reported as rpc: false
    }
    return c.json({ ok: rpc, rpc, operator_sol: sol, low_balance: sol !== null && sol < 0.5 });
  });

  app.post(
    "/tools/:name",
    bodyLimit({
      maxSize: 4 * 1024,
      onError: (c) => c.json({ ok: false, code: "bad_request", say: "That request was too large." }, 413),
    }),
    async (c) => {
      if (!secretMatches(c.req.header("x-dialo-secret"), d.toolSecret)) {
        return c.json({ ok: false, code: "unauthorized", say: "Unauthorized." }, 401);
      }
      const tool = c.req.param("name") as ToolName;
      if (!Object.prototype.hasOwnProperty.call(schemas, tool))
        return reply(c, { ok: false, code: "unknown_tool", say: "Unknown tool." });

      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return reply(c, { ok: false, code: "bad_request", say: "I didn't catch that. Please try again." });
      }
      const parsed = schemas[tool].safeParse(body);
      if (!parsed.success) {
        d.log.info({ tool, issues: parsed.error.issues.map((i) => `${i.path.join(".")}:${i.code}`) }, "bad input");
        return reply(c, { ok: false, code: "bad_request", say: "I didn't catch that. Please try again." });
      }
      const input = parsed.data as Record<string, string>;

      const e164 = normalizePhone(input.caller_id!);
      if (!e164)
        return reply(c, { ok: false, code: "unknown_caller", say: "This number is not set up with Dialo yet." });
      const hash = phoneHash(d.phoneHmacKey, e164);
      const vaultKey = hash.toString("hex");
      if (!limiter.allow(vaultKey)) {
        return reply(c, { ok: false, code: "rate_limited", say: "Too many requests. Please wait a minute." });
      }

      const started = Date.now();
      const s = d.service;
      let res: ToolResult;
      switch (tool) {
        case "get_balance":
          res = await s.getBalance(hash);
          break;
        case "prepare_send":
          res = await s.prepareSend(hash, input.recipient_name!, input.amount!);
          break;
        case "confirm_send":
          // Spoken PIN mode: "one two three four" -> "1234". Anything else passes through and fails as a wrong PIN.
          res = await s.confirmSend(hash, input.intent_id!, normalizeSpokenPin(input.pin!));
          break;
        case "add_recipient":
          res = await s.addRecipient(hash, input.recipient_name!);
          break;
        case "freeze_wallet":
          res = await s.freezeWallet(hash);
          break;
      }
      // Log the vault prefix only: never the number, PIN or body.
      d.log.info({ tool, vault: vaultKey.slice(0, 8), code: res.code, ms: Date.now() - started }, "tool call");
      return reply(c, res);
    }
  );

  return app;
}

function reply(c: Context, r: ToolResult) {
  return c.json(r, 200);
}
