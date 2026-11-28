# Submission answers (ready to paste)

Everything here is traceable to `docs/M1-REPORT.md` to `docs/M6-REPORT.md` or to code in this repo. Fields that depend
on the hackathon's rules are marked `[UNKNOWN: ask organizers or read the form]`. Fill them from the live form.

Links below use `https://github.com/lijnati/Dialo/blob/main/...`. **The repository is private as of 28 Nov 2026**;
make it public (if the rules allow or require it) before judges open these links.

## Basics

- **Project name:** Dialo
- **Tagline (under 60 characters):** A stablecoin wallet you can call from any phone. (48 characters)
- **Demo video:** [VIDEO_URL]
- **Live dashboard:** https://dialo-web-rho.vercel.app
- **Repository:** https://github.com/lijnati/Dialo
- **Solana program (devnet):** `GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk`
  (https://explorer.solana.com/address/GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk?cluster=devnet)
- **Team:** solo (lijnati)
- **Track(s):** [UNKNOWN: ask organizers or read the form]
- **Judging criteria:** [UNKNOWN: ask organizers or read the form]
- **Team size limit:** [UNKNOWN: ask organizers or read the form]
- **Open-source requirement:** [UNKNOWN: ask organizers or read the form]
- **Deadline:** [UNKNOWN: ask organizers or read the form] (CLAUDE.md assumes Sun 29 Nov 2026 16:00 EAT; not confirmed)
- **Video length limit:** [UNKNOWN: ask organizers or read the form] (the script targets 2:30, hard cap 2:45)
- **Pre-existing code rule:** [UNKNOWN: ask organizers or read the form] (all 41 commits are dated 27 to 28 Nov 2026)

## One-paragraph description

Dialo is a stablecoin wallet you can call. You talk to a voice agent on an ordinary phone call, confirm a payment with
a keypad PIN, and test USDC moves on Solana. The money sits in a vault held by a Solana program that enforces a daily
spending cap, a waiting period for new recipients, and a freeze, so even our own server cannot drain it. A live
dashboard shows each send, each program rejection and each waiting recipient a few seconds after it happens. Devnet
only, with a self-made test token.

## Long description

Self-custody wallets assume a smartphone, mobile data, an app and a seed phrase. Owning a phone is more common than
any of those. Dialo removes all four: the interface is a phone call, the credential is a short keypad PIN, and there is
no key for the user to lose.

A voice wallet where a server key moves the money is dangerous: one breach empties every account. Dialo's design
answer is to put the rules on chain. Each phone number gets a vault (a program address derived from an HMAC of the
number, so no phone number or PIN is on chain). The Anchor program only lets the server's operator key tighten limits.
It enforces a daily cap per 24 hour window, a delay before a newly added recipient can be paid, and a freeze that only
the owner or admin can lift.

The call flow: the agent reads the balance from the chain; "send 5 to Abebe" creates a payment intent and the agent
reads back the exact amount and name; the caller types the PIN; the server checks it (3 wrong PINs freeze the vault on
chain) and sends. "Send 50" is rejected by the program itself with `CapExceeded`, and the failed transaction is public.
Adding a contact starts a visible countdown before it can be paid.

What is real: the devnet program, signed transactions, a live phone call through ElevenLabs and Twilio (M3), the
deployed server and dashboard. What is not: the token is test USDC (a self-made devnet mint), Twilio is a trial, the
recipient delay is 120 s for the demo (24 h is the production default), and the new outbound "Dialo calls you" agent is
verified by configuration and tests, not yet by a live call [update after the recording's test call].

## How we built it

- **Anchor program** (`programs/dialo`): 11 instructions, 7 invariants, 46 tests in LiteSVM with time travel (cap window
  at 86,399 vs 86,400 s, recipient delay). A mutation check proved the cap tests fail when the cap check is removed.
  A transfer uses 15,202 compute units in our build (22,702 in a fresh-clone build), under the 100,000 a test
  asserts.
- **Two-step send with idempotency** (`server/src/service.ts`): `prepare_send` stores an intent; `confirm_send` takes
  only the intent id and the PIN. The intent's UUID is the transaction's on-chain `call_id`. One atomic database
  transition (`pending` to `submitting`) means a repeated confirm returns the same signature and never sends twice
  (golden-path checks this).
- **PIN by keypad (DTMF):** digits are redacted from ElevenLabs transcripts; the server verifies a scrypt hash with a
  pepper; an atomic SQL counter locks after 3 failures and the program freezes the vault.
- **Platform-bound identity:** the LLM never supplies who is calling. Each tool's `caller_id` is bound to a phone
  platform variable: `system__caller_id` for inbound, `system__called_number` for the outbound agent.
- **Lint-enforced voice config:** the agents are defined as code (`voice/agent.config.json`). `scripts/voice-lint.ts`
  fails the build if identity becomes LLM- or client-fillable, a tool takes an address, a secret is inlined, or an agent
  is public. Mutation tests prove each rule.
- **Reliability runs:** `scripts/reliability.ts` drives full cycles against the deployed server: 8/10, then 10/10 and
  10/10 after fixing the bug the first run found. Worst `confirm_send` 5.4 s.
- **Dashboard:** Next.js, reads the vault from the chain with the IDL layout, subscribes to Supabase Realtime, falls
  back to polling, and has a test that fails if the page could ever write.

## Challenges we ran into

- **A buffer-aliasing bug broke every send.** At boot the server zeroed the operator key buffer for hygiene, but
  `Keypair.fromSecretKey` shares that buffer, so every signature became invalid and every send returned "network busy".
  Found on the first deployed send; fixed, with a test that pins the aliasing behavior (M3).
- **Block-time lookups on a dedicated RPC.** After moving to Helius, `getBlockTime(latest slot)` sometimes failed with
  "Block not available for slot", which made 2 of 10 reliability cycles fail. Reading the Clock sysvar (the same clock
  the program uses) fixed it, test first (M5).
- **Phone speech recognition and names.** The phone line heard "Abebe" as Abigail, ABN or Abbeville until we added
  keyword boosting. Contact names must be easy to recognize (M3).
- **Serverless vs a single instance.** The design assumed one always-on server. On Vercel, queued chain work had to be
  kept alive with `waitUntil`, and the rate limiter is per instance (M3).
- **A Twilio trial cannot call itself.** Inbound calls from the trial account to its own number deadlocked, so we built
  the outbound "Dialo calls you" path. That exposed that outbound calls report the agent's own number as the caller,
  which led to a second agent bound to the dialed number (M3, M5).

## Accomplishments we are proud of

- An over-limit send from a real phone call was rejected by the Solana program, on chain, with `CapExceeded`.
- 46 program tests, 94 server tests and 38 dashboard tests pass, also from a fresh clone of the repo (M6).
- Reliability on the deployed server: 20 of 20 cycles passed after the fix; worst `confirm_send` 5.4 s.
- Dashboard updates arrive 0.3 to 1.3 s after the server records an event (M4 measurement).
- No secret in the repo or its 41-commit history (M5 and M6 scans).

## What we learned

- Put the money rules where the attacker is not. Every off-chain part became easier to reason about once it could only
  ask the program, not decide.
- Voice platforms change who "the caller" is depending on call direction. Identity must come from the platform and be
  tested, not assumed.
- Measure on the deployed stack. Two real bugs (key aliasing, block time) only appeared there.

## What is next

1. A multisig upgrade authority, or an immutable program.
2. Keypad PIN capture that goes straight to the server, never through the agent.
3. Independent alerts (SMS) when a recipient is added or the wallet is frozen.
4. Real USDC on mainnet, only after an audit.
5. Local-language voice, tested on real phone lines first.

## Built with

Solana, Anchor, Rust, TypeScript, ElevenLabs Agents, Twilio, Supabase (Postgres, Realtime), Helius, Vercel, Hono,
Next.js, Tailwind, Zod, LiteSVM, Vitest

## Sponsor evidence

| Sponsor | Feature used | Why it is central | Code | Proof |
|---|---|---|---|---|
| Solana | Anchor program: vault PDAs, SPL token CPI, cap, delay, freeze | It is the only thing that can move money, and it enforces the limits against our own server | [`transfer.rs#L64`](https://github.com/lijnati/Dialo/blob/main/programs/dialo/src/instructions/transfer.rs#L64) (cap), [`#L55`](https://github.com/lijnati/Dialo/blob/main/programs/dialo/src/instructions/transfer.rs#L55) (delay), [`unfreeze.rs#L20`](https://github.com/lijnati/Dialo/blob/main/programs/dialo/src/instructions/unfreeze.rs#L20) (operator cannot unfreeze) | [`CapExceeded` from a live call](https://explorer.solana.com/tx/vJpD2RRbvgweZjs5aTqKDBvwTr2k8qVnc5hh9naxsaMfdEQG41v6HA7RtWoj7KmiYY4VPDHP4ZabBCL8RuCbDV3?cluster=devnet) |
| ElevenLabs | Agents with webhook tools, DTMF input with redaction, platform-bound dynamic variables, ASR keywords, auth-only agents | The whole interface is the agent | [`agent.config.json#L22`](https://github.com/lijnati/Dialo/blob/main/voice/agent.config.json#L22) and [`#L30`](https://github.com/lijnati/Dialo/blob/main/voice/agent.config.json#L30) (identity), [`#L54`](https://github.com/lijnati/Dialo/blob/main/voice/agent.config.json#L54) (DTMF), [`#L65`](https://github.com/lijnati/Dialo/blob/main/voice/agent.config.json#L65) (auth) | M3 live call `conv_1801m8gj4jnpecsaf0zk3z9fqa7d` (send, rejection, add) |
| Twilio | Phone number imported into ElevenLabs; outbound calls | Carries the call to any phone | [`call-me.ts#L60`](https://github.com/lijnati/Dialo/blob/main/scripts/call-me.ts#L60), [`voice-sync.ts#L172`](https://github.com/lijnati/Dialo/blob/main/scripts/voice-sync.ts#L172) | M3 live call above (trial account) |
| Supabase | Postgres with RLS, atomic SQL PIN counter, Realtime feed | Holds PIN hashes and intents safely; drives the live dashboard | [`migration#L62`](https://github.com/lijnati/Dialo/blob/main/supabase/migrations/20261127120000_dialo_m2.sql#L62) (PIN counter), [`#L85`](https://github.com/lijnati/Dialo/blob/main/supabase/migrations/20261127120000_dialo_m2.sql#L85) (RLS), [`hooks.ts#L188`](https://github.com/lijnati/Dialo/blob/main/web/components/hooks.ts#L188) (Realtime) | `docs/m4/supabase-blocked.png` (fallback when blocked) |
| Helius | Dedicated devnet RPC for server and dashboard (origin-restricted web key) | Removed the public RPC's 429s (7 and 9 per golden-path run before, 0 after) | [`.env.example#L4`](https://github.com/lijnati/Dialo/blob/main/.env.example#L4) | `docs/M5-REPORT.md` section 1 |
| Vercel | Server as Vercel Functions with `waitUntil`; dashboard as a Next.js project | Public HTTPS for the agent's tools; public dashboard | [`vercel.ts#L60`](https://github.com/lijnati/Dialo/blob/main/server/src/vercel.ts#L60) | https://dialo-blush.vercel.app/healthz, https://dialo-web-rho.vercel.app |
