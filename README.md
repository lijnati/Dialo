# Dialo: a stablecoin wallet you can call

**Send dollars by phone call. No app, no data, no seed phrase.**

Self-custody wallets need a smartphone, mobile data, an app and a seed phrase. Dialo is a wallet you can call: you
talk to a voice agent, confirm with a keypad PIN, and a Solana program moves the money under limits that even our own
server cannot break.

- Demo video: [VIDEO_URL]
- Live dashboard: https://dialo-web-rho.vercel.app (Solana devnet, reads the chain directly)
- Solana program: [`GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk`](https://explorer.solana.com/address/GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk?cluster=devnet) (devnet)
- Built with: **Solana** (Anchor program), **ElevenLabs** (voice agent), **Twilio** (phone number), **Supabase**
  (Postgres + Realtime), **Helius** (devnet RPC), **Vercel** (server and dashboard hosting)

> Devnet only. The token is **test USDC**, a self-made devnet mint, not real USDC. Not audited.

## The problem and who it is for

Owning a phone is far more common than owning a smartphone or a bank account. The World Bank's Global Findex 2025
reports that "84% of adults in LMICs own a mobile phone and 3 billion have smartphones", and that "79% of adults
globally now have an account" ([Sources](#sources)). A crypto wallet today assumes the smartphone, the data plan and
the app.

Who we built for (a hypothesis, not validated with users yet): people with a basic keypad phone, and family members
abroad who send them money. We have not interviewed users.

A naive voice wallet is dangerous: if a server key moves the money, one breach empties every account. Dialo's answer
is that the money sits in a Solana program that enforces a daily cap, a waiting period for new recipients, and a
freeze, against its own server.

## What it does

Dialo calls you (or you call Dialo). You ask for your balance. You say "send 5 to Abebe". The agent repeats the amount
and the contact and asks for your PIN; you type it on the keypad. The program sends 5 test USDC and the agent says
"Sent." You say "send 50": the program rejects it because it is over the daily limit, and the failed transaction is on
the explorer. You add a new contact: it waits (120 seconds in the demo) before it can be paid. The dashboard shows every
step within a few seconds.

| Dashboard: send, program rejection, pending recipient (M4 build) | Empty state |
|---|---|
| ![Dashboard with a send, a CapExceeded rejection and a pending recipient](docs/m4/desktop-1440.jpg) | ![Vault not found and waiting for the first call](docs/m4/empty-vault-not-found.jpg) |

| New recipient waiting (countdown) | Two minutes later, payable (no reload) |
|---|---|
| ![Countdown for a pending recipient](docs/m5/countdown-pending.jpg) | ![Recipient flipped to Active](docs/m5/countdown-flipped-active.jpg) |

## How it works

![Architecture](docs/img/architecture.png)

```mermaid
flowchart LR
  subgraph untrusted["Off chain: can only ask, cannot loosen limits"]
    phone["Phone<br/>any handset, keypad PIN"]
    twilio["Twilio number<br/>(trial account)"]
    agent["ElevenLabs agent<br/>ASR, LLM, TTS, DTMF<br/>inbound + outbound"]
    server["Dialo server<br/>Hono on Vercel<br/>tools, PIN check, intents"]
    db[("Supabase Postgres<br/>phone HMAC, PIN hash,<br/>contacts, intents, feed")]
    web["Dashboard<br/>Next.js on Vercel<br/>read only"]
  end
  subgraph trusted["On chain: enforces the money rules"]
    program["Dialo Anchor program<br/>Solana devnet<br/>cap, recipient delay, freeze"]
    vault["Vault PDA +<br/>token account<br/>(test USDC)"]
  end
  admin["Admin key<br/>local scripts only<br/>(also upgrade authority)"]
  phone -->|voice call| twilio --> agent
  agent -->|"HTTPS tools + secret header<br/>caller_id set by the platform"| server
  server --> db
  server -->|"operator-signed tx<br/>(Helius devnet RPC)"| program
  program --> vault
  web -->|read| program
  web -->|"anon read of feed_events"| db
  admin -.->|"enroll, set-delay, unlock, call-me"| program
```

- **Phone and Twilio** carry the call. **ElevenLabs** runs the agent: speech recognition, the LLM, speech, and keypad
  (DTMF) input with redaction in transcripts.
- The agent has five tools (`get_balance`, `prepare_send`, `confirm_send`, `add_recipient`, `freeze_wallet`). It never
  supplies who the caller is: `caller_id` is filled by the phone platform (`system__caller_id` inbound,
  `system__called_number` outbound) and a lint step fails the build if that ever changes
  ([`scripts/voice-lint.ts`](scripts/voice-lint.ts)).
- **The server** ([`server/src/service.ts`](server/src/service.ts)) checks the PIN (scrypt + pepper, 3 strikes then an
  on-chain freeze), stores a two-step send intent whose id doubles as the transaction's `call_id`, and signs with the
  operator key. The operator key can only tighten limits.
- **Supabase** stores an HMAC of the phone number (never the number), the PIN hash, saved contacts, intents, and a public
  feed the dashboard subscribes to with Realtime.
- **The Solana program** holds the money in a vault owned by a program address and enforces the rules.
- **The dashboard** reads the vault and its transactions from the chain, and the feed from Supabase. It cannot write.

## Why Solana

- **The program, not the server, enforces the money rules.** The daily cap, the recipient delay and the freeze are
  checked in [`programs/dialo/src/instructions/transfer.rs`](programs/dialo/src/instructions/transfer.rs),
  [`add_recipient.rs`](programs/dialo/src/instructions/add_recipient.rs) and
  [`unfreeze.rs`](programs/dialo/src/instructions/unfreeze.rs). Proof: an over-limit send from a real phone call landed
  as a failed transaction with `CapExceeded` (custom error 6008):
  [`vJpD2RRb…RuCbDV3`](https://explorer.solana.com/tx/vJpD2RRbvgweZjs5aTqKDBvwTr2k8qVnc5hh9naxsaMfdEQG41v6HA7RtWoj7KmiYY4VPDHP4ZabBCL8RuCbDV3?cluster=devnet).
- **Fast, cheap confirmation fits a live call.** On the deployed server, `confirm_send` (PIN check, send, wait for
  confirmation) took a median of 2.6 to 3.1 s per run and at most 5.4 s across 60 calls in the M5 reliability runs. A transfer
  uses about 15,000 to 23,000 compute units depending on the build (15,202 in M1, 22,702 in a fresh-clone build), far
  under the 100,000 a test asserts.
- **Program-owned accounts:** each phone number gets a vault (a PDA from an HMAC of the number) whose SPL token account
  has no private key. USDC-style 6-decimal token, here a self-made devnet mint.

## Safety model

The program enforces 7 invariants, each with named tests (details and the attacker-by-attacker threat model in
[docs/SECURITY.md](docs/SECURITY.md)):

1. The server's operator key can only tighten limits: it cannot raise the cap, shorten the recipient delay, unfreeze, or
   change the owner.
2. Money goes only to a saved recipient whose wait is over, and only to that recipient's token account for the
   configured mint.
3. Spending in a 24 hour window never exceeds the daily cap. All math is checked.
4. A frozen vault cannot send or add recipients.
5. No PIN, PIN hash or raw phone number is stored on chain.
6. The vault's token account is owned by a program address. No private key exists for it.
7. The admin can rotate the operator and tune config, but cannot move funds.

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
| First transfer after deploy (M1) | [`3VRSi3sY…WiQ5wu`](https://explorer.solana.com/tx/3VRSi3sYewntn6PKEbF82e6Y2wVuXVjVxSVv5He3GaVTE3aN2UpUhpMvivvkXZijEMzHN71HrWnHe5dug6WiQ5wu?cluster=devnet) |
| First `CapExceeded` rejection (M1) | [`26BQMACG…1kVm8`](https://explorer.solana.com/tx/26BQMACGFhodcJsAhUNNcPbJrgKFNZzU8ViRUyxJJTeSXhFchuj1Uxq9eU76bpHgDt8Umbkk27DtTiCyCLN1kVm8?cluster=devnet) |
| Recipient delay set to 120 s for the demo (M5) | [`3GYL827L…zCYNc`](https://explorer.solana.com/tx/3GYL827LYiagGzjdBYNLrJvRmkHjwvgSgaj7YB8tgzzR3onoKQCrkHGZvat3mhdLChq5y4b8E9F43MprBjqzCYNc?cluster=devnet) |

Milestone reports with the full evidence: [M1](docs/M1-REPORT.md) program, [M2](docs/M2-REPORT.md) server,
[M3](docs/M3-REPORT.md) voice, [M4](docs/M4-REPORT.md) dashboard, [M5](docs/M5-REPORT.md) reliability and identity,
[M6](docs/M6-REPORT.md) submission.

## Run locally

Prerequisites: Node 22 or newer, pnpm 11, and for the program: Rust, Solana CLI and Anchor CLI 1.2.2 with yarn 1.x (on
Windows we build the program inside WSL Ubuntu). No validator is needed: the program tests run in-process with LiteSVM. A fresh clone gets its own random program
keypair (`target/` is not committed); do not run `anchor keys sync`, the tests use the declared devnet id.

Program (repo root):

```bash
yarn install
anchor build
anchor test --skip-build     # 46 passing
```

Server:

```bash
cd server
pnpm install
pnpm typecheck && pnpm lint
pnpm test                    # 94 passing, no network or secrets needed
pnpm build
```

Dashboard:

```bash
cd web
pnpm install
pnpm typecheck && pnpm lint
pnpm test                    # 38 passing
pnpm build                   # also scans the bundle for server secrets
```

To run the dashboard against the live devnet demo, copy the public `NEXT_PUBLIC_*` values from
[`.env.example`](.env.example) into `web/.env.local` (program id, mint, Supabase URL and anon key are public; set
`NEXT_PUBLIC_DEMO_VAULT` to a vault address from the table above and `NEXT_PUBLIC_SOLANA_RPC_URL` to
`https://api.devnet.solana.com`), then `pnpm dev`.

End-to-end against devnet (`cd server && pnpm golden-path`) enrolls a fictional number, sends, gets rejected by the
cap, adds a recipient and triggers the PIN lockout, all through the real server code. It needs the server secrets and
the config admin key in `server/.env` (see `.env.example`), so it only runs with the team's keys or your own
deployment. A full redeploy of your own program, mint and Supabase project has not been tested by a third party.

## Tests

| Suite | Command | Result (latest run) |
|---|---|---|
| Program (LiteSVM, time travel) | `anchor test` | 46 passing, including a mutation check that 3 tests fail if the cap check is removed (M1) |
| Server (unit, service, HTTP, voice config lint) | `cd server && pnpm test` | 94 passing |
| Dashboard (pure functions, no-write rule, IDL decoder vs Anchor) | `cd web && pnpm test` | 38 passing, plus 3 bundle-secret checks in `pnpm build` |
| Deployed server, 10 full cycles x 3 runs | `npx tsx ../scripts/reliability.ts` | 8/10, 10/10, 10/10 (the 2 failures were a bug, found and fixed; [M5](docs/M5-REPORT.md)) |

## Built during the hackathon

Everything in this repository was written during the event. The first commit is 27 Nov 2026 16:21 EAT; all 41 commits
are dated 27 and 28 Nov 2026 (`git log`). Starting points that were not ours: the Anchor 1.2.2 workspace template and
the `create-next-app` scaffold for `web/`.

## Known limitations

- **Upgrade authority is a single key**, also the config admin. Whoever holds it can replace the program and remove
  every rule. This is the main trust assumption.
- **PIN digits reach the voice platform.** They are redacted from transcripts but present in the agent's tool-call
  records, kept 3 days. Production needs keypad capture that bypasses the agent.
- **Caller-ID spoofing and the freeze nuisance:** a spoofed or borrowed phone can hear the balance, add a saved contact
  as pending, freeze, or burn PIN attempts (3 wrong PINs freeze the vault). It cannot send without the PIN.
- **A compromised operator key** can add any wallet as a recipient; after the delay it can be paid within the cap.
- **Fixed window:** up to 2x the daily cap within 24 hours across a window boundary.
- **Serverless host (Vercel):** several instances can run at once, so the rate limiter is per instance (the PIN counter
  in the database stays atomic). Cold starts add about 1 to 2 s to the first call.
- **Contacts come only from the enrolled list.** There is no way to pay a new number by voice.
- **Speech recognition depends on names.** "Abebe" was misheard until we added it as a keyword; contact names must be
  easy to recognize.
- **One demo vault** on the dashboard. Enrollment is an admin script, not a signup.

## What is next

1. A multisig upgrade authority, or an immutable program.
2. Keypad PIN capture that goes straight to the server and never through the agent.
3. Independent alerts (SMS) when a recipient is added or the wallet is frozen.
4. Real USDC on mainnet, only after an audit.
5. Local-language voice (for example Amharic), tested on real phone lines first.

## License and team

[MIT](LICENSE). Built solo by lijnati.

## Sources

- World Bank, *The Global Findex Database 2025*: "84% of adults in LMICs own a mobile phone and 3 billion have
  smartphones"; "79% of adults globally now have an account". https://www.worldbank.org/en/publication/globalfindex
  (read 28 Nov 2026)
