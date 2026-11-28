# Demo video script (target 2:30, hard cap 2:45)

**Gate: Part 0 of M6 did not run.** The outbound "Dialo calls you" agent has never answered a live call. Step 1 of the
recording plan is that test. If it passes, record the main version below. If it fails, use the fallback in
[Identity fallback](#identity-fallback) and keep its on-screen label for the whole call segment.

Money in this video is **test USDC** on Solana devnet, a self-made token, not real USDC.

## Script

Overlays are for viewers who watch muted: 6 words or fewer. Every cut in time gets an on-screen note.

| Time | Narration (voiceover) | On screen | Overlay |
|---|---|---|---|
| 0:00-0:12 | Your phone rings. It is your wallet. With Dialo, you can call your wallet, or it calls you, and you move money with your voice and your keypad. | Phone ringing, caller name "Dialo" visible. No title card. | You can call your wallet |
| 0:12-0:25 | Dialo is a stablecoin wallet for anyone with a phone, even a basic keypad phone, and for family abroad who send them money. This demo runs on Solana devnet with test USDC. | Phone answered, dashboard on the right half. | Devnet. Test USDC, not real |
| 0:25-0:40 | I ask for my balance. The agent reads it from my own vault on Solana, and the dashboard shows the same number. | Split screen: call audio, dashboard balance card. | Balance read from chain |
| 0:40-1:05 | I say: send five to Abebe. The agent repeats the amount and the name, then asks for my PIN. I type it on the keypad. It is never spoken, and the agent never repeats it. Sent. On the right, the row turns green, and here is the transaction on the Solana explorer. | Keypad close-up while typing (digits not readable), green "Sent 5 test USDC" row, explorer tab for 3 seconds. | PIN typed, never spoken |
| 1:05-1:35 | Now the moment that matters. I ask to send fifty. My daily limit is twenty. The agent says I am over the limit. On the dashboard, a red row: blocked by the Dialo program, daily limit. Here is the failed transaction on the explorer. Our server did not stop this. The Solana program did. Even a hacked server could not send past this limit. | Red row "Blocked by the Dialo program: daily limit (CapExceeded)". Explorer: failed transaction, custom error 6008. | The program said no |
| 1:35-1:55 | Next I add a new contact, Sara. The agent says I can pay her in about two minutes. New recipients must wait, and the program enforces that too. The dashboard starts a countdown. | Amber row, countdown about 2:00. Then a jump cut to the countdown reaching Active. | New recipients must wait. Jump cut: "2 minutes later" |
| 1:55-2:20 | How it is built. ElevenLabs runs the voice agent, and Twilio carries the call. The agent never decides who is calling; the phone platform does, and a lint check fails the build if that ever changes. Sending takes two steps, a prepared payment and a PIN confirmation. Supabase stores the PIN hash and the live feed. An Anchor program enforces seven safety rules, with forty-six tests, plus ninety-four on the server. | `docs/img/architecture.png`, then the test output. | 46 program tests |
| 2:20-2:35 | Honest limits: this is devnet with test USDC, a trial phone number, and one upgrade key that we hold. Next: a multisig upgrade key, keypad capture that skips the agent, and real USDC only after an audit. The code is MIT licensed, and every transaction is checkable on the explorer. Dialo. A stablecoin wallet you can call. | Name and tagline on a plain background. | Dialo: call your wallet |

Narration word count: see `docs/M6-REPORT.md` section 3 (counted by script).

### Identity fallback

Use only if the step 1 test call fails (wrong balance, no answer from the tools, or the call is refused).

- Place the call with `npx tsx ../scripts/call-me.ts <your enrolled phone> --demo-vault`. The person who answers then
  acts as **Dialo's own demo vault** (`2hzH…U5rC`, the vault of the Twilio number), as in the M3 live call.
- Point the dashboard at that vault: in the `dialo-web` Vercel project set `NEXT_PUBLIC_DEMO_VAULT` to
  `2hzHwgLYWcEMLajeGBfqePfrF9nTqRes2B3m5yeGU5rC` and redeploy.
- Replace the 0:25 narration with: "For this recording, the call acts as our demo vault, not my own number." Keep the
  overlay **"Demo vault, not my number"** on screen from 0:25 to 1:55.
- Its saved contacts are Abebe (active) and Chaltu (already on chain); a pending contact for the add step would need to
  be enrolled first. If none is pending, skip the 1:35 segment and say so.

## What you say on the phone (main version)

Copied from `docs/DEMO_CALL_SCRIPT.md`, call 1, with the M5 demo contacts.

1. Trial account only: a Twilio message plays first; press any key. **Cut this in the edit, with the note "Trial
   message cut".**
2. "What's my balance?"
3. "Send 5 to Abebe." Then type your PIN and press `#`.
4. "Send 50 to Abebe." Then type your PIN and press `#`.
5. "Add Sara."
6. "That's all, bye."

Expected agent lines: "Your balance is N test USDC." / "Send 5 test USDC to Abebe? Enter your PIN to confirm." /
"Sent 5 test USDC to Abebe." / "That is over your daily limit. You can send up to N more test USDC today." / "Sara is
added. For your safety you can send to them in about 2 minutes."

## Recording plan

1. **Test call first (the gate).** About 30 minutes before recording: warm the server
   (`curl https://dialo-blush.vercel.app/healthz` once a minute for 3 minutes), then run
   `npx tsx ../scripts/call-me.ts <your enrolled phone>` from `server/`. Ask "What's my balance?". It must read your
   vault's balance (100 test USDC before any send). Hang up. If wrong, use the fallback.
2. **Seed state.** The vault is not frozen, has at least 50 test USDC, and today's window is unused (the dashboard says
   "0 of 20 test USDC today"). The recipient delay is 120 s. Sara is pending (saved, not yet on chain). The test call in
   step 1 must not send anything, or the window is no longer clean.
3. **Server.** `DEMO_SHOW_REJECTIONS=true` on the `dialo` Vercel project (it is, as of M5). Operator SOL above 1
   (`/healthz` shows `operator_sol`). Warm the server again in the 3 minutes before the take.
4. **Screen.** Clean browser profile, 1920x1080, page zoom 110 to 125 percent. Dashboard
   (https://dialo-web-rho.vercel.app) in one window, explorer tabs ready in another. Close notifications.
5. **Audio.** Phone on speaker next to a microphone, or capture the phone screen and audio. Record the voiceover
   separately afterwards.
6. **Captions.** Burn in captions for the agent's lines; many judges watch muted.

## Take-by-take checklist

- [ ] Take 1: full call, one take, no stops. Note the time of each step for the edit.
- [ ] After the take: the dashboard shows green (send), red (CapExceeded) and amber (Sara) rows; open both explorer
      links and confirm "Success" and "custom program error: 0x1778" (6008).
- [ ] Two minutes later: record the countdown reaching Active.
- [ ] If a take fails mid-call: the daily window is now used. Wait for it to reset (24 h after the first send) or use a
      freshly enrolled number and point the dashboard at its vault.
- [ ] Voiceover: read the narration column; check the export is 2:45 or shorter.

## Backup plan

- If the live call fails on the day: use the M3 live call evidence (conversation `conv_1801m8gj4jnpecsaf0zk3z9fqa7d`,
  transactions in the README's "Verify without running anything" table) with screenshots, and say on screen that the
  call footage is not live.
- Screenshots already in the repo: `docs/m4/desktop-1440.jpg` (send, rejection, pending), `docs/m5/countdown-*.jpg`.
- Explorer history of the vault shows every past transaction.
