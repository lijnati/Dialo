# Dialo roadmap

Clock (assumed): now Fri 27 Nov ~10:57 EAT. Submit-by Sun 29 Nov 16:00 EAT. About 36 focus hours. Feature freeze after about 25 focus hours (roughly Sat night). Confirm the real deadline with organizers.

| Milestone | Focus hours | Cumulative |
|---|---|---|
| M0 Spikes | 3 | 3 |
| M1 Anchor program + tests | 8 | 11 |
| M2 Server + devnet integration | 6 | 17 |
| M3 Voice agent end to end | 5 | 22 |
| M4 Dashboard | 3 | 25 (FEATURE FREEZE) |
| M5 Hardening + 10-run reliability | 4 | 29 |
| M6 Demo, README, submission | 7 | 36 |

## M0 Spikes (run in parallel with the M1 start)

Each spike has a pass condition and a fallback. Decide fast, do not polish.

- S1 Phone line: Twilio number answers and an ElevenLabs agent speaks the greeting. Pass: you call from a real phone and hear it. Fallback: ElevenLabs web call widget for the demo, stated honestly.
- S2 PIN capture: check whether the agent platform can receive keypad tones inbound. Pass: server receives digits without the LLM seeing them. Fallback: a spoken PIN that the agent never repeats, with the lockout and caps as the safety net. Document the choice.
- S3 Toolchain: Solana CLI, Anchor, devnet airdrop, a self-made test mint. Pass: `anchor test` runs the default test.
- S4 Tool latency: ElevenLabs server tool to a public endpoint and back. Pass: median under 1.5 seconds.

## M1 Anchor program + tests

Deliverable: the dialo program, full test suite, deployed to devnet, IDL committed.
Prompt: docs/prompts/M1-anchor-program.md
Acceptance: all tests green, invariants 1-7 each covered, transfer under 100k compute units, devnet program ID recorded in docs/M1-REPORT.md.

## M2 Server + devnet integration

Deliverable: Hono server with endpoints get_balance, send, add_recipient, freeze, report_pin; HMAC phone hashing; PIN verification with pepper; idempotent send keyed by call_id plus action; Supabase tables for users, calls, transactions; operator keypair as fee payer.
Acceptance: a script can run the whole golden path against devnet without any voice; double-submitting the same call_id sends once; an LLM-style bad input (negative, huge, unknown recipient) is rejected before the chain.

## M3 Voice agent end to end

Deliverable: ElevenLabs agent with the four tools, strict system prompt (never invents amounts or recipients, always confirms, one filler line while the transaction confirms), phone line connected, tool calls authenticated by a shared secret header.
Acceptance: three consecutive real calls complete the golden path, including the rejected over-cap transfer.

## M4 Dashboard

Deliverable: live transaction feed (Supabase realtime), vault card (balance, cap, spent in window, frozen, pending recipients with countdown), explorer links, rejected transaction shown clearly.
Acceptance: a judge can watch the dashboard while the call plays and see every state change within 2 seconds.

## FEATURE FREEZE

After M4 no new features. Only fixes, reliability, and submission work.

## M5 Hardening

Load the failure cases: agent retries, slow RPC, devnet airdrop limits, operator low on SOL (add a balance alert), PIN lockout path, operator key rotation by admin. Run the golden path 10 times in a row. Add structured logs for every call and transaction.

## M6 Demo and submission

Record the demo before hour 33 of focus time. Write the README (architecture, invariants, honest limitations, how to run). Run the submission audit script. Submit at least 2 hours before the deadline.

## Cut order if behind

1. Dashboard polish and link_owner UI
2. remove_recipient
3. Amharic
4. The rejected-transaction visual (keep the explorer link)

Never cut: caps, recipient delay, tests, the live rejected transaction.
