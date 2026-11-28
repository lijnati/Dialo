# Dialo voice agent

ElevenLabs Agents + Twilio in front of the M2 server. The agent is defined as code in `voice/agent.config.json` and
`voice/system-prompt.md`, checked by `scripts/voice-lint.ts`, and pushed by `scripts/voice-sync.ts`.

## Step 0 research (28 Nov 2026, current ElevenLabs docs)

### S1: inbound calls on a Twilio number — supported

- Native integration: import the Twilio number into ElevenLabs and assign the agent. It handles inbound (and outbound) calls with no relay server.
  Docs: [Twilio native integration](https://elevenlabs.io/docs/eleven-agents/phone-numbers/twilio-integration/native-integration), API [`POST /v1/convai/phone-numbers`](https://elevenlabs.io/docs/eleven-agents/api-reference/phone-numbers/create)
  (`provider: "twilio"`, `phone_number`, `sid`, `token`, `agent_id`).
- Only numbers **purchased in Twilio** support inbound calls. A verified caller ID is outbound-only and cannot be assigned to an agent.
- Exact steps (automated by `scripts/voice-sync.ts`):
  1. Buy a Voice-capable number in the Twilio console.
  2. Put `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_PHONE_NUMBER` in `server/.env`.
  3. Run voice-sync. It imports the number and assigns the agent, and the number's voice webhook then points at `api.elevenlabs.io`.

Twilio trial restrictions, all observed on this account:

- Every inbound call first hears Twilio's trial message, and the caller must press a key.
- Outbound calls can only go to verified caller IDs.
- Outbound calls to Ethiopia are blocked until **Voice > Settings > Geo permissions > Ethiopia** is enabled.
- **A trial account cannot call its own number into the agent.** The caller-side gate and the callee-side gate deadlock, Twilio hangs up after 13 s, and ElevenLabs' inbound webhook is never requested (checked with Twilio Call Events).

What to buy: upgrading Twilio (about a $20 top-up) removes the trial message and the deadlock. Then calls can be fully scripted from Twilio's API with no human, and inbound callers hear no trial prompt.

### S2: keypad digits (DTMF) — supported, used (`PIN_MODE=dtmf`)

- `conversation_config.conversation.dtmf_input_settings` = `{ dtmf_input_timeout, hash_terminator, redact_input }`
  ([multimodal input](https://elevenlabs.io/docs/eleven-agents/customization/multimodal-input); added in the [Aug 2026 changelog](https://elevenlabs.io/docs/changelog/2026/8/31)).
- What the platform does with the digits:
  - **Transcript:** with `redact_input: true`, the caller's keypad entries are replaced by a redaction marker in the transcript, conversation log and analysis. Observed on the real call: the user turns show `<REDACTED>`.
  - **LLM and tool calls:** the LLM still receives the digits, because it has to pass them to `confirm_send`. The docs state that digits passed to a tool are not redacted. The `confirm_send` tool-call parameters in the conversation record therefore contain the PIN, kept for the configured retention (3 days).
- Proven end to end on a real phone call (conversation `conv_1801m8gj4jnpecsaf0zk3z9fqa7d`): PIN typed, then `#`, then `confirm_send`, then "Sent".
- Production needs keypad capture where the PIN never reaches the agent at all, for example a Twilio `<Gather>` step that posts digits straight to the server. That is out of scope for M3. Spoken PINs are still accepted as a fallback (`normalizeSpokenPin`).

### S3: binding parameters, headers, timeouts, speech before tools

- **Platform value binding:** a body property with `dynamic_variable: "system__caller_id"` is filled by the platform. Only one of `description` / `dynamic_variable` / `constant_value` / `is_system_provided` / `is_omitted` may be set, so a bound property has no description and the LLM never sees or fills it.
  Docs: [dynamic variables](https://elevenlabs.io/docs/eleven-agents/customization/personalization/dynamic-variables) (`system__caller_id`, `system__called_number`, `system__call_sid`) and [LiteralJsonSchemaProperty](https://elevenlabs.io/docs/api-reference/agents/simulate-conversation-stream).
- **Custom headers:** `api_schema.request_headers` accepts a literal string, `{ "secret_id": ... }` (workspace secret), a dynamic variable, or an env var.
  Secrets are created with [`POST /v1/convai/secrets`](https://elevenlabs.io/docs/eleven-agents/api-reference/workspace/secrets/create). Header options: [agents-as-code tools](https://elevenlabs.io/docs/eleven-agents/customization/agents-as-code/tools).
- **Timeout:** `response_timeout_secs`, 5–300 s, default 20. `confirm_send` uses 20 s (8 s polling plus PIN check).
- **Speech before tools:** `pre_tool_speech: "auto" | "force" | "off"`. We force it for `confirm_send`, `add_recipient` and `freeze_wallet` (on-chain work). On the real call the agent said "Thanks. Processing your request." before `confirm_send`.
- **Simulation:** `POST /v1/convai/agents/{id}/simulate-conversation` was **removed on 31 Oct 2026** ([deprecation note](https://elevenlabs.io/docs/eleven-agents/api-reference/agents/simulate-conversation)). Conversation scripts were therefore run as real calls or over HTTP.

### Observed on a real call (not in the docs)

- **Outbound calls report the agent's own Twilio number as `system__caller_id`.** `system__called_number` is the person called.
  The real-call test was outbound (the agent dialed a phone in Ethiopia), so the tools acted as the identity enrolled for the Twilio number itself.
  On inbound calls, the production path, `system__caller_id` is the caller.
  Never use outbound calls with this binding for real users: every outbound call would act as one shared identity.

## Decisions

| Item | Choice | Why |
|---|---|---|
| PIN mode | `dtmf` (`metadata.pin_mode`), spoken accepted as fallback | DTMF proven on a real call with transcript redaction; spoken PINs would sit in transcripts |
| Identity | `caller_id` bound to `system__caller_id` on all 5 tools | The LLM cannot supply or change it; enforced by voice-lint |
| Auth | `x-dialo-secret` header from ElevenLabs secret `dialo_tool_secret` | Git holds only the secret's name |
| LLM | `gemini-2.5-flash`, temperature 0 | Fast tool calling; deterministic |
| ASR | `asr.keywords`: Abebe, Chaltu, Dialo, test USDC | Without them, phone ASR heard "Abebe" as Abigail / ABN / Abbeville |
| Silence | `turn_timeout` 10 s (re-prompt once), `silence_end_call_timeout` 25 s, `end_call` tool | "Ask once, then end the call" |
| Privacy | `record_voice: false`, `delete_audio: true`, `retention_days: 3` | Smallest retention that still allows the transcript review |

## Operations

```powershell
cd server
npx tsx ../scripts/voice-lint.ts          # static safety checks (also runs in pnpm test)
npx tsx ../scripts/voice-sync.ts          # create/update secret, 5 tools, agent, Twilio number (idempotent)
npx tsx ../scripts/unlock.ts <+E.164 | vault>   # admin: unfreeze on chain + clear DB PIN lock (local only)
```

Before a demo: run `unlock.ts` for the demo number, check `curl https://dialo-blush.vercel.app/healthz` shows `"low_balance":false`, and confirm the Supabase project is active.

## Hosting

- Deployed to **Vercel Functions** (`https://dialo-blush.vercel.app`, region fra1, project root `server/`) at the user's request, after the Railway trial expired.
- This **breaks the single-instance design**: Vercel may run several instances at once. The rate limiter and the per-user PIN lock are per instance; the DB PIN counter stays atomic and authoritative.
- Mitigations in `server/src/vercel.ts`:
  - queued `report_pin`/freeze transactions are kept alive with `waitUntil`. Verified: a 3-wrong-PIN lockout froze the vault on chain.
  - the reconciler runs opportunistically on requests, at most every 30 s, instead of on a timer.
- The intended host is one always-on instance with no autoscaling (Railway Hobby or Render Starter). `server/Dockerfile` is provided for that path but **was not built or tested** (no Docker on this machine).
- `DEMO_SHOW_REJECTIONS=true` is set for recording. It must be `false` outside recordings: rejected sends then cost no fees and nothing lands on chain.
- Env vars on the host: `SOLANA_RPC_URL`, `OPERATOR_SECRET_KEY`, `PHONE_HMAC_KEY`, `PIN_PEPPER`, `TOOL_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DEMO_SHOW_REJECTIONS`, `RATE_LIMIT_PER_MIN`, `PORT` (required by the schema, unused on Vercel).
  `ADMIN_KEYPAIR_PATH`, `ELEVENLABS_API_KEY` and `TWILIO_*` are **not** set on the host.
