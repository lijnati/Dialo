import { afterAll, describe, expect, it } from "vitest";
import { createApp, RateLimiter } from "../src/app";
import { assertNoSecretsLogged, HMAC_KEY, log, logLines, PHONE, PIN, setup, TOOL_SECRET } from "./fakes";

async function makeApp(limiter?: RateLimiter) {
  const s = await setup();
  const app = createApp({
    service: s.service,
    chain: s.chain,
    log,
    toolSecret: TOOL_SECRET,
    phoneHmacKey: HMAC_KEY,
    rateLimiter: limiter,
  });
  const call = async (tool: string, body: unknown, secret: string | null = TOOL_SECRET) => {
    const r = await app.request(`/tools/${tool}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(secret === null ? {} : { "x-dialo-secret": secret }) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: r.status, json: (): Promise<any> => r.json() };
  };
  return { ...s, app, call };
}

describe("http layer", () => {
  it("401 for a missing or wrong secret", async () => {
    const { call } = await makeApp();
    expect((await call("get_balance", { caller_id: PHONE }, null)).status).toBe(401);
    expect((await call("get_balance", { caller_id: PHONE }, "wrong")).status).toBe(401);
    expect((await call("get_balance", { caller_id: PHONE }, TOOL_SECRET + "x")).status).toBe(401);
  });

  it("rejects unknown body keys, so the agent cannot smuggle a wallet or amount", async () => {
    const { call, chain } = await makeApp();
    const r = await call("confirm_send", {
      caller_id: PHONE,
      intent_id: "6f1c3a52-0f4e-4b8a-9d3e-2a7b6c5d4e3f",
      pin: PIN,
      amount: "500",
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: false, code: "bad_request" });
    const w = await call("prepare_send", { caller_id: PHONE, recipient_name: "Abebe", amount: "5", wallet: "x" });
    expect((await w.json()).code).toBe("bad_request");
    expect(chain.sends).toHaveLength(0);
  });

  it("rejects a non-string amount and malformed JSON", async () => {
    const { call } = await makeApp();
    expect(
      (await (await call("prepare_send", { caller_id: PHONE, recipient_name: "Abebe", amount: 5 })).json()).code
    ).toBe("bad_request");
    expect((await (await call("get_balance", "{not json")).json()).code).toBe("bad_request");
  });

  it("limits the body to 4 KB", async () => {
    const { call } = await makeApp();
    const r = await call("get_balance", { caller_id: PHONE, pad: "x".repeat(5000) });
    expect(r.status).toBe(413);
  });

  it("runs the happy path end to end over HTTP", async () => {
    const { call, chain } = await makeApp();
    const bal = await (await call("get_balance", { caller_id: PHONE })).json();
    expect(bal).toMatchObject({ ok: true, code: "balance", data: { balance: "100" } });
    const prep = await (await call("prepare_send", { caller_id: PHONE, recipient_name: "abebe", amount: "5" })).json();
    expect(prep.code).toBe("confirm_required");
    const sent = await (
      await call("confirm_send", { caller_id: PHONE, intent_id: prep.data.intent_id, pin: PIN })
    ).json();
    expect(sent).toMatchObject({ ok: true, code: "sent" });
    expect(chain.landed).toHaveLength(1);
  });

  it("unknown callers and unknown tools", async () => {
    const { call } = await makeApp();
    expect((await (await call("get_balance", { caller_id: "+12015550199" })).json()).code).toBe("unknown_caller");
    expect((await (await call("get_balance", { caller_id: "12345" })).json()).code).toBe("unknown_caller");
    expect((await (await call("drain_vault", { caller_id: PHONE })).json()).code).toBe("unknown_tool");
  });

  it("rate limits each vault to 10 calls a minute", async () => {
    const { call } = await makeApp(new RateLimiter(10, 60_000));
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await (await call("get_balance", { caller_id: PHONE })).json()).code);
    expect(codes.slice(0, 10).every((c) => c === "balance")).toBe(true);
    expect(codes[10]).toBe("rate_limited");
  });

  it("/healthz reports RPC and a low_balance flag, nothing secret", async () => {
    const { app } = await makeApp();
    const body: any = await (await app.request("/healthz")).json();
    expect(body).toEqual({ ok: true, rpc: true, operator_sol: 0.42, low_balance: true });
  });
});

describe("logs", () => {
  it("redacts sensitive fields even if code logs them by mistake", () => {
    log.info({ pin: PIN, caller_id: PHONE, headers: { "x-dialo-secret": TOOL_SECRET } }, "oops");
    expect(logLines.at(-1)).toContain("[redacted]");
  });

  // Every log line from this file's tests (other files run in their own workers and check there).
  afterAll(() => assertNoSecretsLogged());
});

describe("M3: voice-facing behavior", () => {
  async function appWith(rateLimitPerMin?: number) {
    const s = await setup();
    const app = createApp({
      service: s.service,
      chain: s.chain,
      log,
      toolSecret: TOOL_SECRET,
      phoneHmacKey: HMAC_KEY,
      rateLimitPerMin,
    });
    // The request exactly as an ElevenLabs webhook tool sends it: POST, JSON body holding only the schema's
    // properties (caller_id filled from system__caller_id), our secret header, plus the platform's own headers.
    const el = async (tool: string, body: Record<string, string>) => {
      const r = await app.request(`/tools/${tool}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-dialo-secret": TOOL_SECRET,
          "user-agent": "ElevenLabs/1.0",
          accept: "*/*",
        },
        body: JSON.stringify({ caller_id: PHONE, ...body }),
      });
      return { status: r.status, body: (await r.json()) as any };
    };
    return { ...s, el };
  }

  it("RATE_LIMIT_PER_MIN=20: the 21st call in a minute is rate limited", async () => {
    const { el } = await appWith(20);
    const codes: string[] = [];
    for (let i = 0; i < 21; i++) codes.push((await el("get_balance", {})).body.code);
    expect(codes.slice(0, 20).every((c) => c === "balance")).toBe(true);
    expect(codes[20]).toBe("rate_limited");
  });

  it("defaults to 20 calls a minute when no limit is passed", async () => {
    const { el } = await appWith();
    for (let i = 0; i < 20; i++) expect((await el("get_balance", {})).body.code).toBe("balance");
    expect((await el("get_balance", {})).body.code).toBe("rate_limited");
  });

  it("accepts the exact ElevenLabs request shape for all five tools", async () => {
    const { el, chain } = await appWith();
    expect((await el("get_balance", {})).body.code).toBe("balance");
    const prep = await el("prepare_send", { recipient_name: "Abebe", amount: "5" });
    expect(prep).toMatchObject({ status: 200, body: { code: "confirm_required" } });
    const sent = await el("confirm_send", { intent_id: prep.body.data.intent_id, pin: PIN });
    expect(sent.body.code).toBe("sent");
    expect((await el("add_recipient", { recipient_name: "Chaltu" })).body.code).toBe("recipient_pending");
    expect((await el("freeze_wallet", {})).body.code).toBe("frozen");
    expect(chain.landed).toHaveLength(1);
  });

  it("a spoken PIN is normalized before verification", async () => {
    const { el } = await appWith();
    const prep = await el("prepare_send", { recipient_name: "Abebe", amount: "5" });
    const spoken = "four, eight, two, one"; // PIN 4821
    expect((await el("confirm_send", { intent_id: prep.body.data.intent_id, pin: spoken })).body.code).toBe("sent");
  });

  it("a normalized wrong PIN still counts as a wrong attempt, and unsupported forms do too", async () => {
    const { el, store } = await appWith();
    const prep = await el("prepare_send", { recipient_name: "Abebe", amount: "5" });
    const id = prep.body.data.intent_id;
    expect((await el("confirm_send", { intent_id: id, pin: "nine nine nine nine" })).body).toMatchObject({
      code: "wrong_pin",
      data: { attempts_left: 2 },
    });
    expect((await el("confirm_send", { intent_id: id, pin: "double four two one" })).body.code).toBe("wrong_pin");
    expect(store.users[0]!.pin_attempts).toBe(2);
  });
});
