# Dialo threat model

Dialo moves test USDC on Solana devnet for a caller who speaks to a voice agent. The design goal: even a fully
compromised server cannot drain a vault. The Solana program enforces the money rules; everything off chain is treated
as replaceable.

Evidence names below are tests you can run: program tests in `tests/` (`anchor test`, 46 passing), server tests in
`server/test/` (`pnpm test`, 94 passing), voice config tests in `server/test/voice-config.test.ts`. Transactions are on
the devnet explorer.

## What the program guarantees (the 7 invariants)

| # | Rule, in plain words | Program tests (M1) |
|---|---|---|
| 1 | The operator (server) key can only tighten limits. It cannot raise the cap, shorten the recipient delay, unfreeze, or change the owner. | `invariant 1: the operator cannot unfreeze`; `invariant 1: operator cannot call update_config (cannot shorten delay or self-rotate)`; `a compromised operator cannot link a self-made owner key and then loosen limits` |
| 2 | Money goes only to a saved recipient whose wait is over, and only to that recipient's account for the configured mint. | `pending recipient fails, passes after the delay`; `unknown recipient fails`; `wrong mint fails`; `a recipient token account owned by someone else fails` |
| 3 | Spending in a 24 h window never exceeds the daily cap. All math is checked. | `cap + 1 fails with CapExceeded`; `two transfers that together exceed the cap fail on the second`; `amounts near u64::MAX fail with MathOverflow and never wrap` |
| 4 | A frozen vault cannot send or add recipients. | `frozen blocks transfer and add_recipient but not remove_recipient`; `three failed PIN reports freeze the vault` |
| 5 | No PIN, PIN hash or raw phone number on chain. Vault addresses come from an HMAC of the number. | `vault data holds only the HMAC, never the raw number, and no PIN field exists` |
| 6 | The vault's token account belongs to a program address. No private key exists for it. | `an SPL transfer out of the vault ATA signed by the operator fails`; `vault ATA authority is the off-curve vault PDA` |
| 7 | The admin can rotate the operator and tune config. The admin cannot move funds. | `invariant 7: admin cannot move funds` |

