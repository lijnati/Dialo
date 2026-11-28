# M2 report: Dialo server + devnet integration

Date: 28 Nov 2026. Cluster: devnet only. Program `GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk` (unchanged from M1). Token: test USDC, a self-made devnet mint (`GmmnYj5rDFbtXd13wTP5kfPXup4x8kqbwPdaf26frm17`), not real USDC.

## 1. What was built

| Piece | Where | Notes |
|---|---|---|
| Hono server, 5 tools + `/healthz` | `server/src/app.ts`, `index.ts` | `POST /tools/<name>`, `x-dialo-secret` compared in constant time (SHA-256 then `timingSafeEqual`), 4 KB body limit, Zod `.strict()` schemas, per-vault rate limit 10/min, `{ ok, code, say, data? }` on HTTP 200, 401 for a bad secret, 500 only for unexpected faults |
| Tool logic | `server/src/service.ts` | `get_balance`, `prepare_send`, `confirm_send`, `add_recipient`, `freeze_wallet`; send lifecycle; PIN lockout; reconciler; ordered retry queue for `report_pin` and lockout `freeze` |
| Ports | `server/src/ports.ts` | `ChainPort` and `Store` interfaces, so all logic is tested with fakes |
| Solana adapter | `server/src/solana.ts` | `@anchor-lang/core` 1.2.2 client built from `idl/dialo.json` (read only). Refuses non-devnet RPC and an operator key that is not the config operator. Program errors mapped by **Anchor error code from the IDL**, never by message text |
| Supabase adapter | `server/src/supabase-store.ts` | Service role only. Atomic conditional updates (`UPDATE ... WHERE id AND status IN (...) [AND signature ...] RETURNING`) |
| Schema | `supabase/migrations/20261127120000_dialo_m2.sql` | `users`, `contacts`, `intents`, `feed_events`; RLS on all four; anon may only `select` `feed_events`; atomic `record_pin_failure` / `reset_pin_attempts` SQL functions; `feed_events` added to the realtime publication for M4 |
| Pure modules | `amount.ts`, `phone.ts`, `pin.ts`, `contacts.ts`, `env.ts`, `log.ts` | BigInt amount parser, E.164 + HMAC, scrypt PIN hash with salt and pepper, NFKC nickname matching, fail-fast env, pino with redaction |
| Enrollment | `scripts/enroll.ts` | Only way in (no signup endpoint): DB user, `init_vault`, owner link, active and pending contacts, test USDC funding |
| Golden path | `scripts/golden-path.ts` | Real server stack in-process over `app.request()` against devnet + Supabase |
| Env template | `.env.example` | Server vars, plus clearly separated script-only vars |

### Two-step send

`prepare_send(caller_id, recipient_name, amount)` validates and stores an intent (status `pending`, 120 s TTL, bound to the caller), then returns `intent_id` and a server-written `say` with the exact amount and display name. `confirm_send(caller_id, intent_id, pin)` takes no amount or recipient, so the agent cannot change what the user confirmed. The intent UUID's 16 bytes are the on-chain `call_id` and the idempotency key.

### Send lifecycle

1. PIN verified (per-user in-process lock, so concurrent PIN attempts are serialized).
2. One atomic claim `pending -> submitting`. Only one caller can win it.
3. Build tx: compute-unit limit, create-recipient-ATA-idempotent (operator pays rent), `transfer(amount, call_id)`. Operator is fee payer and only signer.
4. Persist `signature` and `last_valid_block_height` (`submitting -> submitted`, conditional on no signature yet), **then** send.
5. Poll `getSignatureStatuses` (with history search) up to 8 s at `confirmed`. Otherwise return `processing` and let the reconciler finish.
6. Reconciler, on boot and every 30 s, settles `submitting`/`submitted` intents untouched for 10 s. It rebuilds only if the old blockhash has expired **and** the old signature is not found, and the rebuild itself is conditional on the stored signature still being the old one. Intents past their TTL are marked failed instead of resent.
7. `confirm_send` on a non-pending intent returns its stored outcome with no PIN check and no send.
8. `DEMO_SHOW_REJECTIONS=true` sends with `skipPreflight`, so a rejected transfer lands as a visible failed tx. Otherwise the server simulates first and sends nothing on a program error. The mode is logged at boot.

