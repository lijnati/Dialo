# Dialo: product brief

## One line

Dialo is a stablecoin wallet you can call. Dial a number, say what you want, and USDC moves on Solana. An on-chain program enforces the limits.

## Who it is for (hypotheses, [INFERRED], validate after the hackathon)

- Primary: people with only a keypad phone, and diaspora families who send them money.
- Secondary: savings groups and small shops that want a wallet that works by voice without an app or data plan.

## Problem

Self-custody wallets need a smartphone, data, an app, and seed phrase literacy. A voice wallet removes all four, but a naive voice wallet is dangerous because a server key moves the money. Dialo's wedge is that the money is held by a program that enforces caps, recipient delays, and freezes even against its own server.

## Why Solana

- Fast, cheap finality fits a live call. The agent can say "Sent" while the caller is still on the line, and a small transfer costs a fraction of a cent.
- PDAs give every phone number a vault with no user key to lose.
- The operator pays fees, so users never touch SOL.
- Every money-moving call leaves a public transaction. Users do not have to trust our database.

## Golden path (the only flow that must work every time)

1. User calls the Dialo number. Agent: "Hi, this is Dialo."
2. User: "What's my balance?" Agent reads the balance from the vault token account.
3. User: "Send 5 dollars to Abebe." Agent repeats amount and recipient, asks for the PIN.
4. User enters the PIN. Server verifies it off chain, builds and sends the transaction.
5. Agent: "Sent." Dashboard shows the transaction with an explorer link.
6. User asks to send 50. The program rejects it with CapExceeded. The agent says the daily limit was reached.
7. User adds a new recipient. It stays pending for the delay window.

## Scope

| Tier | Items |
|---|---|
| Must | vault, daily cap, recipient delay, freeze, balance and send by voice, PIN with lockout, one visible rejected transaction, live dashboard |
| Should | link_owner and set_cap (shown in tests and a short dashboard view), English plus Amharic if S1 proves it |
| Cut | owner sweep, receive-before-register, extra languages, Seeker guardian app |

## Monetization (post-hackathon)

- Small fee per transfer and a spread on diaspora top-ups.
- B2B plan for savings groups and shops that want voice-controlled wallets with spending policies.

## Success metrics for the demo

- Call to confirmed transaction under 8 seconds after the PIN.
- 10 consecutive golden-path runs with zero failures before recording.
- The rejected transaction is visible on the explorer.

## Top risks

1. Phone number purchase and billing from Ethiopia (fallback: ElevenLabs web call widget, labeled honestly in the pitch).
2. Inbound keypad PIN capture may not be supported by the voice platform (spike S2).
3. Speech recognition on amounts over a phone line (mitigation: agent always repeats amount and recipient, caps limit damage).
4. Tool latency making the call feel dead (mitigation: filler line, confirmed commitment level).
5. Unknown rules: judging criteria, deadline, open source requirement. Ask in the Dev3pack Telegram.
