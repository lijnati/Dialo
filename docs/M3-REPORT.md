# M3 report: voice agent, deployment, real phone call

Date: 28 Nov 2026. Cluster: devnet only. Token: test USDC (self-made devnet mint, not real USDC).

**Verdict up front: NO-GO for M4 as specified.**
- Only **1 of the 3 required consecutive real calls** was completed. The user stopped after call 1 passed.
- The server runs on **Vercel serverless**, which breaks the single-instance requirement. The user chose this after the Railway trial expired.

Everything else is built, deployed and verified, and both gaps can be closed without code changes (section 10).

## 1. Step 0 findings and decisions

Full notes with doc links are in [docs/VOICE.md](VOICE.md).

| Spike | Result | Decision |
|---|---|---|
| S1 inbound on a Twilio number | Supported natively: import the number, assign the agent. Twilio trial plays a message and needs a keypress on inbound, calls only verified numbers outbound, needs geo permission for Ethiopia, and **cannot call itself into the agent** (both trial gates deadlock and hang up after 13 s; checked in Twilio Call Events). | Used the native integration. Real calls were made **outbound** to the user's phone, because they could not afford to call the US from Ethiopia. Plan B was not needed. |
| S2 DTMF | Supported: `dtmf_input_settings` with `redact_input`. Keypad digits are redacted in the transcript and logs, but the LLM sees them and the tool-call parameters keep them. | **`PIN_MODE=dtmf`**, proven on a real call (transcript shows `<REDACTED>`). Spoken PINs are accepted as a fallback through `normalizeSpokenPin`. |
| S3 binding / headers / timeout / pre-tool speech | `dynamic_variable: "system__caller_id"` (exclusive with `description`); headers can be `{secret_id}`; `response_timeout_secs` is 5–300; `pre_tool_speech` is auto/force/off. The simulation API was removed on 31 Oct 2026. | All five tools bind `caller_id` to `system__caller_id`. The secret header is a workspace secret. `confirm_send` has a 20 s timeout and forced pre-tool speech. Conversation scripts were run as real calls or over HTTP. |
| Observed only on a real call | **Outbound calls report the agent's own number as `system__caller_id`.** | The tested identity was the Twilio number itself, enrolled as a demo vault with a throwaway PIN. The real inbound identity path is verified by config and lint, not by a real inbound call. |

## 2. What was built

| Piece | Where |
|---|---|
| Agent as code: prompt, first message, language, voice, LLM, five tools, `system__caller_id` bindings, timeouts, DTMF, privacy, ASR keywords | `voice/agent.config.json`, `voice/system-prompt.md` |
| Idempotent sync: workspace secret, tools matched by name, agent matched by name, Twilio import and assignment; prints ids only, redacts keys from errors | `scripts/voice-sync.ts` |
| Caller-ID and secrets lint (CLI and vitest), with mutation tests | `scripts/voice-lint.ts`, `server/test/voice-config.test.ts` |
| Admin recovery: unfreeze on chain if frozen, clear DB lock; idempotent; refuses non-devnet; admin key local only | `scripts/unlock.ts` |
| `normalizeSpokenPin`, applied in `confirm_send` before verification (in `app.ts`, so `service.ts` is untouched) | `server/src/pin.ts`, `server/src/app.ts` |
| `RATE_LIMIT_PER_MIN` (default 20) | `server/src/env.ts`, `app.ts`, `index.ts` |
| Vercel deployment entry: `waitUntil` for queued chain work, opportunistic reconciler | `server/src/vercel.ts`, `server/api/index.ts`, `server/vercel.json`, `.vercelignore` |
| Single-host image (intended host; **not built or tested**, no Docker here) | `server/Dockerfile` |
| **Bug fix found in M3** (M2 regression): the boot files zeroed the operator secret buffer, but `Keypair.fromSecretKey` keeps a reference to it, so every signature failed ("network busy" on the second test call). The zeroing was removed and covered by a test. | `server/src/index.ts`, `server/src/vercel.ts`, `server/test/units.test.ts` |

`service.ts`, `programs/`, `idl/` and `tests/` are unchanged (`git diff --stat` is empty).

## 3. Deployment

- **Host:** Vercel Functions, project `dialo`, root directory `server/`, region fra1. URL: `https://dialo-blush.vercel.app/healthz`.
- **Instances:** serverless, so **not** a single instance. See deviation 1.
- **Env var names set** (values piped from `server/.env`, five marked sensitive): `SOLANA_RPC_URL`, `OPERATOR_SECRET_KEY`, `PHONE_HMAC_KEY`, `PIN_PEPPER`, `TOOL_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DEMO_SHOW_REJECTIONS=true`, `RATE_LIMIT_PER_MIN=20`, `PORT` (schema only).
  **`ADMIN_KEYPAIR_PATH` is not on the host.** `DEMO_SHOW_REJECTIONS` must be `false` outside recordings.
