// Creates or updates the Dialo ElevenLabs agent from voice/agent.config.json. Idempotent: tools and the agent are
// matched by name, the tool secret is stored once as an ElevenLabs workspace secret, and a Twilio number (if
// TWILIO_* is set) is imported once and pointed at the agent. Prints ids only; never prints keys.
// Usage (from server/): npx tsx ../scripts/voice-sync.ts [--update-secret]
// Reads server/.env: ELEVENLABS_API_KEY, TOOL_SECRET, optional TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN /
// TWILIO_PHONE_NUMBER. Node builtins only.
import { existsSync, readFileSync } from "fs";
import path from "path";
import { lintVoiceConfig, loadVoiceFiles, ROOT, type VoiceConfig, type VoiceTool } from "./voice-lint";

const API = "https://api.elevenlabs.io";
const envFile = path.join(ROOT, "server/.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
const KEY = process.env.ELEVENLABS_API_KEY ?? "";
const SECRETS = [KEY, process.env.TOOL_SECRET ?? "", process.env.TWILIO_AUTH_TOKEN ?? ""].filter((s) => s.length >= 8);
const out = (l: string) => process.stdout.write(l + "\n");
const redact = (s: string) => SECRETS.reduce((acc, v) => acc.split(v).join("[redacted]"), s);

async function api<T = any>(method: string, p: string, body?: unknown): Promise<T> {
  const r = await fetch(API + p, {
    method,
    headers: { "xi-api-key": KEY, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${p} -> ${r.status}: ${redact(text).slice(0, 800)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

export function toolConfig(t: VoiceTool, c: VoiceConfig, secretId: string) {
  return {
    type: "webhook",
    name: t.name,
    description: t.description,
    response_timeout_secs: t.response_timeout_secs ?? 20,
    pre_tool_speech: t.pre_tool_speech ?? "auto",
    api_schema: {
      url: `${c.metadata.server_url}${t.path}`,
      method: "POST",
      content_type: "application/json",
      request_headers: { "x-dialo-secret": { secret_id: secretId } },
      request_body_schema: {
        type: "object",
        description: `Body for ${t.name}`,
        required: t.required,
        properties: t.properties,
      },
    },
  };
}

export function agentPayload(c: VoiceConfig, prompt: string, toolIds: string[]) {
  const a = c.agent;
  const pin = c.pin_mode_instructions[c.metadata.pin_mode]!;
  return {
    name: a.name,
    tags: ["dialo", "devnet"],
    conversation_config: {
      agent: {
        first_message: a.first_message,
        language: a.language,
        prompt: {
          prompt: prompt.replace("<<PIN_MODE_INSTRUCTIONS>>", pin),
          llm: a.llm,
          temperature: a.temperature,
          tool_ids: toolIds,
          built_in_tools: {
            end_call: { type: "system", name: "end_call", description: "", params: { system_tool_type: "end_call" } },
          },
        },
      },
      tts: { voice_id: a.voice_id, model_id: a.tts_model },
      // Boost the demo contact names: phone-line ASR heard "Abebe" as "Abigail", "ABN", "Abbeville".
      asr: { keywords: a.asr_keywords ?? [] },
      turn: a.turn,
      conversation: {
        max_duration_seconds: a.max_duration_seconds,
        dtmf_input_settings: c.metadata.pin_mode === "dtmf" ? a.dtmf_input_settings : null,
      },
    },
    platform_settings: { privacy: a.privacy },
  };
}

async function main() {
  if (!KEY) throw new Error("ELEVENLABS_API_KEY is missing from server/.env");
  const toolSecret = process.env.TOOL_SECRET ?? "";
  if (toolSecret.length < 32) throw new Error("TOOL_SECRET is missing from server/.env");
  const { configText, config: c, promptText } = loadVoiceFiles();
  const errs = lintVoiceConfig(configText, promptText, SECRETS);
  if (errs.length) throw new Error(`voice-lint failed:\n- ${errs.join("\n- ")}`);
  if (c.metadata.server_url.includes("REPLACE"))
    throw new Error("set metadata.server_url to the deployed https host first");

  // 1. Tool secret as a workspace secret (the config in git only names it).
  const secretName = c.metadata.secret_refs["x-dialo-secret"]!;
  const secrets = await api<{ secrets: { secret_id: string; name: string }[] }>("GET", "/v1/convai/secrets");
  let secretId = secrets.secrets.find((s) => s.name === secretName)?.secret_id;
  if (!secretId) {
    secretId = (await api("POST", "/v1/convai/secrets", { type: "new", name: secretName, value: toolSecret }))
      .secret_id;
    out(`secret ${secretName}: created`);
  } else if (process.argv.includes("--update-secret")) {
    await api("PATCH", `/v1/convai/secrets/${secretId}`, { type: "update", name: secretName, value: toolSecret });
    out(`secret ${secretName}: updated`);
  } else out(`secret ${secretName}: exists (pass --update-secret after rotating TOOL_SECRET)`);

  // 2. Tools, matched by name.
  const existing = await api<{ tools: { id: string; tool_config: { name: string } }[] }>("GET", "/v1/convai/tools");
  const toolIds: string[] = [];
  for (const t of c.tools) {
    const cfg = toolConfig(t, c, secretId!);
    const found = existing.tools.find((x) => x.tool_config?.name === t.name);
    if (found) {
      await api("PATCH", `/v1/convai/tools/${found.id}`, { tool_config: cfg });
      toolIds.push(found.id);
      out(`tool ${t.name}: updated ${found.id}`);
    } else {
      const created = await api("POST", "/v1/convai/tools", { tool_config: cfg });
      toolIds.push(created.id);
      out(`tool ${t.name}: created ${created.id}`);
    }
  }

  // 3. The agent, matched by name.
  const payload = agentPayload(c, promptText, toolIds);
  const agents = await api<{ agents: { agent_id: string; name: string }[] }>(
    "GET",
    `/v1/convai/agents?search=${encodeURIComponent(c.agent.name)}&page_size=30`
  );
  let agentId = agents.agents.find((a) => a.name === c.agent.name)?.agent_id;
  if (agentId) {
    await api("PATCH", `/v1/convai/agents/${agentId}`, payload);
    out(`agent: updated ${agentId}`);
  } else {
    agentId = (await api("POST", "/v1/convai/agents/create", payload)).agent_id;
    out(`agent: created ${agentId}`);
  }

  // 4. Twilio number (optional), imported once and assigned to the agent for inbound calls.
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_PHONE_NUMBER: phone } = process.env;
  if (sid && token && phone) {
    const nums = await api<any[]>("GET", "/v1/convai/phone-numbers");
    const found = nums.find((n) => n.phone_number === phone);
    if (found) {
      await api("PATCH", `/v1/convai/phone-numbers/${found.phone_number_id}`, { agent_id: agentId });
      out(`phone ${phone}: assigned to agent (${found.phone_number_id})`);
    } else {
      const created = await api("POST", "/v1/convai/phone-numbers", {
        provider: "twilio",
        label: "Dialo devnet",
        phone_number: phone,
        sid,
        token,
        agent_id: agentId,
        enable_sms: false,
      });
      out(`phone ${phone}: imported and assigned (${created.phone_number_id})`);
    }
  } else out("phone: TWILIO_* not set, skipped");

  out(`\nagent_id=${agentId}  pin_mode=${c.metadata.pin_mode}  tools=${c.metadata.server_url}/tools/*`);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write(redact(`voice-sync failed: ${(e as Error).message}`) + "\n");
    process.exitCode = 1; // not process.exit(): avoids a libuv assert on Windows with open fetch handles
  });
}