### Step 0 findings

- The M1 demo vault was seeded with `HMAC("devnet-demo-secret", "+10000000000")`, a throwaway key and fake number. It is **not reused**: enrollment creates fresh vaults with the real `PHONE_HMAC_KEY`.
- The TS client is `@anchor-lang/core` 1.2.2, as used in the M1 scripts.
- Only the operator key is in server env. The admin key is read solely by the two scripts via `ADMIN_KEYPAIR_PATH`, which is not part of the server's env schema.

## 2. Test results (real output)

### `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` (in `server/`)

```
$ pnpm typecheck
$ tsc -p tsconfig.json
exit=0
$ pnpm lint
$ eslint .
$ pnpm test
   ✓ retry safety > never rebuilds while the old blockhash is valid, rebuilds once after it expires unseen 556ms
   ✓ retry safety > a held tx that later confirms is settled by the reconciler without a resend 593ms

 Test Files  3 passed (3)
      Tests  57 passed (57)
   Start at  07:35:06
   Duration  9.21s (transform 794ms, setup 0ms, collect 4.50s, tests 8.33s, environment 2ms, prepare 2.24s)

$ pnpm build
$ tsc -p tsconfig.build.json
```

Root project (M1 tooling) still passes too: `tsc -p tsconfig.json` (now covers `scripts/enroll.ts`, `scripts/golden-path.ts`) with no errors, and `prettier --check "tests/**/*.ts" "scripts/**/*.ts"` reports "All matched files use Prettier code style!".

### All 57 tests (vitest verbose)

