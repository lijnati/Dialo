# Dialo

Dialo is a stablecoin wallet you can call. A person on any phone, including a keypad feature phone, dials a number, talks to a voice agent, and moves USDC on Solana. A Solana program enforces spending limits, so even a fully compromised server cannot drain a vault.

Built for the Dev3pack Global Hackathon (Solana, 27-29 Nov 2026). Solo builder. Assumed submit-by: Sun 29 Nov 16:00 EAT (confirm the real deadline with organizers).

Read docs/PRODUCT.md and docs/ROADMAP.md before starting any milestone.

## Stack

- Program: Anchor (Rust), SPL Token via anchor-spl token_interface, deployed to devnet
- Program tests: TypeScript with a time-travel capable SVM (LiteSVM or bankrun). Time travel is required for the cap window and recipient delay tests.
- Server: Node 22, TypeScript, Hono, Zod, @solana/web3.js with @coral-xyz/anchor client
- Database: Supabase Postgres
- Voice: ElevenLabs Conversational AI agent using server tools (webhooks), phone line via Twilio
- Web: Next.js dashboard on Vercel (live transaction feed, vault state, explorer links)
- Server hosting: Railway or Render (ElevenLabs needs a public HTTPS URL for tools)

## Repo layout

```
dialo/
  programs/dialo/src/        Anchor program (lib.rs, state.rs, errors.rs, events.rs, instructions/)
  tests/                     program tests
  idl/                       committed IDL and types, consumed by server and web
  scripts/                   deploy-devnet.ts, create-test-mint.ts
  server/                    voice tool endpoints, tx builder, PIN logic
  web/                       dashboard
  docs/                      PRODUCT.md, ROADMAP.md, prompts/, M*-REPORT.md
```

## Security invariants (never weaken; each one needs a test)

1. The operator key can only tighten limits. It can never raise daily_cap, shorten the recipient delay, unfreeze a vault, or change the owner.
2. Transfers go only to recipients that are active (now >= activates_at) and only to that recipient's token account for the configured mint.
3. Spend inside a window never exceeds daily_cap. All amount math is checked.
4. A frozen vault cannot transfer or add recipients.
5. No PIN, PIN hash, or raw phone number is ever stored on chain. Vault seeds use an HMAC of the E.164 number computed with a server secret.
6. The vault token account authority is the vault PDA. No private key exists for it.
7. The config admin can rotate the operator and tune config. The admin cannot move funds.

Known limitation to state honestly in the README and pitch: with a fixed window, worst case spend across a window boundary is 2x daily_cap within 24 hours.

## Working rules

- Test first. Write the failing test, then the code.
- Never fake an integration, transaction, balance, or call. A mock is allowed only if it is labeled as a mock in the UI, the README, and the demo video.
- The demo token is a self-made devnet test mint. Label it "test USDC" everywhere. Do not call it real USDC.
- No secrets in git. Use .env files (gitignored) and keep a .env.example.
- Before a milestone is done: `anchor build`, `anchor test`, lint, typecheck, and a production build all pass. Report real output, never "should work".
- Stop and ask before any destructive action: deleting data or branches, force pushes, key rotation, anything on mainnet.
- Small commits with clear messages.

## Out of scope for the hackathon

Mainnet, KYC, fiat on/off ramps, owner sweep and recovery UI, receiving by phone number before registration, the Seeker guardian app, multi-language beyond English (Amharic only if the S1 spike proves it works).