Proof on devnet that the program, not the server, refuses: the over-limit send in the M3 phone call landed as a failed
transaction with custom error 6008 (`CapExceeded`):
[`vJpD2RRb…RuCbDV3`](https://explorer.solana.com/tx/vJpD2RRbvgweZjs5aTqKDBvwTr2k8qVnc5hh9naxsaMfdEQG41v6HA7RtWoj7KmiYY4VPDHP4ZabBCL8RuCbDV3?cluster=devnet).
A send to a recipient inside its wait failed with 6004 (`RecipientNotActive`):
[`5XhRNjMw…PFRe`](https://explorer.solana.com/tx/5XhRNjMwoF69dTcnhF8jd8Zc6i86CH1nALKHk7yU39Bz3sJoNXviBvADe2TpXoYwLiUMpdStFKDJQWD2tPXzFRPe?cluster=devnet).

Known gap, by design: the window is fixed, not rolling. Worst case spend across a window boundary is 2x the daily cap
within 24 hours.

## Attackers

### 1. A caller with a spoofed caller ID (inbound)

Identity on an inbound call is the platform's `system__caller_id`. Caller ID can be spoofed on the phone network.

- **Can:** hear the balance; freeze the wallet (no PIN, on purpose); add a saved contact, which starts pending; burn PIN
  attempts. Three wrong PINs lock the user and freeze the vault on chain (server test `wrong PIN counts attempts, third
  locks and freezes, locked user is stopped before any send`; program test `three failed PIN reports freeze the vault`).
  This is a nuisance attack: the owner or admin must unfreeze.
- **Cannot:** send without the PIN; exceed the daily cap; pay a recipient still inside its wait; unfreeze; add a wallet
  that is not already a saved contact (no tool takes an address, see 3).
- Inbound identity is proven by configuration, read-back and tests only. No live inbound call has been made (a Twilio
  trial account cannot call its own number; see `docs/VOICE.md`).

### 2. Someone who answers the owner's phone (outbound, "Dialo calls you")

On an outbound call the identity is the number Dialo dialed (`system__called_number`). Whoever answers acts as that
vault. Same bounds as attacker 1: needs the PIN to send, and the cap and delay still apply.

### 3. Prompt injection by voice

The LLM never supplies identity, a wallet address, or the amount at confirm time.

- `caller_id` is bound to a platform variable on all 10 tools, with no description, so the LLM cannot see or fill it.
  voice-lint fails the build otherwise (`fails if caller_id gets a description the LLM could act on (LLM-filled)`,
  `fails if an agent's identity is a client-settable variable`).
- No tool has a wallet, address, phone or key parameter (`fails on a wallet, phone or secret parameter`). Money goes only
  to a saved contact, by name.
- Unknown body fields are rejected (`rejects unknown body keys, so the agent cannot smuggle a wallet or amount`).
- Sending is two steps. `prepare_send` stores the amount and recipient. `confirm_send` takes only the intent id and the
  PIN, so "make it ten" after the PIN prompt cannot change a stored intent (`rejects an intent created by another
  caller`, `rejects an expired intent`).
- The worst a fully hijacked agent can do is what the PIN holder can do, within the cap.
- Adversarial voice calls were scripted (`docs/DEMO_CALL_SCRIPT.md`, call 2) but **not run** live.

### 4. A compromised server or operator key

The server holds only the operator key (`OPERATOR_SECRET_KEY`).

- **Can:** send to already-active recipients up to the daily cap per window, but only with a PIN (the server checks the
  PIN, so a compromised server can skip that check); add any wallet as a recipient, which becomes payable after the
  delay; freeze; lower caps; report PIN failures.
- **Cannot:** raise a cap, shorten the delay, unfreeze, link or change an owner, or move funds any other way
  (invariants 1, 2, 3, 6 and their tests).
- Defense against the "add an attacker wallet, wait, drain within the cap" path: the delay, the public dashboard showing
  pending recipients, and owner/admin `remove_recipient` and `freeze`. There are no independent alerts yet.

### 5. A compromised ElevenLabs workspace or tool secret

- With the tool secret (`x-dialo-secret`), an attacker can call the tools directly with any enrolled `caller_id`: read
  balances, freeze, add saved contacts as pending, burn PIN attempts. It still cannot send without the PIN. (Without the
  secret, every tool call gets 401: server test `401 for a missing or wrong secret`.)
- With the workspace, an attacker could change the agent to capture PINs from future calls. PIN digits already reach
  the agent platform: they are redacted from transcripts but present in tool-call records, kept 3 days
  (`docs/VOICE.md`). With a captured PIN, sends stay within the cap and to active recipients.
- An ElevenLabs API key holder can also place outbound calls. Our `scripts/call-me.ts` refuses numbers that are not
  enrolled, but the platform itself does not.

### 6. A compromised admin or program upgrade key

**This is the main trust assumption.** On devnet one key (the deployer, `E9yz…nEm`) is both the config admin and the
program's upgrade authority.

- As admin it can rotate the operator to a key it holds, then act as the operator (attacker 4). It cannot move funds
  directly (invariant 7).
- As upgrade authority it can **replace the program**, which removes every rule above. Nothing in this design prevents
  that. Production needs a multisig upgrade authority or an immutable program.

### 7. Database leak (Supabase)

Stored (`supabase/migrations/20261127120000_dialo_m2.sql`): the HMAC of each phone number (no raw number); a scrypt PIN
hash with a per-user salt and a server-side pepper; contact nicknames and wallet addresses; intents (amount, recipient
wallet, status, signature); and the public `feed_events` rows.

- Without the server secrets, a leak exposes contact names, wallet addresses and payment history, not phone numbers or
  PINs.
- If `PHONE_HMAC_KEY` also leaks, phone numbers can be recovered by hashing candidate numbers (the number space is
  small).
- If `PIN_PEPPER` also leaks, PINs (4 to 6 digits) can be guessed offline against the scrypt hashes. A PIN alone still
  cannot send: it also needs the operator key (or a call from that phone), the cap and the delay.

### 8. Public dashboard

`https://dialo-web-rho.vercel.app` reads the chain and the `feed_events` table with the anon key. Row Level Security
lets anon read only `feed_events` (verified in M2). It shows the demo vault's balance, cap usage, shortened recipient
addresses, a binary Locked badge, and feed rows (shortened wallets, amounts, IDL error names, signatures). It never
shows a phone number, PIN data or a numeric failure count. The page has no write path: a test fails if web source
imports a signer or calls a Supabase write method, and the build fails if a server secret name or value is in the
bundle.

## Not audited. Devnet only. Do not use with real funds.