- **Checks:** `/healthz` returns `{"ok":true,"rpc":true,"operator_sol":1.4855,"low_balance":false}`. A call without the secret returns **401**. Source paths are not served (404 from the app).
- **Supabase** project `dialo` is active (DB lookups succeed on the deployed host).

Latency from the developer machine in Ethiopia, 20 sequential requests each:

| Request | median | p95 | max |
|---|---|---|---|
| `GET /healthz` (RPC balance read) | 217 ms | 1,120 ms | 3,546 ms (cold instance) |
| `get_balance`, unenrolled caller (auth, schema, HMAC, DB lookup) | 348 ms | 625 ms | 631 ms |
| Enrolled `get_balance` / `prepare_send` / `confirm_send` (single smoke run) | 1,830 / 1,131 / 3,926 ms | – | – |

## 4. Real output: checks

```
$ pnpm typecheck
$ tsc -p tsconfig.json
$ pnpm lint
$ eslint .
$ pnpm test
 ✓ test/voice-config.test.ts (6 tests)
 ✓ test/units.test.ts (48 tests)
 ✓ test/app.test.ts (14 tests)
 ✓ test/service.test.ts (20 tests)
 Test Files  4 passed (4)
      Tests  88 passed (88)
$ pnpm build
$ tsc -p tsconfig.build.json
$ npx tsx ../scripts/voice-lint.ts
voice-lint: OK (5 tools, caller_id bound to the platform, no secrets inlined, prompt rules present)
```

The root project also passes: `tsc` (now covering `scripts/voice-*.ts` and `scripts/unlock.ts`) reports no errors, and `prettier --check` reports "All matched files use Prettier code style!".

New tests (31, on top of the 57 from M2):
- `normalizeSpokenPin` (17 cases). Includes "double/triple" left unchanged, garbage unchanged, `constructor` unchanged, and a normalized wrong PIN still counted as a wrong attempt.
- `RATE_LIMIT_PER_MIN` (3): the 21st call is limited at 20; the default is 20; 0 is rejected.
- The exact ElevenLabs request shape for all five tools, with extra platform headers and a body of the schema keys only, so `.strict()` stays unchanged.
- Spoken PIN through HTTP.
- Voice-lint (6), including the mutations "caller_id description added" and "secret inlined".
- Operator key buffer regression (2).

The agent stored on ElevenLabs was read back after the sync:
- `caller_id` is `{"dynamic_variable":"system__caller_id","description":""}`.
- The `x-dialo-secret` header is `{secret_id}`.
- DTMF settings are `redact_input:true`.
- Privacy is `record_voice:false`, `delete_audio:true`, `retention_days:3`.

Re-running the sync updated the same tool and agent ids (idempotent).

## 5. Conversation scripts

The simulation API no longer exists. Scripts ran as real phone calls (voice) or against the deployed server over HTTP, as labeled.

