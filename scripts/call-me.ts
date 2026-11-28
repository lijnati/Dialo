// "Dialo calls you": places ONE outbound call from the Dialo Twilio number to an ENROLLED phone, using the outbound
// agent (caller_id bound to system__called_number, the number dialed here). Admin-only and local by design: it needs
// ELEVENLABS_API_KEY and the server secrets from server/.env. There is deliberately no endpoint, button or webhook that
// can trigger a call, so nobody can use Dialo to spam a number.
// Usage (from server/): npx tsx ../scripts/call-me.ts <+E.164 enrolled phone> [--demo-vault]
// Prints only the conversation id (never the phone number, keys or PIN).
//
// --demo-vault is the honest FALLBACK (M3 behaviour): the call uses the INBOUND agent, whose identity is
// system__caller_id, which on an outbound call is the Dialo Twilio number itself. The person who answers then acts as
// the Twilio number's demo vault (2hzH…U5rC), not as their own. Anything recorded this way must say so on screen.
import { existsSync, readFileSync } from "fs";
import path from "path";
import { loadEnv } from "../server/src/env";
import { normalizePhone, phoneHash } from "../server/src/phone";
import { SupabaseStore } from "../server/src/supabase-store";

const ROOT = path.resolve(__dirname, "..");
const API = "https://api.elevenlabs.io";

async function main() {
  const envFile = path.join(ROOT, "server/.env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const env = loadEnv();
  const key = process.env.ELEVENLABS_API_KEY;
  const from = process.env.TWILIO_PHONE_NUMBER;
  if (!key || !from) throw new Error("ELEVENLABS_API_KEY and TWILIO_PHONE_NUMBER are required (server/.env)");

  const to = normalizePhone(process.argv[2] ?? "");
  if (!to) throw new Error("usage: call-me.ts <+E.164 phone>");
  const user = await new SupabaseStore(env.supabaseUrl, env.supabaseServiceRoleKey).getUserByPhoneHash(
    phoneHash(env.phoneHmacKey, to).toString("hex")
  );
  if (!user) throw new Error("refusing: that number is not enrolled");
  if (to === from) throw new Error("refusing: that is the Dialo number itself");

  const el = async (p: string, init?: RequestInit) => {
    const r = await fetch(API + p, { ...init, headers: { "xi-api-key": key, "content-type": "application/json" } });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${p} -> ${r.status}`);
    return j;
  };
  const cfg = JSON.parse(readFileSync(path.join(ROOT, "voice/agent.config.json"), "utf8"));
  const demoVault = process.argv.includes("--demo-vault");
  const name: string = demoVault ? cfg.agents.inbound.name : cfg.agents.outbound.name;
  if (!demoVault && cfg.agents.outbound.identity_variable !== "system__called_number")
    throw new Error("outbound agent binding changed");
  if (demoVault)
    process.stderr.write(
      "WARNING --demo-vault: the person who answers acts as the Dialo Twilio number's demo vault, not their own. " +
        "Label any recording accordingly.\n"
    );
  const agents = await el(`/v1/convai/agents?search=${encodeURIComponent(name)}&page_size=30`);
  const agentId = agents.agents?.find((a: { name: string }) => a.name === name)?.agent_id;
  if (!agentId) throw new Error("outbound agent not found; run voice-sync first");
  const nums: { phone_number: string; phone_number_id: string }[] = await el("/v1/convai/phone-numbers");
  const phoneId = nums.find((n) => n.phone_number === from)?.phone_number_id;
  if (!phoneId) throw new Error("Dialo Twilio number is not imported; run voice-sync first");

  const r = await el("/v1/convai/twilio/outbound-call", {
    method: "POST",
    body: JSON.stringify({ agent_id: agentId, agent_phone_number_id: phoneId, to_number: to }),
  });
  if (!r.success) throw new Error("outbound call was not accepted");
  process.stdout.write(`conversation_id=${r.conversation_id ?? "(not returned)"}\n`);
}

main().catch((e) => {
  process.stderr.write(`call-me failed: ${(e as Error).message}\n`);
  process.exitCode = 1;
});
