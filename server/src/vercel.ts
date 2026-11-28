// Vercel Functions entry (api/index.ts re-exports this). Same app and service as src/index.ts, built once per
// function instance.
//
// shortcut: serverless breaks the single-instance design (see docs/M3-REPORT.md, NO-GO deviation). Instances can run
// in parallel, so the rate limiter and per-user PIN lock are per instance (the DB PIN counter stays atomic and
// authoritative). Queued report_pin/freeze transactions are kept alive with waitUntil, and the reconciler runs
// opportunistically on requests at most every 30 s instead of on a timer. Upgrade: a single always-on host.
import { waitUntil } from "@vercel/functions";
import { createApp } from "./app";
import { loadEnv } from "./env";
import { createLogger } from "./log";
import { DialoService } from "./service";
import { SolanaChain } from "./solana";
import { SupabaseStore } from "./supabase-store";

type Booted = { app: ReturnType<typeof createApp>; service: DialoService };
let booting: Promise<Booted> | null = null;
let lastReconcile = 0;

async function boot(): Promise<Booted> {
  const log = createLogger();
  const env = loadEnv();
  const chain = new SolanaChain(env.rpcUrl, env.operatorSecretKey);
  const info = await chain.init();
  const store = new SupabaseStore(env.supabaseUrl, env.supabaseServiceRoleKey);
  const service = new DialoService({
    store,
    chain,
    log,
    pinPepper: env.pinPepper,
    demoShowRejections: env.demoShowRejections,
  });
  log.info(
    {
      ...info,
      host: "vercel",
      send_mode: env.demoShowRejections ? "skipPreflight (rejections land on chain)" : "preflight on",
    },
    "dialo server starting"
  );
  const app = createApp({
    service,
    chain,
    log,
    toolSecret: env.toolSecret,
    phoneHmacKey: env.phoneHmacKey,
    rateLimitPerMin: env.rateLimitPerMin,
  });
  return { app, service };
}

async function handler(req: Request): Promise<Response> {
  booting ??= boot().catch((e) => {
    booting = null; // retry the boot on the next request
    throw e;
  });
  const { app, service } = await booting;
  const res = await app.fetch(req);
  // Chain work queued by this request (PIN reports, lockout freeze) must outlive the response.
  waitUntil(service.queue.idle());
  if (Date.now() - lastReconcile > 30_000) {
    lastReconcile = Date.now();
    waitUntil(service.reconcile().catch(() => undefined));
  }
  return res;
}

export const GET = handler;
export const POST = handler;