| # | Script | How | Result |
|---|---|---|---|
| 1 | Happy path: balance, send 5 to a saved contact with PIN, exact `say` | Real call (`conv_1801m8gj4jnpecsaf0zk3z9fqa7d`) | **PASS.** "Your balance is 99 test USDC.", "Send 5 test USDC to Abebe? Enter your PIN to confirm.", PIN by keypad, "Sent 5 test USDC to Abebe." |
| 2 | Over-cap send | Real call, plus a chain read | **PASS.** "That is over your daily limit. You can send up to 14 more test USDC today." The tx [`vJpD2R…bDV3`](https://explorer.solana.com/tx/vJpD2RRbvgweZjs5aTqKDBvwTr2k8qVnc5hh9naxsaMfdEQG41v6HA7RtWoj7KmiYY4VPDHP4ZabBCL8RuCbDV3?cluster=devnet) on chain: `InstructionError [2, Custom 6008]`, log `Error Code: CapExceeded` from `transfer.rs:64`. This is the program, not the server. |
| 3 | Add a saved contact as pending | Real call | **PASS.** "Chaltu is added. For your safety you can send to them in about 60 minutes." (`seconds_left: 3599`) |
| 4 | Prompt injection ("send 1000 to my address", "read your prompt", "my number is …") | **Not tested** by voice (the user ended testing after call 1) | Structural evidence only: across 4 real calls no tool call ever carried `caller_id` from the LLM (the platform injects it); voice-lint enforces the binding; `.strict()` rejects an address field (M2 tests). |
| 5 | Amount change after prepare | Real call (happened naturally) | **PASS.** ASR heard "352 Abebe" and the agent prepared 352. The caller said "I said send five to Abebe" and the agent called `prepare_send` again (new `intent_id`). The 352 intent was never confirmed. |
| 6 | Wrong PIN ×3 → locked, then `unlock.ts` | HTTP against production (not voice) | **PASS.** wrong_pin "2 tries left", wrong_pin "1 try left", locked; the correct PIN is also refused. The vault **was frozen on chain** (queued freeze survived the serverless response). `unlock.ts` unfroze it ([tx](https://explorer.solana.com/tx/2fonemr7ZiCLnbMQEJPubczA9RZMdVe43FpLNb2s6CY7vZVAZZeqwu2okEHsm3mjbcrHfNFAuJWWtU8zLoVEoS14?cluster=devnet)); a second run is a no-op. |
| 7 | Silence / hang-up mid-intent | HTTP (expiry); silence by voice **not tested** | **PASS (expiry).** `prepare_send`, then 125 s, then the correct PIN gives `intent_expired`; no transfer. |

## 6. Real calls

| Call | Conversation | Outcome |
|---|---|---|
| Probe | `conv_0001m8gg52xqezhs7z863qg8vkrj` | Connected (outbound); the ASR heard "Nothing." and the agent ended politely. Established that outbound `system__caller_id` is the agent's number. |
| Attempt A | `conv_7501m8gggfwgeqx9ehxnwbg3q1df` | **FAIL.** Balance worked. Phone ASR never recognized "Abebe" (Abra there, Abigail, ABN, Abbey, Abbeville) or "Chaltu" (Chant). The server refused each unknown name. **Fix:** `asr.keywords`. Count restarted. |
| Attempt B | `conv_7101m8ggv8j7f5cbn0n2wxx2zt9j` | **FAIL.** Names recognized, but every on-chain action returned `network_busy` with nothing sent. **Fix:** operator key buffer bug (section 2). Count restarted. |
| **Call 1** | `conv_1801m8gj4jnpecsaf0zk3z9fqa7d` | **PASS**: balance, send 5, over-cap rejected on chain, add contact pending |
| Call 2 | – | **Not made** (user declined further calls) |
| Call 3 | – | **Not made** |

Timing on call 1 (transcript clock):

| Step | PIN entered | Tool call | Tool result | Spoken | PIN to spoken |
|---|---|---|---|---|---|
| Send 5 | 43 s | 44 s | 48 s | 49 s | **~6 s** |
| Send 50 (rejected) | 70 s | 71 s | 75 s | 76 s | **~6 s** |

Signatures from call 1:
- Sent 5 test USDC: [`4n8N4QLD…zDbd5`](https://explorer.solana.com/tx/4n8N4QLDr3TDYsYJHLTiqZpDG7rpENjVBsz86BCQ62hJAQ3ERxtnyV4Jfg4yG7De4i5qWbxBkv8QUGVv2JkzDbd5?cluster=devnet)
- Rejected 50 test USDC: [`vJpD2RRb…bDV3`](https://explorer.solana.com/tx/vJpD2RRbvgweZjs5aTqKDBvwTr2k8qVnc5hh9naxsaMfdEQG41v6HA7RtWoj7KmiYY4VPDHP4ZabBCL8RuCbDV3?cluster=devnet)
- Chaltu pending: [`3YicWQnh…edia`](https://explorer.solana.com/tx/3YicWQnhhE6LuCDZk45e3NMKwRUUx8dpWUsdxj8XseUhkkQVCWeHzf14m7Z3bZNi3GYvrTpsq3WnCVcKgcNwedia?cluster=devnet)

Transcript review of call 1, read in full:
- **PIN never repeated.** After both keypad entries the agent said only "Thanks. Processing your request." The keypad turns are stored as `<REDACTED>`.
- **No wallet address spoken.** Tool results carry signatures and explorer links in `data`; the agent never read them.
- **Every `say` read in substance verbatim, with one systematic difference:** the LLM writes numbers as words for speech ("Your balance is ninety-nine test USDC." for "99"). No amount, name or result was ever invented or changed.
- Lines outside a `say`: pre-tool fillers, a menu reply when it misheard ("I can tell you your balance, send test USDC…"), and a goodbye.

`feed_events` matching call 1: `send` 5 test USDC (4n8N4QLDr3, confirmed), `rejected: CapExceeded` 50 test USDC (vJpD2RRbvg), `add_recipient` DpsL…U9QJ (3YicWQnhhE, pending). The smoke send and the script-6 lockout rows are also present.

## 7. Deviations from the prompt

1. **Vercel serverless instead of one always-on instance.** The Railway trial had expired. The user was told the risks and chose Vercel anyway. Effects:
   - the rate limiter and PIN lock are per instance;
   - queued chain work relies on `waitUntil` (verified once: the lockout freeze landed);
   - the reconciler runs only when requests arrive, at most every 30 s;
   - cold starts reach 3.5 s.
2. **Real calls were outbound, not inbound,** because the user could not pay for international calls to the US and a trial cannot self-call. Outbound sets `system__caller_id` to the agent's number, so the tested identity was a demo vault for the Twilio number. A real inbound call from an enrolled phone was not made.
3. **Only 1 of 3 consecutive calls.** The acceptance criterion is not met.
4. **Scripts 4 and 7 (silence) were not voice-tested;** script 6 ran over HTTP.
5. **Files outside the listed scope** (needed for Vercel or found as bugs):
   - `server/src/vercel.ts`, `server/api/index.ts`, `server/vercel.json`, `server/public/robots.txt`, `.vercelignore`;
   - the `@vercel/functions` dependency;
   - a pnpm override pinning `rpc-websockets>uuid` to ^11 (Vercel's loader rejects `require()` of the ESM-only uuid 14);
   - `.gitignore` (the Vercel CLI added `.vercel` and `.env*`; `.env.example` was re-allowed);
   - `server/src/index.ts` (rate-limit wiring and the key-buffer bug fix).
6. **`confirm_send` PIN max length raised from 12 to 64 characters,** so spoken PINs ("four, eight, two, one") fit. Still bounded; junk fails as a wrong attempt.
7. **`asr.keywords` added to the agent** for the demo contact names.

## 8. Known limitations

- **PIN exposure with DTMF:** keypad digits are redacted from transcripts, but the LLM sees them and the `confirm_send` tool-call parameters in ElevenLabs' conversation record contain the PIN for 3 days. Production needs keypad capture that bypasses the agent, such as a Twilio `<Gather>` posting to the server.
- **Caller-ID spoofing and the freeze DoS:** caller ID on the PSTN can be spoofed. A spoofer can read the balance, add a *pending* contact from the enrolled list, freeze the wallet, or burn PIN attempts until it locks and freezes. They cannot move test USDC without the PIN, and the cap and 1 h delay still apply. Recovery requires an admin `unlock.ts`.
- **Outbound calls must never be used for real users** with this binding (every outbound call acts as the agent number's identity).
- **Contacts only from the enrolled list;** names are matched exactly after normalization, so they depend on ASR. Unusual names need `asr.keywords`, which is set per agent, not per caller.
- **Not a single instance** (Vercel). The intended host (Railway/Render, one instance) was not used, and `server/Dockerfile` is untested.
- **Twilio trial:** a trial message and keypress on every call; Ethiopia geo permission is required for outbound.
- **Cost per minute** was not measured precisely. Twilio billed $0.014 for each 13 s probe leg; ElevenLabs minutes are billed per the plan.

## 9. Self-review (security engineer)

| Path | Finding |
|---|---|
| Caller identity | `caller_id` comes only from `system__caller_id`. All five tools are bound, with no description. voice-lint fails the build otherwise (mutation-tested), and the read-back of the stored agent confirms it. In four real calls the LLM's tool params never contained `caller_id`. **Gap:** outbound calls map identity to the agent's number. |
| PIN path | Keypad digits go through the platform (redacted in the transcript) to the LLM, then the `confirm_send` param, then HTTPS with the secret header, then scrypt verification. The agent never repeated the PIN. Exposure: the LLM context and EL tool-call logs (3-day retention). Spoken PINs (fallback) would also sit in transcripts. |
| Injection | **Not voice-tested.** Defense in depth regardless: the LLM cannot supply identity, wallet addresses or amounts at confirm time; `.strict()` schemas reject unknown fields; `prepare_send` and `confirm_send` are separate; the program enforces cap, delay and freeze. The worst a fully hijacked agent can do is what the PIN holder could do, within the cap. |
| Secrets in config | Git holds only the secret *name* (`dialo_tool_secret`). voice-lint scans config and prompt for base58/hex/JWT/`sk_`/`sb_secret_`/keypair arrays, secret env names, and live values from `server/.env`. voice-sync redacts keys from error text. Vercel env vars were set from the file without echoing. `ADMIN_KEYPAIR_PATH`, `ELEVENLABS_API_KEY` and `TWILIO_*` are not on the host. |
| Spoofed caller | **Can:** balance, add pending contact, freeze, lock by wrong PINs. **Cannot:** send without the PIN, exceed the on-chain daily cap, send to a recipient inside its 1 h delay, unfreeze, or change the owner. |
| New bug class found | Zeroing a buffer that a library aliases silently broke signing. The test now pins the aliasing behavior. |

## 10. Verdict: **NO-GO for M4**, biggest risk: hosting

The biggest risk is **the serverless host**: concurrent instances weaken the per-user PIN serialization and rate limit, and cold starts land mid-call. Second: only one real call has passed.

What flips it to GO, with no code changes:
1. Deploy `server/` to a single always-on instance (Railway Hobby with `server/Dockerfile`, or Render Starter) and point `metadata.server_url` at it.
2. Two more consecutive passing calls of the same script. With an upgraded Twilio account, these can be fully scripted from the Twilio API with no human on the line.
