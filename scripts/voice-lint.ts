// Static checks on the voice agent definitions (one config, two agents: inbound and outbound). Fails (exit 1) if
// caller identity could come from the LLM or from a client (web widget / custom dynamic variable), if an agent is
// public, if a tool exposes an address/phone/secret parameter, if any secret is inlined, if the prompt lost its
// safety rules, or if a tool URL is not https. Also run as a vitest test (server/test/voice-config.test.ts).
// The identity checks run on materializeTools(), the exact tool definitions voice-sync pushes.
// Usage: npx tsx scripts/voice-lint.ts      (node builtins only, so it runs from the repo root or server/)
import { readFileSync } from "fs";
import path from "path";

export const ROOT = path.resolve(__dirname, "..");
/**
 * The only allowed identity bindings, one per call direction. Both are platform (system__) variables, which clients
 * cannot set or override (ElevenLabs: custom dynamic variables "cannot use the system__ prefix or override system
 * variables"). Inbound: the number that called. Outbound: the number our admin-only call-me script dialed.
 */
export const IDENTITY_BINDINGS: Record<string, string> = {
  inbound: "system__caller_id",
  outbound: "system__called_number",
};
export const PLATFORM_IDENTITY_VAR = IDENTITY_BINDINGS.inbound!;
const LLM_PARAMS = new Set(["recipient_name", "amount", "intent_id", "pin"]);
const FORBIDDEN_PARAM = /wallet|address|phone|secret|key|seed|private|token|mnemonic|signature/i;
const SECRET_ENV_NAMES = [
  "TOOL_SECRET",
  "OPERATOR_SECRET_KEY",
  "ELEVENLABS_API_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "PIN_PEPPER",
  "PHONE_HMAC_KEY",
  "TWILIO_AUTH_TOKEN",
  "ADMIN_KEYPAIR_PATH",
];
const SECRET_PATTERNS: [string, RegExp][] = [
  ["long base58 string (key or secret)", /[1-9A-HJ-NP-Za-km-z]{43,}/],
  ["long hex string (secret)", /\b[0-9a-fA-F]{32,}\b/],
  ["ElevenLabs API key", /\bsk_[0-9a-zA-Z]{20,}/],
  ["Supabase secret key", /sb_secret_/],
  ["JWT", /eyJ[\w-]{10,}\.[\w-]{10,}\./],
  ["keypair byte array", /\[\s*\d{1,3}\s*(,\s*\d{1,3}\s*){31,}\]/],
  ["Twilio auth/SID", /\b(AC|SK)[0-9a-f]{32}\b/],
];

export interface VoiceTool {
  name: string;
  description: string;
  path: string;
  response_timeout_secs?: number;
  pre_tool_speech?: string;
  properties: Record<string, Record<string, unknown>>;
  required: string[];
}
export interface VoiceAgentDef {
  name: string;
  legacy_names?: string[];
  direction: string;
  identity_variable: string;
  assign_phone_number: boolean;
  first_message: string;
  asr_keywords?: string[];
}
export interface VoiceConfig {
  metadata: {
    pin_mode: string;
    server_url: string;
    secret_refs: Record<string, string>;
  };
  pin_mode_instructions: Record<string, string>;
  agents: Record<string, VoiceAgentDef>;
  agent: Record<string, any> & { prompt_file: string };
  tools: VoiceTool[];
}

/** The tools for one agent: the config's `caller_id: {bind: "identity"}` becomes a binding to that agent's variable. */
export function materializeTools(c: VoiceConfig, agentKey: string): VoiceTool[] {
  const idVar = c.agents[agentKey]!.identity_variable;
  return c.tools.map((t) => {
    const properties: VoiceTool["properties"] = {};
    for (const [k, v] of Object.entries(t.properties ?? {})) {
      properties[k] = k === "caller_id" && v.bind === "identity" ? { type: "string", dynamic_variable: idVar } : v;
    }
    return { ...t, properties };
  });
}

