import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { loadEnv } from "./env";
import { createLogger } from "./log";
import { DialoService } from "./service";
import { SolanaChain } from "./solana";
import { SupabaseStore } from "./supabase-store";

async function main() {
  // Local dev convenience: read ./.env if present. Hosted envs set real variables instead.
  try {
    process.loadEnvFile();
  } catch {
    // no .env file
  }
  const log = createLogger();
  const env = loadEnv(); // throws with a list of missing or weak values; never prints them
  const chain = new SolanaChain(env.rpcUrl, env.operatorSecretKey);
  env.operatorSecretKey.fill(0); // the Keypair holds its own copy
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
    { ...info, send_mode: env.demoShowRejections ? "skipPreflight (rejections land on chain)" : "preflight on" },
    "dialo server starting"
  );

  const reconcile = () =>
    service.reconcile().catch((e) => log.warn({ err: (e as Error).message }, "reconcile pass failed"));
  await reconcile();
  setInterval(reconcile, 30_000).unref();

  const app = createApp({ service, chain, log, toolSecret: env.toolSecret, phoneHmacKey: env.phoneHmacKey });
  serve({ fetch: app.fetch, port: env.port }, (a) => log.info({ port: a.port }, "listening"));
}

main().catch((e) => {
  process.stderr.write(`${(e as Error).message}\n`);
  process.exit(1);
});