```
 ✓ test/units.test.ts > phone > normalizes to E.164
 ✓ test/units.test.ts > phone > matches a fixed HMAC-SHA256 vector (32 bytes, the vault seed)
 ✓ test/units.test.ts > amount parser > accepts 5
 ✓ test/units.test.ts > amount parser > accepts 5.5
 ✓ test/units.test.ts > amount parser > accepts 0.000001
 ✓ test/units.test.ts > amount parser > accepts 1000000
 ✓ test/units.test.ts > amount parser > rejects "0"
 ✓ test/units.test.ts > amount parser > rejects "0.0"
 ✓ test/units.test.ts > amount parser > rejects "-1"
 ✓ test/units.test.ts > amount parser > rejects "1e3"
 ✓ test/units.test.ts > amount parser > rejects "5,5"
 ✓ test/units.test.ts > amount parser > rejects "5.0000001"
 ✓ test/units.test.ts > amount parser > rejects ""
 ✓ test/units.test.ts > amount parser > rejects " "
 ✓ test/units.test.ts > amount parser > rejects "5."
 ✓ test/units.test.ts > amount parser > rejects ".5"
 ✓ test/units.test.ts > amount parser > rejects "05"
 ✓ test/units.test.ts > amount parser > rejects "1000000.000001"
 ✓ test/units.test.ts > amount parser > rejects "99999999"
 ✓ test/units.test.ts > amount parser > rejects "NaN"
 ✓ test/units.test.ts > amount parser > rejects "Infinity"
 ✓ test/units.test.ts > amount parser > rejects "0x10"
 ✓ test/units.test.ts > amount parser > formats base units without floats
 ✓ test/units.test.ts > contacts > normalizes with NFKC, lowercase and trim
 ✓ test/units.test.ts > contacts > matches case-insensitively, flags ambiguity and unknowns
 ✓ test/service.test.ts > get_balance > returns a decimal string from base units
 ✓ test/service.test.ts > prepare_send > stores a pending intent and says the exact amount and display name
 ✓ test/app.test.ts > http layer > 401 for a missing or wrong secret
 ✓ test/service.test.ts > prepare_send > does not enforce the cap off chain
 ✓ test/app.test.ts > http layer > rejects unknown body keys, so the agent cannot smuggle a wallet or amount
 ✓ test/service.test.ts > prepare_send > rejects bad amounts and contacts before anything is stored
 ✓ test/app.test.ts > http layer > rejects a non-string amount and malformed JSON
 ✓ test/app.test.ts > http layer > limits the body to 4 KB
 ✓ test/units.test.ts > pin > hashes with a per-user salt and verifies in constant time 932ms
 ✓ test/units.test.ts > env > loads a valid env
 ✓ test/units.test.ts > env > fails fast on missing or short secrets without echoing values
 ✓ test/app.test.ts > http layer > runs the happy path end to end over HTTP 543ms
 ✓ test/service.test.ts > confirm_send: PIN > wrong PIN counts attempts, third locks and freezes, locked user is stopped before any send 1001ms
 ✓ test/app.test.ts > http layer > unknown callers and unknown tools
 ✓ test/app.test.ts > http layer > rate limits each vault to 10 calls a minute
 ✓ test/app.test.ts > http layer > /healthz reports RPC and a low_balance flag, nothing secret
 ✓ test/app.test.ts > logs > redacts sensitive fields even if code logs them by mistake
 ✓ test/service.test.ts > confirm_send: PIN > correct PIN after failures resets the counter and reports success once 662ms
 ✓ test/service.test.ts > confirm_send: PIN > concurrent wrong PINs are serialized and each counted 901ms
 ✓ test/service.test.ts > confirm_send: single use > two concurrent confirms send exactly once and both report the same result 448ms
 ✓ test/service.test.ts > confirm_send: single use > rejects an expired intent
 ✓ test/service.test.ts > confirm_send: single use > rejects an intent created by another caller
 ✓ test/service.test.ts > confirm_send: single use > rejects a confirm for an unknown intent id
 ✓ test/service.test.ts > retry safety > never rebuilds while the old blockhash is valid, rebuilds once after it expires unseen 625ms
 ✓ test/service.test.ts > retry safety > a held tx that later confirms is settled by the reconciler without a resend 525ms
 ✓ test/service.test.ts > retry safety > a crash after claim but before signing is finished by the reconciler
 ✓ test/service.test.ts > error mapping > CapExceeded -> daily_limit_reached with the remaining amount
 ✓ test/service.test.ts > error mapping > with DEMO_SHOW_REJECTIONS the rejected tx lands and its signature is returned
 ✓ test/service.test.ts > error mapping > RecipientNotActive -> recipient_pending with seconds left
 ✓ test/service.test.ts > error mapping > Frozen -> wallet_frozen, including an intent confirmed after the freeze
 ✓ test/service.test.ts > error mapping > a contact missing from the on-chain list -> recipient_unknown
 ✓ test/service.test.ts > add_recipient > puts a known contact on chain as pending, and reports existing ones
```

### Requirement to test mapping

