<p align="center">
  <img alt="Dialo: a stablecoin wallet you can call. Its limits live on Solana." src="brand/dialo-banner-3x1.png" width="100%">
</p>

<h3 align="center">A stablecoin wallet you can call.</h3>

<p align="center"><b>Demo video:</b> <a href="https://youtu.be/fvQaSvxsBVE">youtu.be/fvQaSvxsBVE</a></p>

<p align="center">
  Send test USDC on Solana with an ordinary phone call and a keypad PIN.<br>
  Its limits live on Solana: a program, not our server, enforces them.
</p>

<p align="center">
  <a href="https://dialo-web-rho.vercel.app"><img alt="Live demo" src="https://img.shields.io/badge/live%20demo-dialo--web--rho.vercel.app-6BF2C4?style=flat-square&labelColor=070A14"></a>
  <a href="https://explorer.solana.com/address/GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk?cluster=devnet"><img alt="Solana devnet program" src="https://img.shields.io/badge/solana-devnet%20program-6BF2C4?style=flat-square&labelColor=070A14"></a>
  <img alt="Token: test USDC, not real" src="https://img.shields.io/badge/token-test%20USDC%20(not%20real)-9AA3B8?style=flat-square&labelColor=070A14">
  <img alt="Tests: 46 program, 94 server, 45 web" src="https://img.shields.io/badge/tests-46%20program%20%C2%B7%2094%20server%20%C2%B7%2045%20web-6BF2C4?style=flat-square&labelColor=070A14">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-9AA3B8?style=flat-square&labelColor=070A14"></a>
  <a href="docs/SECURITY.md"><img alt="Not audited, devnet only" src="https://img.shields.io/badge/status-not%20audited%20%C2%B7%20devnet%20only-FF6B6B?style=flat-square&labelColor=070A14"></a>
</p>

<p align="center">
  <a href="https://dialo-web-rho.vercel.app"><b>Live site</b></a> ·
  <a href="#how-it-works"><b>How it works</b></a> ·
  <a href="docs/SECURITY.md"><b>Threat model</b></a> ·
  <a href="#verify-without-running-anything"><b>Verify on chain</b></a>
</p>

<p align="center">
  <img alt="Dialo landing page: a stablecoin wallet you can call, over a pixel-art highland scene" src="docs/img/landing-hero.png" width="900">
</p>

> [!IMPORTANT]
> Devnet only. The token is **test USDC**, a self-made devnet mint, not real USDC. Not audited. Do not use with real
> funds.

## Contents