export function loadVoiceFiles(root = ROOT) {
  const configText = readFileSync(path.join(root, "voice/agent.config.json"), "utf8");
  const config = JSON.parse(configText) as VoiceConfig;
  const promptText = readFileSync(path.join(root, config.agent.prompt_file), "utf8");
  return { configText, config, promptText };
}

/** Returns a list of problems; empty means the config is safe to sync. */
export function lintVoiceConfig(configText: string, promptText: string, secretValues: string[] = []): string[] {
  const errs: string[] = [];
  let c: VoiceConfig;
  try {
    c = JSON.parse(configText);
  } catch {
    return ["agent.config.json is not valid JSON"];
  }
  const m = c.metadata ?? ({} as VoiceConfig["metadata"]);

  // Rule 1: identity comes from the platform, never the LLM or a client. One allowed binding per direction.
  const agentKeys = Object.keys(c.agents ?? {});
  if (agentKeys.length === 0) errs.push("agents: at least one agent is required");
  for (const k of agentKeys) {
    const a = c.agents[k]!;
    const want = IDENTITY_BINDINGS[a.direction];
    if (!want) errs.push(`agent ${k}: direction must be inbound or outbound`);
    else if (a.identity_variable !== want)
      errs.push(`agent ${k}: identity_variable must be ${want} for ${a.direction} calls (got ${a.identity_variable})`);
    if (!String(a.identity_variable).startsWith("system__"))
      errs.push(`agent ${k}: identity must be a platform system__ variable; custom variables can be set by a client`);
    if (a.direction === "outbound" && a.assign_phone_number)
      errs.push(`agent ${k}: an outbound agent must not answer inbound calls (assign_phone_number must be false)`);
    if (!a.name || !a.first_message) errs.push(`agent ${k}: name and first_message are required`);
  }
  if (c.agent?.auth?.enable_auth !== true)
    errs.push(
      "agent.auth.enable_auth must be true: no public widget, link or unauthenticated session may start an agent"
    );
  if (!["dtmf", "spoken"].includes(m.pin_mode)) errs.push("metadata.pin_mode must be dtmf or spoken");
  if (!c.pin_mode_instructions?.[m.pin_mode]) errs.push(`pin_mode_instructions.${m.pin_mode} is missing`);
  if (!Array.isArray(c.tools) || c.tools.length !== 5) errs.push("expected exactly 5 tools");
  const expected = ["get_balance", "prepare_send", "confirm_send", "add_recipient", "freeze_wallet"];
  for (const name of expected) if (!c.tools?.some((t) => t.name === name)) errs.push(`tool ${name} is missing`);

  for (const t of c.tools ?? []) {
    const where = `tool ${t.name}`;
    const cid = t.properties?.caller_id;
    if (!cid) errs.push(`${where}: caller_id is missing`);
    else {
      if (cid.bind !== "identity")
        errs.push(`${where}: caller_id must be bound to the agent identity ({"bind": "identity"})`);
      for (const k of Object.keys(cid)) {
        if (k !== "type" && k !== "bind")
          errs.push(`${where}: caller_id must not have "${k}" (the LLM or a client could fill or see it)`);
      }
    }
    for (const k of agentKeys.filter((x) => IDENTITY_BINDINGS[c.agents[x]!.direction])) {
      const mt = materializeTools(c, k).find((x) => x.name === t.name)!;
      const mc = mt.properties?.caller_id ?? {};
      const ok =
        Object.keys(mc).sort().join() === "dynamic_variable,type" &&
        mc.dynamic_variable === c.agents[k]!.identity_variable;
      if (cid && !ok) errs.push(`${where} (agent ${k}): materialized caller_id is not exactly the platform binding`);
    }
    if (!t.required?.includes("caller_id")) errs.push(`${where}: caller_id must be required`);

    // Rule 2: only the four LLM parameters, each LLM-described, none of them an address, phone or secret.
    for (const [name, prop] of Object.entries(t.properties ?? {})) {
      if (name === "caller_id") continue;
      if (!LLM_PARAMS.has(name)) errs.push(`${where}: parameter "${name}" is not allowed`);
      if (FORBIDDEN_PARAM.test(name)) errs.push(`${where}: parameter "${name}" looks like an address, phone or secret`);
      if ("dynamic_variable" in prop) errs.push(`${where}: "${name}" must not read a dynamic variable`);
      if (prop.type !== "string") errs.push(`${where}: "${name}" must be a string`);
    }
    for (const r of t.required ?? [])
      if (!(r in (t.properties ?? {}))) errs.push(`${where}: required "${r}" has no property`);

    // Rule 5: https only, and the path is the tool's own endpoint.
    if (t.path !== `/tools/${t.name}`) errs.push(`${where}: path must be /tools/${t.name}`);
    const url = `${m.server_url}${t.path}`;
    if (!/^https:\/\/[^\s/]+\//.test(url)) errs.push(`${where}: URL must be https (${url})`);
    const timeout = t.response_timeout_secs ?? 20;
    if (timeout < 5 || timeout > 300) errs.push(`${where}: response_timeout_secs must be 5-300`);
  }
  const cs = c.tools?.find((t) => t.name === "confirm_send");
  if (cs && (cs.response_timeout_secs ?? 20) < 15)
    errs.push("confirm_send needs response_timeout_secs >= 15 (8 s polling + PIN check)");

  // The secret header must be a reference to an ElevenLabs workspace secret, never a value.
  const ref = m.secret_refs?.["x-dialo-secret"];
  if (!ref || !/^dialo_[a-z_]{2,40}$/.test(ref))
    errs.push('metadata.secret_refs["x-dialo-secret"] must be a secret name (dialo_ + letters)');

  // Rule 3: nothing secret inlined in the config or the prompt.
  for (const [label, text] of [
    ["agent.config.json", configText],
    ["system prompt", promptText],
  ] as const) {
    for (const [what, re] of SECRET_PATTERNS) if (re.test(text)) errs.push(`${label} contains a ${what}`);
    for (const n of SECRET_ENV_NAMES) if (text.includes(n)) errs.push(`${label} mentions secret env ${n}`);
    for (const v of secretValues)
      if (v && v.length >= 8 && text.includes(v)) errs.push(`${label} contains a live secret value`);
  }

  // Rule 4: the prompt keeps its safety rules.
  const p = promptText.toLowerCase();
  if (!p.includes("verbatim")) errs.push('prompt must require reading say "verbatim"');
  if (!p.includes("never repeat the pin")) errs.push('prompt must say "never repeat the PIN"');
  if (!(p.includes("ignore") && p.includes("my number is")))
    errs.push('prompt must "ignore" caller-claimed identity ("my number is ...")');
  if (!p.includes("<<pin_mode_instructions>>")) errs.push("prompt must contain the <<PIN_MODE_INSTRUCTIONS>> slot");
  if (!p.includes("test usdc")) errs.push('prompt must call the money "test USDC"');
  return errs;
}

if (require.main === module) {
  const { configText, promptText } = loadVoiceFiles();
  const live = SECRET_ENV_NAMES.map((n) => process.env[n] ?? "").filter(Boolean);
  const errs = lintVoiceConfig(configText, promptText, live);
  if (errs.length) {
    process.stderr.write(`voice-lint: ${errs.length} problem(s)\n${errs.map((e) => `- ${e}`).join("\n")}\n`);
    process.exit(1);
  }
  process.stdout.write(
    `voice-lint: OK (agents: ${Object.keys(loadVoiceFiles().config.agents).join(
      ", "
    )}; 5 tools each, caller_id bound ` +
      "to a platform system__ variable, auth on, no secrets inlined, prompt rules present)\n"
  );
}