| Prompt test | Where |
|---|---|
| 1 Auth 401, unknown keys rejected | `app.test.ts`: "401 for a missing or wrong secret", "rejects unknown body keys", "limits the body to 4 KB" |
| 2 Phone normalization + HMAC vector | `units.test.ts`: "normalizes to E.164", "matches a fixed HMAC-SHA256 vector" |
| 3 Amount parser | `units.test.ts`: accepts `5`, `5.5`, `0.000001`; rejects `0`, `-1`, `1e3`, `5,5`, `5.0000001`, `""`, `1000000.000001`, `99999999` and more |
| 4 Contacts | `units.test.ts` "matches case-insensitively, flags ambiguity and unknowns"; `service.test.ts` "rejects bad amounts and contacts" |
| 5 prepare_send | `service.test.ts`: "stores a pending intent and says the exact amount and display name", "does not enforce the cap off chain" |
| 6 confirm_send PIN | `service.test.ts`: "wrong PIN counts attempts, third locks and freezes...", "correct PIN after failures resets the counter...", "concurrent wrong PINs are serialized" |
| 7 Single use | `service.test.ts`: "two concurrent confirms send exactly once...", "rejects an expired intent", "rejects an intent created by another caller" |
| 8 Retry safety | `service.test.ts`: "never rebuilds while the old blockhash is valid...", "a held tx that later confirms...", "a crash after claim but before signing..." |
| 9 Error mapping | `service.test.ts`: CapExceeded with remaining, RecipientNotActive with seconds left, Frozen (including an intent confirmed after the freeze), RecipientNotFound |
| 10 No secrets in logs | `fakes.ts` captures every pino line; `afterAll(assertNoSecretsLogged)` in `app.test.ts` and `service.test.ts` checks for the PIN, the wrong PINs used, the phone (with and without `+`), the tool secret, the HMAC key and the pepper. Plus an explicit redaction test |
| 11 get_balance decimal | `service.test.ts` "returns a decimal string from base units" |

### Database checks (live Supabase project `dialo`, eu-central-1)

The migration applied cleanly. On a throwaway row (deleted afterwards), `record_pin_failure` x3 returned `(1,false) (2,false) (3,true)` and `reset_pin_attempts` returned `3`. Privileges: anon cannot select `users`, can select `feed_events`, cannot insert into it, and cannot execute the PIN functions. The Supabase security advisor reports only INFO "RLS enabled, no policy" on `users`, `contacts` and `intents`. That is intended: no anon or authenticated access at all, with the service role bypassing RLS.

### Server running locally

```
{"level":30,...,"operator":"2ded7Bxj8rVCGoMQRYVVmEYhjY3JxfDKLYa7xW11upFg","mint":"GmmnYj5rDFbtXd13wTP5kfPXup4x8kqbwPdaf26frm17","programId":"GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk","send_mode":"skipPreflight (rejections land on chain)","msg":"dialo server starting"}
{"level":30,...,"port":8787,"msg":"listening"}

$ curl http://127.0.0.1:8787/healthz
{"ok":true,"rpc":true,"operator_sol":1.485499,"low_balance":false}
$ curl -X POST http://127.0.0.1:8787/tools/get_balance -d '{"caller_id":"+12015550100"}'   (no secret)
HTTP 401
```

Booting with an empty environment fails fast, listing each missing variable without printing any value (`invalid environment: - SOLANA_RPC_URL is missing ... - PORT is missing`).

## 3. Latency

From the golden-path tool-call logs (devnet, public RPC, server in Ethiopia): `get_balance` 312 ms, `prepare_send` 535 ms, `confirm_send` to `confirmed` 3.1 s (PIN scrypt + build + send + poll). This is under the 8 s product target, with headroom for a filler line.

## 4. Devnet golden path (`pnpm golden-path`, real output)

The pino JSON lines are omitted below; they contain only tool name, vault-hash prefix, code and duration. The run's full output (logs included) was scanned for the phone number, the HMAC key, the pepper, the tool secret and the service role key: none present.