- [Why Dialo](#why-dialo)
- [How a call works](#how-a-call-works)
- [How it works](#how-it-works)
- [Why Solana](#why-solana)
- [Safety model](#safety-model)
- [What is real and what is not](#what-is-real-and-what-is-not)
- [Verify without running anything](#verify-without-running-anything)
- [Quick start](#quick-start)
- [Repository layout](#repository-layout)
- [Tests and quality](#tests-and-quality)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)
- [Documentation](#documentation)
- [Built during the hackathon](#built-during-the-hackathon)
- [License](#license)

## Why Dialo

Self-custody wallets assume a smartphone, mobile data, an app and a seed phrase. Owning a phone is far more common than
owning a smartphone or a bank account. The World Bank's Global Findex 2025 reports that "84% of adults in LMICs own a
mobile phone and 3 billion have smartphones", and that "79% of adults globally now have an account"
([Sources](#sources)).

**Who it is for** (a hypothesis, not yet validated; we have not interviewed users): people with a basic keypad phone,
and family members abroad who send them money.

**The design problem:** a naive voice wallet is dangerous. If a server key moves the money, one breach empties every
account. In Dialo the money sits in a Solana program that enforces a daily cap, a waiting period for new recipients and
a freeze, against its own server.

| | Typical self-custody wallet | Dialo |
|---|---|---|
| Device | Smartphone | Any phone, including a keypad phone |
| Connectivity | Mobile data | A voice call |
| Credential | Seed phrase | A short keypad PIN (no key for the user to lose) |
| Who enforces spending limits | Usually nobody | The Solana program, on every transfer |

## How a call works

1. **Dialo calls you, or you call Dialo.** You ask for your balance.
2. **"Send 5 to Abebe."** The agent reads back the exact amount and contact and asks for your PIN. You type it on the
   keypad. The program sends 5 test USDC and the agent says "Sent."
3. **"Send 50."** The program rejects it: over the daily limit. The failed transaction is public on the explorer.
4. **"Add Sara."** A new contact waits (120 seconds in the demo, 24 hours by default) before it can be paid.

The [live dashboard](https://dialo-web-rho.vercel.app/#live) shows each step a few seconds after it happens. The
redesign adds a full-screen view at `/live`, for recording and for a second screen.

| Send, program rejection and pending recipient (M4 build) | New recipient waiting, then payable (no reload) |
|---|---|
| <img src="docs/m4/desktop-1440.jpg" alt="Dashboard with a send, a CapExceeded rejection and a pending recipient"> | <img src="docs/m5/countdown-pending.jpg" alt="Countdown for a pending recipient"><br><img src="docs/m5/countdown-flipped-active.jpg" alt="Recipient flipped to Active"> |

## How it works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/architecture-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/img/architecture.png">
    <img alt="Architecture: phone, Twilio, ElevenLabs agent, Dialo server and Supabase are off chain and can request but cannot loosen limits; the Dialo Anchor program on Solana devnet holds the vault and enforces cap, recipient delay and freeze; the dashboard reads the chain and the public feed; the admin key is used only by local scripts and is also the upgrade authority." src="docs/img/architecture.png" width="900">
  </picture>
</p>

<sub>Diagram source: <a href="docs/architecture.mmd"><code>docs/architecture.mmd</code></a> (Mermaid).</sub>

| Component | Role | Built with |
|---|---|---|
| Phone line | Carries the call to any handset | **Twilio** (trial number) |
| Voice agent | Speech recognition, LLM, speech, keypad (DTMF) input with transcript redaction. Five tools: `get_balance`, `prepare_send`, `confirm_send`, `add_recipient`, `freeze_wallet` | **ElevenLabs** Agents |
| Server | Checks the PIN (scrypt + pepper, 3 strikes then an on-chain freeze), stores a two-step send intent whose id is the transaction's `call_id`, signs with the operator key | Hono, Zod, TypeScript on **Vercel** |
| Database | HMAC of the phone number (never the number), PIN hash, saved contacts, intents, public feed | **Supabase** Postgres, RLS, Realtime |
| Program | Holds the money in a program-owned vault and enforces cap, delay and freeze | **Solana**, Anchor 1.2.2 |
| RPC | Dedicated devnet endpoints for server and dashboard | **Helius** |
| Dashboard | Reads the vault from the chain and the feed from Supabase. Cannot write. Landing page in the Pixel Meadow style ([BRAND.md](docs/BRAND.md)), full-screen view at `/live` | Next.js on **Vercel** |

**Identity never comes from the LLM.** Each tool's `caller_id` is filled by the phone platform: `system__caller_id` for
inbound calls, `system__called_number` (the number Dialo dialed) for outbound calls. A lint step,
[`scripts/voice-lint.ts`](scripts/voice-lint.ts), fails the build if that ever changes.

## Why Solana

- **The program, not the server, enforces the money rules.** Cap:
  [`transfer.rs#L64`](programs/dialo/src/instructions/transfer.rs#L64). Recipient delay:
  [`transfer.rs#L55`](programs/dialo/src/instructions/transfer.rs#L55). Operator cannot unfreeze:
  [`unfreeze.rs#L20`](programs/dialo/src/instructions/unfreeze.rs#L20). Proof: an over-limit send from a real phone
  call landed as a failed transaction with `CapExceeded` (custom error 6008):
  [`vJpD2RRb…RuCbDV3`](https://explorer.solana.com/tx/vJpD2RRbvgweZjs5aTqKDBvwTr2k8qVnc5hh9naxsaMfdEQG41v6HA7RtWoj7KmiYY4VPDHP4ZabBCL8RuCbDV3?cluster=devnet).
- **Fast, cheap confirmation fits a live call.** On the deployed server, `confirm_send` (PIN check, send, wait for
  confirmation) took a median of 2.6 to 3.1 s per run and at most 5.4 s across 60 calls in the M5 reliability runs. A
  transfer uses about 15,000 to 23,000 compute units depending on the build (15,202 in M1, 22,702 in a fresh-clone
  build), far under the 100,000 a test asserts.
- **Program-owned accounts.** Each phone number gets a vault (a PDA from an HMAC of the number) whose SPL token account
  has no private key. 6-decimal, USDC-style token; here a self-made devnet mint.

## Safety model

The program enforces 7 invariants, each covered by named tests. The attacker-by-attacker threat model is in
[docs/SECURITY.md](docs/SECURITY.md).

| # | Invariant |
|---|---|
| 1 | The server's operator key can only tighten limits: it cannot raise the cap, shorten the recipient delay, unfreeze, or change the owner. |
| 2 | Money goes only to a saved recipient whose wait is over, and only to that recipient's token account for the configured mint. |
| 3 | Spending in a 24 hour window never exceeds the daily cap. All math is checked. |
| 4 | A frozen vault cannot send or add recipients. |
| 5 | No PIN, PIN hash or raw phone number is stored on chain. |
| 6 | The vault's token account is owned by a program address. No private key exists for it. |
| 7 | The admin can rotate the operator and tune config, but cannot move funds. |

Known gap: the window is fixed, not rolling, so the worst case is 2x the daily cap within 24 hours.

## What is real and what is not

| Real | Not real, or limited |
|---|---|
| A Solana program deployed on **devnet**, with 46 passing tests | **The token is test USDC**, a self-made devnet mint, not real USDC. No mainnet. |
| Real signed transactions, including failed ones you can open on the explorer | The Twilio number is a **trial account** (a trial message plays first; it can only call verified numbers) |
| A real phone call through ElevenLabs and Twilio: in M3 a live call checked the balance, sent 5 test USDC, was rejected by the program at 50, and added a contact | **Identity in M3's live call was the Twilio number's own vault**, because outbound calls report the agent's number as the caller. M5 added an outbound agent whose identity is the number dialed. **That outbound agent has not yet been tested on a live call.** Inbound identity is verified by configuration, read-back and tests only. |
| A deployed server and a dashboard that reads the chain directly | The dashboard shows **one hardcoded demo vault** |
| The program's cap, delay and freeze rules | The recipient delay is **120 seconds for the demo**; the production default is 24 hours |
| Over-limit sends land on chain as failed transactions | `DEMO_SHOW_REJECTIONS=true` is a **demo setting**: each rejected send costs the operator a fee. Outside a demo it is off and preflight stops the send for free. |

## Verify without running anything

| What | Link |
|---|---|
| Program | [`GzuuxeX…ZYHLk`](https://explorer.solana.com/address/GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk?cluster=devnet) |
| Config PDA (cap 20, max 100) | [`DEKnydg…8ACH`](https://explorer.solana.com/address/DEKnydgjeP4RLfrVE1sZS5dKEuVwKeNzvXzGjgCX8ACH?cluster=devnet) |
| Test USDC mint (6 decimals) | [`GmmnYj5…frm17`](https://explorer.solana.com/address/GmmnYj5rDFbtXd13wTP5kfPXup4x8kqbwPdaf26frm17?cluster=devnet) |
| Vault used in the M3 live call | [`2hzHwgL…U5rC`](https://explorer.solana.com/address/2hzHwgLYWcEMLajeGBfqePfrF9nTqRes2B3m5yeGU5rC?cluster=devnet) |
| Vault shown on the dashboard now | [`8ncTCzh…eDwe`](https://explorer.solana.com/address/8ncTCzhHfw686aysJ9UWVoHUyxB3cXzmux7Q3diJeDwe?cluster=devnet) |
| Live call: sent 5 test USDC (M3) | [`4n8N4QLD…zDbd5`](https://explorer.solana.com/tx/4n8N4QLDr3TDYsYJHLTiqZpDG7rpENjVBsz86BCQ62hJAQ3ERxtnyV4Jfg4yG7De4i5qWbxBkv8QUGVv2JkzDbd5?cluster=devnet) |
| Live call: 50 rejected, `CapExceeded` (M3) | [`vJpD2RRb…RuCbDV3`](https://explorer.solana.com/tx/vJpD2RRbvgweZjs5aTqKDBvwTr2k8qVnc5hh9naxsaMfdEQG41v6HA7RtWoj7KmiYY4VPDHP4ZabBCL8RuCbDV3?cluster=devnet) |
| Send to a recipient still waiting, `RecipientNotActive` (M4) | [`5XhRNjMw…PFRe`](https://explorer.solana.com/tx/5XhRNjMwoF69dTcnhF8jd8Zc6i86CH1nALKHk7yU39Bz3sJoNXviBvADe2TpXoYwLiUMpdStFKDJQWD2tPXzFRPe?cluster=devnet) |
| Freeze after 3 wrong PINs (M4) | [`2kWZHXbw…JEw9`](https://explorer.solana.com/tx/2kWZHXbwBfoaSUBXCD8fTaapPUvzZddsYMjomddj9VwNVhWKCZDxB9cTD8dZd7JRWgZ3Ng3VyBDehWWvnNtBJEw9?cluster=devnet) |
| First transfer after deploy (M1) | [`3VRSi3sY…WiQ5wu`](https://explorer.solana.com/tx/3VRSi3sYewntn6PKEbF82e6Y2wVuXVjVxSVv5He3GaVTE3aN2UpUhpMvivvkXZijEMzHN71HrWnHe5dug6WiQ5wu?cluster=devnet) |
| First `CapExceeded` rejection (M1) | [`26BQMACG…1kVm8`](https://explorer.solana.com/tx/26BQMACGFhodcJsAhUNNcPbJrgKFNZzU8ViRUyxJJTeSXhFchuj1Uxq9eU76bpHgDt8Umbkk27DtTiCyCLN1kVm8?cluster=devnet) |
| Recipient delay set to 120 s for the demo (M5) | [`3GYL827L…zCYNc`](https://explorer.solana.com/tx/3GYL827LYiagGzjdBYNLrJvRmkHjwvgSgaj7YB8tgzzR3onoKQCrkHGZvat3mhdLChq5y4b8E9F43MprBjqzCYNc?cluster=devnet) |

## Quick start

**Prerequisites:** Node 22 or newer and pnpm 11. For the program: Rust, Solana CLI, Anchor CLI 1.2.2 and yarn 1.x (on
Windows, build the program inside WSL). No validator is needed: the program tests run in-process with LiteSVM.

```bash
git clone https://github.com/lijnati/Dialo.git && cd Dialo
```

<details open>
<summary><b>Program</b> (repo root)</summary>

```bash
yarn install
anchor build
anchor test --skip-build     # 46 passing
```

A fresh clone gets its own random program keypair (`target/` is not committed). Do not run `anchor keys sync`; the
tests use the declared devnet id.
</details>

<details open>
<summary><b>Server</b></summary>

```bash
cd server
pnpm install
pnpm typecheck && pnpm lint
pnpm test                    # 94 passing, no network or secrets needed
pnpm build
```
</details>

<details open>
<summary><b>Web</b> (landing page and live dashboard)</summary>

```bash
cd web
pnpm install
pnpm typecheck && pnpm lint
pnpm test                    # 45 passing
pnpm build                   # also scans the bundle for server secrets
```

To run it against the live devnet demo, copy the public `NEXT_PUBLIC_*` values from [`.env.example`](.env.example)
into `web/.env.local`. Program id, mint, Supabase URL and anon key are public. Set `NEXT_PUBLIC_DEMO_VAULT` to a
vault address from the table above and `NEXT_PUBLIC_SOLANA_RPC_URL` to `https://api.devnet.solana.com`, then run
`pnpm dev`.
</details>

<details>
<summary><b>End to end against devnet</b> (needs keys)</summary>

`cd server && pnpm golden-path` enrolls a fictional number, sends, gets rejected by the cap, adds a recipient and
triggers the PIN lockout, all through the real server code. It needs the server secrets and the config admin key in
`server/.env` (see `.env.example`), so it runs only with the team's keys or your own deployment. A full redeploy of
your own program, mint and Supabase project has not been tested by a third party.
</details>

## Repository layout

```
programs/dialo/   Anchor program: vault, cap, recipient delay, freeze (7 invariants)
tests/            Program tests (LiteSVM, time travel)
idl/              Committed IDL, TypeScript types, devnet addresses
server/           Voice tool endpoints, PIN logic, transaction builder (Hono on Vercel)
voice/            ElevenLabs agent definitions (inbound + outbound) and system prompt
web/              Landing page with the live dashboard, and a full-screen /live view (Next.js on Vercel)
supabase/         Database schema, RLS and Realtime
scripts/          Enrollment, golden path, voice sync and lint, reliability, admin tools, submission audit
brand/            Logo files and banners (see docs/BRAND.md)
docs/             Threat model, voice notes, demo script, milestone reports
```

## Tests and quality

| Suite | Command | Result (latest run) |
|---|---|---|
| Program (LiteSVM, time travel) | `anchor test` | 46 passing, including a mutation check: 3 tests fail if the cap check is removed (M1) |
| Server (unit, service, HTTP, voice config lint) | `cd server && pnpm test` | 94 passing |
| Web (pure functions, no-write rule, IDL decoder vs Anchor, link safety, meter rounding) | `cd web && pnpm test` | 45 passing, plus 3 bundle-secret checks in `pnpm build` |
| Deployed server, 10 full cycles x 3 runs | `npx tsx ../scripts/reliability.ts` | 8/10, 10/10, 10/10 (the 2 failures were a bug, found and fixed; [M5](docs/M5-REPORT.md)) |
| Fresh clone (server, web, program) | see [M6](docs/M6-REPORT.md) | all pass |
| Landing page, Lighthouse | see [M4b](docs/M4b-REPORT.md), [M4c](docs/M4c-REPORT.md) | M4b (median of 5): mobile Performance 80, desktop 93, the rest 100. The M4c redesign is **not yet re-measured** on its final hero; Accessibility, Best Practices and SEO were 98 to 100 on its earlier builds |

## Known limitations

- **Upgrade authority is a single key**, also the config admin. Whoever holds it can replace the program and remove
  every rule. This is the main trust assumption.
- **PIN digits reach the voice platform.** They are redacted from transcripts but present in the agent's tool-call
  records, kept 3 days. Production needs keypad capture that bypasses the agent.
- **Caller-ID spoofing and the freeze nuisance.** A spoofed or borrowed phone can hear the balance, add a saved contact
  as pending, freeze, or burn PIN attempts (3 wrong PINs freeze the vault). It cannot send without the PIN.
- **A compromised operator key** can add any wallet as a recipient; after the delay it can be paid within the cap.
- **Fixed window:** up to 2x the daily cap within 24 hours across a window boundary.
- **Serverless host (Vercel):** several instances can run at once, so the rate limiter is per instance (the PIN counter
  in the database stays atomic). Cold starts add about 1 to 2 s to the first call.
- **Contacts come only from the enrolled list.** There is no way to pay a new number by voice.
- **Speech recognition depends on names.** "Abebe" was misheard until we added it as a keyword.
- **One demo vault** on the dashboard. Enrollment is an admin script, not a signup.

## Roadmap

1. A multisig upgrade authority, or an immutable program.
2. Keypad PIN capture that goes straight to the server and never through the agent.
3. Independent alerts (SMS) when a recipient is added or the wallet is frozen.
4. Real USDC on mainnet, only after an audit.
5. Local-language voice (for example Amharic), tested on real phone lines first.

## Documentation

| Document | What it covers |
|---|---|
| [SECURITY.md](docs/SECURITY.md) | Threat model: 8 attackers, what each can and cannot do, with tests and transactions |
| [VOICE.md](docs/VOICE.md) | Voice agents, identity binding, PIN handling, hosting |
| [DEMO_CALL_SCRIPT.md](docs/DEMO_CALL_SCRIPT.md) | Exact words for the demo, adversarial and edge-case calls |
| [DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) | The demo video script and recording plan |
| [SUBMISSION.md](docs/SUBMISSION.md) | Hackathon submission answers and sponsor evidence |
| [BRAND.md](docs/BRAND.md) | Logo files, banners, colors, type, pixel-art rules |
| Milestone reports | [M1](docs/M1-REPORT.md) program · [M2](docs/M2-REPORT.md) server · [M3](docs/M3-REPORT.md) voice · [M4](docs/M4-REPORT.md) dashboard · [M4b](docs/M4b-REPORT.md) landing page · [M4c](docs/M4c-REPORT.md) redesign · [M5](docs/M5-REPORT.md) reliability and identity · [M6](docs/M6-REPORT.md) submission |

## Built during the hackathon

Built for the Dev3pack Global Hackathon. Everything in this repository was written during the event: the first commit
is 27 Nov 2026 16:21 EAT, and every commit is dated 27 to 29 Nov 2026 (`git log`). Starting points that were not ours:
the Anchor 1.2.2 workspace template, the `create-next-app` scaffold for `web/`, and the Pixel Meadow design language and
scene generator from the `pixel-meadow-ui` skill (ported to TypeScript, with our own telephone sprite and icons).

Built solo by lijnati.

## License

[MIT](LICENSE).

## Sources

- World Bank, *The Global Findex Database 2025*: "84% of adults in LMICs own a mobile phone and 3 billion have
  smartphones"; "79% of adults globally now have an account". https://www.worldbank.org/en/publication/globalfindex
  (read 28 Nov 2026)
