// Static checks on the voice agent definition. Fails (exit 1) if caller identity could come from the LLM, if a
// tool exposes an address/phone/secret parameter, if any secret is inlined, if the prompt lost its safety rules,
// or if a tool URL is not https. Also run as a vitest test (server/test/voice-config.test.ts).
// Usage: npx tsx scripts/voice-lint.ts      (node builtins only, so it runs from the repo root or server/)
import { readFileSync } from "fs";
import path from "path";

export const ROOT = path.resolve(__dirname, "..");
export const PLATFORM_IDENTITY_VAR = "system__caller_id";
export const DEMO_IDENTITY_VAR = "dialo_demo_caller_id"; // Plan B only, needs metadata.demo_web_mode = true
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
export interface VoiceConfig {
  metadata: {
    pin_mode: string;
    identity_variable: string;
    server_url: string;
    secret_refs: Record<string, string>;
    demo_web_mode?: boolean;
  };
  pin_mode_instructions: Record<string, string>;
  agent: Record<string, any> & { prompt_file: string };
  tools: VoiceTool[];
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

  // Rule 1: identity comes from the platform, never the LLM.
  const idVar = m.identity_variable;
  if (idVar !== PLATFORM_IDENTITY_VAR && !(idVar === DEMO_IDENTITY_VAR && m.demo_web_mode === true)) {
    errs.push(
      `metadata.identity_variable must be ${PLATFORM_IDENTITY_VAR} (or ${DEMO_IDENTITY_VAR} with demo_web_mode)`
    );
  }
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
      if (cid.dynamic_variable !== idVar) errs.push(`${where}: caller_id must be bound to ${idVar}`);
      for (const k of ["description", "constant_value", "is_system_provided", "is_omitted", "enum"]) {
        if (k in cid) errs.push(`${where}: caller_id must not have "${k}" (the LLM could fill or see it)`);
      }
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
    "voice-lint: OK (5 tools, caller_id bound to the platform, no secrets inlined, prompt rules present)\n"
  );
}