```
== Dialo golden path (devnet, test USDC = self-made devnet mint, not real USDC) ==
enrolling a fresh fictional number...
  init_vault 3TA2udmgheQWmE1vn9E5hDQ26KTzX7EmaQ5G9JXs7G5m
  link_owner ECCppuJ3yi5y6WRVzfTsg1QG2wDP897WvBGCsDC5pUAE
  add_recipient (owner, active now) Abebe
  funded vault to 100 test USDC (self-made devnet mint, not real USDC)
  user e589b6ee-9e4a-4e8b-8812-011d8ac01a36 enrolled with 2 contact(s)
  init_vault: https://explorer.solana.com/tx/5E9qLvXtrYmLFGdSDQi9Luvk4YgAbefWfqeVVBUr6G9M1mfZBz5Ai4Ab2875S7p2RVBq96zpiQwWRFkYADddP3cb?cluster=devnet
  link_owner: https://explorer.solana.com/tx/3vvfuB6cep6ymAftrRRCrKgL7ddX23KGyFTAZtWrjg2sXXjTKVsv5nsPibzH7pMZAmLRWau2Es2cK8LdyYRzRZoA?cluster=devnet
  add_recipient(owner) Abebe: https://explorer.solana.com/tx/5H2EB5rdWseUGR212jLTH2qTXLeyT8mKjXrQ7kHigVfr5Qh8h6f5dbbr2SCfbiNWr6aCDFf4V9P1AYSDXsUz6wWa?cluster=devnet
  mint test USDC: https://explorer.solana.com/tx/3bSWBwQqNTgfqKDQhdsXFvLeUhYrJdZXvSjxy8DoE4qrYWmqRXFeDzBXGRg5WRSWLf38NWCaC11rf2PYpo7AwMR5?cluster=devnet
  vault: https://explorer.solana.com/address/3TA2udmgheQWmE1vn9E5hDQ26KTzX7EmaQ5G9JXs7G5m?cluster=devnet

0. /healthz
  {"ok":true,"rpc":true,"operator_sol":1.485539,"low_balance":false}

1. Balance read
  get_balance -> balance: "Your balance is 100 test USDC."
  PASS get_balance: code=balance
    vault token account: https://explorer.solana.com/address/Fa2EKim5Grjvkt28k4mm5mAdxCxbh6buQ9nD97arg4y9?cluster=devnet

2. Send 5 test USDC to Abebe
  prepare_send -> confirm_required: "Send 5 test USDC to Abebe? Enter your PIN to confirm."
  PASS prepare_send: code=confirm_required
  confirm_send -> sent: "Sent 5 test USDC to Abebe."
    tx: https://explorer.solana.com/tx/322ZX9Zu2YTCefd3Ns6oRPkENud6NDfSe6UykkbS7QxUarcNy1d3xzPfWL1fV8z8x594JEhf9uMHe3kZVum4H3ok?cluster=devnet
  PASS confirm_send: code=sent
  re-running confirm_send with the same intent id (wrong PIN on purpose: it must not matter)...
  confirm_send -> sent: "Sent 5 test USDC to Abebe."
    tx: https://explorer.solana.com/tx/322ZX9Zu2YTCefd3Ns6oRPkENud6NDfSe6UykkbS7QxUarcNy1d3xzPfWL1fV8z8x594JEhf9uMHe3kZVum4H3ok?cluster=devnet
  PASS confirm_send (repeat): code=sent
  PASS same signature, transfers sent stayed at 1

3. Send 50 test USDC (over the 20 daily cap)
  prepare_send -> confirm_required: "Send 50 test USDC to Abebe? Enter your PIN to confirm."
  confirm_send -> daily_limit_reached: "That is over your daily limit. You can send up to 15 more test USDC today."
    tx: https://explorer.solana.com/tx/5auS64SuQC7gkDuQX9GMsecYCY6iFN35yQBQLvLk44bCnT1TEw7frYdauKWxNmHxhCoqb8AmFDaeTuy6yF7NkrHz?cluster=devnet
  PASS confirm_send: code=daily_limit_reached
    remaining today: 15 test USDC (failed tx above is the program's CapExceeded)

4. Add Chaltu as a new recipient
  add_recipient -> recipient_pending: "Chaltu is added. For your safety you can send to them in about 60 minutes."
    tx: https://explorer.solana.com/tx/3jWCLEyPtQQGisM752LAGxgjgywvu6T239ojrmBjcmxvETUBi3KN1miRdrF5eeWC4mv4DgBiATu1XCzQYDrm97Td?cluster=devnet
  PASS add_recipient: code=recipient_pending
  prepare_send -> confirm_required: "Send 1 test USDC to Chaltu? Enter your PIN to confirm."
  confirm_send -> recipient_pending: "Chaltu is still pending. You can send to them in about 60 minutes."
    tx: https://explorer.solana.com/tx/JT6CKaRL3AF99kRbr5sjdPK5yxXATbQ3BM2BJw5Yb1n54EfJ2ZD5qZTr4FUjrFb2xwgWLVJtSAW63p5TaF7mnQw?cluster=devnet
  PASS send to pending recipient: code=recipient_pending

5. Three wrong PINs
  prepare_send -> confirm_required: "Send 1 test USDC to Abebe? Enter your PIN to confirm."
  confirm_send -> wrong_pin: "That PIN is not right. You have 2 tries left."
  PASS wrong PIN 1: code=wrong_pin
  confirm_send -> wrong_pin: "That PIN is not right. You have 1 try left."
  PASS wrong PIN 2: code=wrong_pin
  confirm_send -> locked: "This wallet is locked after too many wrong PINs, and it has been frozen for safety."
  PASS wrong PIN 3: code=locked
  waiting for the queued report_pin / freeze transactions...
  report_pin(false): https://explorer.solana.com/tx/3TzH3Ft1JyMCm1FSn6AqZjRzDKTR9gWVmynFYCZKqhZkvqHYBv9nz4biZTndHk4Hx9pmNgyn4Mn7gZ2Qi4a1M15U?cluster=devnet
  report_pin(false): https://explorer.solana.com/tx/5nZeAFx9Rr22BEKLyYqWHxoc5FhqWtNDzo4sR8KGihJmsXMrhwKfenbdkMc89nXnjGr13noWQJPdJL185AP8pwou?cluster=devnet
  report_pin(false): https://explorer.solana.com/tx/5TCxfW6g5dDP2MUZWP871S6YrXrhgV7eYDY3Q1oaN5AzzXUykQQUTwdD8aYqcaUjkzR7obQKWuYgakLYXdJTvQnJ?cluster=devnet
  freeze: https://explorer.solana.com/tx/597tzymUWeeYhQrLWYtJiiLfbAH3KieWFgpxHa79Nu9ukq9U2nYjM5z9gMHTjLsj7wgx7Pyp8ymbjgru54f4F3kY?cluster=devnet
  PASS vault is frozen on chain
  confirm_send -> locked: "This wallet is locked after too many wrong PINs, and it has been frozen for safety."
  PASS correct PIN while locked: code=locked

6. Cleanup (admin key, script only): unfreeze and clear the DB lock
  unfreeze: https://explorer.solana.com/tx/4mQgTT2bYxBvNAAQK38CfHfMFnCuFiABENQALP1qpGtn3m1wCrDwoacGMC5f1bnnYYLHeZxen4zAGfP8mttjx6Zu?cluster=devnet
  DB lock cleared

== GOLDEN PATH OK ==
```

Re-running `confirm_send` with the same intent id returned the same signature and the transfer send count stayed at 1. The repeat was deliberately sent with a wrong PIN: a settled intent is answered without a PIN check, and the attempt was not counted.

`feed_events` after the run holds only shortened wallets, amounts and IDL error names:

```
locked        vault 3TA2…7G5m locked                   -            frozen
rejected      rejected: RecipientNotActive    1 test USDC   JT6CKaRL…  rejected
add_recipient recipient 32SQ…Za5E added                -   3jWCLEyP…  pending
rejected      rejected: CapExceeded          50 test USDC   5auS64Su…  rejected
send          sent to BijM…x1Jy               5 test USDC   322ZX9Zu…  confirmed
```

Each run uses about 0.006 SOL of operator funds (vault + ATA rent, fees). The operator was topped up with 1 devnet SOL from the admin key before the run (tx `5PvAPDjgSpBY51JeCaWoHiWE9rwqfqFpgpJNuuJMd4aUkeEUXBChmVUX7HVSvXoBcUL7NgzKFWpAcfDP1UE2gvGX`).

## 5. Deviations from the prompt

1. **Enrollment also uses the admin key** (the prompt names golden-path cleanup as its only use). The admin must co-sign `link_owner` (an M1 deviation that closed an invariant-1 hole) and is the test mint's authority. Without an owner, every contact would be operator-added and pending for the 1 h delay, so no send could succeed on enrollment day. The admin key is read only by `scripts/enroll.ts` and `scripts/golden-path.ts` from `ADMIN_KEYPAIR_PATH`. It is not in the server's env schema, and `.env.example` marks it "do NOT set on the server host".
2. **Golden path raises the in-process rate limit to 30/min.** One scripted run makes about 15 tool calls in under a minute, and the first run correctly hit `rate_limited` at call 11. The real server keeps 10/min, covered by a test.
3. **Each golden-path run enrolls a fresh fictional number** (`+1 201 555 01xx`, a reserved fictional range) so the 24 h cap window starts clean. With a fixed number, the fifth run in a day would fail the 5 test USDC send on the cap, which is correct program behavior. `GOLDEN_PHONE` reuses one number.
4. **Extra column `intents.recipient_display`**, so repeat answers can say the name without re-reading contacts.
5. **Extra response codes** beyond the domain list: success codes `balance`, `confirm_required`, `sent`, `recipient_pending` / `recipient_active`, `frozen`; and `unknown_caller`, `intent_not_found`, `bad_request`, `rate_limited`, `unknown_tool`, `insufficient_funds`, `recipient_list_full`, `transfer_rejected` (any other program error), `internal_error`.
6. **HTTP 413** for an over-4 KB body (from Hono's body limit) instead of 200.
7. **Lockout sends `freeze` as well as the third `report_pin(false)`.** The third report already freezes on chain. The explicit freeze covers a lost or failed report, at the cost of one extra tx.
8. **A malformed PIN counts as a wrong attempt.** The schema only bounds length (1-12 chars), so the agent cannot probe the format for free.
9. **`server/` is its own pnpm package** (root stays as the M1 yarn project). `pnpm-workspace.yaml` allows esbuild's install script and denies three optional native addons that have JS fallbacks; this is why `bigint: Failed to load bindings, pure JS will be used` is printed. All `pnpm` commands, including `pnpm golden-path`, run from `server/`.
10. **New Supabase project `dialo`** (free tier, $0/month, eu-central-1) created for this milestone.

## 6. Known limitations

- **Fixed-window cap.** Worst case spend across a window boundary is 2x daily_cap within 24 hours (from M1, unchanged).
- **In-memory state is per process**: the rate limiter, the per-user PIN lock and the `report_pin` retry queue. The DB counter stays authoritative for lockout, but a restart drops queued chain reports. The next failure, or the explicit lockout freeze, re-syncs the chain. Running more than one instance would need these in Postgres.
- **`report_pin` retry after a confirmation timeout can double-count** on chain if the first tx landed late. This can only freeze sooner (tightening), never loosen.
- **Lockout is permanent until an admin or owner unfreezes** and the DB lock is cleared. There is no self-service PIN reset in M2.
- **Offline PIN brute force after a full server compromise.** With both the DB and `PIN_PEPPER`, 4-6 digit PINs fall quickly despite scrypt. The on-chain cap, recipient delay and freeze are what bound the damage, which is the design.
- **Contacts are not synced** with on-chain recipients. A contact whose wallet changes needs a re-enroll, and removal is not exposed as a tool.
- Stale `pending` intents are not swept; they are just refused after 120 s.
- Each golden-path run costs about 0.006 devnet SOL and leaves a vault behind.

## 7. Self-review (security engineer)

| Area | Finding | Action |
|---|---|---|
| **caller_id is the identity** | Every tool trusts `caller_id`. Caller ID is spoofable on the PSTN, and if the voice agent fills `caller_id` itself, a prompt-injected LLM can name any number. A spoofer can read a balance, freeze a wallet, add a *pending* contact from the enrolled contact list, and burn PIN attempts (which freezes the vault). They cannot move money without the PIN, and the cap and 1 h delay still apply. | **Open, M3 prerequisite**: configure `caller_id` as a platform-injected variable (ElevenLabs `system__caller_id` from Twilio), never LLM-filled, and verify Twilio signatures if calls are relayed. Tracked in section 8 |
| LLM picks the amount or recipient | Two-step send: confirm takes neither; schemas are `.strict()`; wallets come only from `contacts`; ambiguous nicknames return `ambiguous_contact`. | Tested |
| LLM bad inputs | Amounts parsed by a strict regex into BigInt (no floats, no exponent, 6 decimals, ceiling 1,000,000). Invalid phones become `unknown_caller`. Unknown tools are rejected. | Tested |
| Double send | Atomic `pending -> submitting` claim; signature persisted before send; rebuild only after blockhash expiry + signature not found, conditional on the old signature. | Tested with fakes, shown on devnet |
| Concurrent PIN attempts | Per-user lock plus an atomic SQL counter. | Tested (3 parallel wrong PINs give 2x `wrong_pin`, 1x `locked`) |
| Cross-caller intent | Intent bound to `user_id`; another caller gets `intent_not_found` and the intent stays pending. | Tested |
| Secrets and PII in logs | No request bodies logged; pino redacts `pin`, `phone`, `caller_id`, `authorization`, `x-dialo-secret`, `secret`, `e164` at top level, one level down and in headers; tool logs carry an 8-hex vault-hash prefix only. | Tested; devnet run log scanned |
| Secret comparison | `x-dialo-secret` hashed then `timingSafeEqual`, so it is length independent. PIN hashes compared with `timingSafeEqual`. | Tested |
| PIN storage | `scrypt(HMAC(pepper, pin), 16-byte salt)`; no PIN on chain (only the verdict via `report_pin`). | Tested |
| DB exposure | RLS on every table; anon can only read `feed_events` (no phone, PIN data or full wallets). Functions locked to `service_role`, with `search_path = ''`. | Verified live with `has_*_privilege` and the advisor |
| Operator key | Loaded once from env, never logged, env buffer zeroed after the Keypair is built. `/healthz` shows only RPC status, SOL balance and the low_balance flag. | Done |
| Admin key | Never readable by the server process (not in its env schema). Used only by the two local scripts. | Deviation 1 |
| Operator fee burn | With `DEMO_SHOW_REJECTIONS=true`, rejected sends still cost fees, so a spoofer could drain SOL slowly. Bounded by 10 calls/min/vault; `low_balance` alarm at 0.5 SOL; `network_busy` when the fee payer is short. | Accepted for the demo; set `false` outside recordings |
| Off-chain cap | Not enforced off chain, by requirement; the program is the single source of truth (shown by the devnet CapExceeded). | By design |
| Clock skew | Window and pending countdowns use cluster block time, not the server clock. | Done |
| Chain read failures | All RPC reads become `ChainError`, then `network_busy`, so an RPC outage is not a 500 that the agent reads as "sent". | Done |

## 8. Verdict: **GO for M3**

All acceptance criteria are met with real output: typecheck, lint, 57 tests and build pass; the devnet golden path is green, including the visible CapExceeded failure, a pending recipient, three wrong PINs ending in an on-chain freeze, and an idempotent repeat confirm; `/healthz` works on a local server.

**Condition carried into M3:** `caller_id` must come from telephony metadata injected by the platform, never from the LLM (self-review row 1). Until then, any caller who can speak a phone number to the agent can freeze that number's wallet.
