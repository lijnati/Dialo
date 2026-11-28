# M4 report: one-screen live dashboard

**Live URL:** https://dialo-web-rho.vercel.app (Vercel project `dialo-web`, team scope as `dialo`). It returned HTTP 200 without a login. In a real browser it showed Realtime "Live" and the demo vault, with no console messages.

**Verdict: GO for M5.** The biggest risk is the shared public devnet RPC (429s, see section 6).

## 1. What was built

A Next.js 16 App Router app in `web/`: TypeScript strict, Tailwind 4, its own pnpm package. It has one route (`/`), one client component, and no login or settings. The page is read-only.

| File | Role |
|---|---|
| `web/lib/format.ts` | Pure helpers: amounts from base units with BigInt (no floats), cap meter with window reset, countdown, recipient state, relative time, the single IDL error → plain words table, feed row → feed item, signature resolution, vault attribution |
| `web/lib/vault.ts` | Decodes the Vault account. Layout and discriminator come from `web/idl/dialo.json`. |
| `web/lib/chain.ts` | Devnet reads: vault account, token balance (`getParsedTokenAccountsByOwner`), and the vault's last 100 signatures |
| `web/lib/supabase.ts` | Anon client; `select` from `feed_events` only |
| `web/lib/config.ts` | Literal `NEXT_PUBLIC_*` reads. It refuses an RPC URL containing "mainnet". |
| `web/components/hooks.ts` | `useNow` (1 s tick), `useChain`, `useFeed` |
| `web/components/Dashboard.tsx` | Header, wallet card, feed, footer |
| `web/idl/dialo.json`, `dialo.ts` | Byte-identical copies of `idl/`. A test fails if they drift; `pnpm sync-idl` recopies them. |
| `web/test/unit/*` | 34 unit, decoder and no-write tests |
| `web/test/scan/bundle-secrets.test.ts` | Bundle secret scan; runs as part of `pnpm build` |
| `.env.example` | New web section with public values only |
| `docs/m4/*` | Screenshots |

No migration was added. Nothing under `programs/`, `idl/`, `tests/`, `server/` or `voice/` changed (`git status`: only `.env.example`, `docs/`, `web/`).

### Data flow

```
devnet RPC ──(every 4 s, on each new feed row, on vault account change via websocket)──▶ useChain
   getAccountInfo(vault) → decodeVault → owner, cap, spent, window, frozen, recipients, pinLocked (binary)
   getParsedTokenAccountsByOwner(vault, mint) → balance (base units, BigInt)
   getSignaturesForAddress(vault, 100) → set of the vault's own signatures (fetched separately, immediately on events)

Supabase feed_events ──(latest 30 on load; Realtime INSERT; 3 s polling fallback)──▶ useFeed
                                    │
                   vaultFeed(rows, signatures, vault) → newest-first items with explorer links
```

**Filtering by vault (no migration).** `feed_events` has no vault column. The server cannot fill one without a server change, and a DB trigger cannot derive the vault. So the page attributes each row by evidence:

- a row belongs to the demo vault if its signature is in `getSignaturesForAddress(vault)`;
- `locked` / `freeze` rows also match when their label contains the vault's short address (`2hzH…U5rC`);
- rows with no provable link to the vault are not shown. That includes rejections written with preflight on, which carry no signature.

**Explorer links.** `feed_events.signature` already holds the full signature (checked: lengths 87–88). The link is built only from a signature that is also in the vault's own on-chain history. A short prefix is resolved against that set. Anything unresolved gets no link.

**IDL use.** The browser does not bundle Anchor. `decodeVault` reads the layout and discriminator from the committed IDL. The test `vault.test.ts` decodes real devnet bytes of the demo vault with both `decodeVault` and `@anchor-lang/core`'s `BorshAccountsCoder(idl)`, and checks every field is equal.

## 2. Check output (web/, final run)

```
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
$ eslint .
$ vitest run test/unit
 ✓ test/unit/no-write.test.ts (8 tests)
 ✓ test/unit/format.test.ts (23 tests)
 ✓ test/unit/vault.test.ts (3 tests)
 Test Files  3 passed (3)
      Tests  34 passed (34)
$ next build && vitest run test/scan
✓ Compiled successfully in 7.7s
✓ Generating static pages using 5 workers (4/4)
 ✓ test/scan/bundle-secrets.test.ts (3 tests)
   ✓ built bundle has no server secrets > checks names and local server values
 Test Files  1 passed (1)
      Tests  3 passed (3)
```

The same scan ran in the Vercel build:

```
09:15:13.350Z  ✓ test/scan/bundle-secrets.test.ts (3 tests) 85ms
09:15:13.377Z  Tests  3 passed (3)
```

**Secret scan.** It walks `.next/` and fails on:

- the names `SUPABASE_SERVICE_ROLE_KEY`, `OPERATOR_SECRET_KEY`, `TOOL_SECRET`, `PHONE_HMAC_KEY`, `PIN_PEPPER` and `ADMIN_KEYPAIR`;
- a service-role JWT payload (base64 of `"role":"service_role"`);
- an `sb_secret_…` key body;
- locally, the actual values of the server secrets read from `server/.env`. That file is not present on Vercel, so the build there checks names and shapes only.

The scan was proven to fire. Its first version also listed the bare word `service_role` and failed on a supabase-js doc comment, so it was narrowed to the JWT payload shape.

**No-write rule** (`no-write.test.ts`). It scans `app/`, `components/` and `lib/` and fails on:

- a wallet adapter, `Keypair` or `sign*`;
- `sendTransaction`, `sendRawTransaction`, `sendAndConfirm*` or `requestAirdrop`;
- `.insert(`, `.update(`, `.upsert(`, `.delete(` or `.rpc(`;
- server secret names.

A self-test confirms the patterns catch a violation.

## 3. Screenshots and event-to-screen delay

Screenshots in `docs/m4/`:

- `desktop-1440.jpg`: local production build, real demo vault, 1440 px
- `mobile-390.jpg`: 390 px. No horizontal scroll: `scrollWidth` 390 = `clientWidth` 390.
- `production-1440.jpg`: the deployed URL
- `empty-vault-not-found.jpg`: a not-yet-created vault, showing "Vault not found on devnet" and "Waiting for the first call"
- `supabase-blocked.png`, `offline-reconnecting.png`: see section 4

### How the delay was measured

1. Two real `pnpm golden-path` runs on devnet, each with a fresh `GOLDEN_PHONE`. Both ended `== GOLDEN PATH OK ==`.
2. A local production build of the page was pointed at that number's vault address, computed before the run.
3. A `MutationObserver` in the page recorded when each feed row and wallet-state change first rendered.
4. Those times were compared with:
   - the row's `created_at` in Supabase (the server writes it right after it sees confirmation);
   - the transaction's on-chain `blockTime`.
5. The browser machine's clock was **1.46 s behind NTP** (`w32tm /stripchart` against time.windows.com, 4 samples). Every render time below is corrected by +1.46 s.

**Run 1** used the first version of the page. Delay from DB insert to screen was about 2.9 s (send), 1.3 s (CapExceeded), 3.6 s (add_recipient) and 4.7 s (RecipientNotActive), after the clock correction.

The cause: a new row waited for the full chain refetch (including the slow balance read), and for any 4 s poll already in flight. The fix: a new row now fetches only the vault's signatures, immediately. A websocket `onAccountChange` on the vault was also added for the wallet card.

**Run 2** (final code, vault `8n7hx7Fq…UoTVP`):

| Event | Transaction | blockTime → screen | DB insert → screen |
|---|---|---|---|
| Send 5 test USDC | `YnDpFTqc…qzQz` | 1.9 s | **0.32 s** |
| Rejected, CapExceeded (failed tx, custom 6008) | `1GDi68aX…JTQT` | 2.9 s | **1.27 s** |
| Recipient added (pending) | `3Ko62USx…toiZb` | 2.6 s | **1.02 s** |
| Rejected, RecipientNotActive (custom 6004) | `5XhRNjMw…PFRe` | 2.6 s | 0.61 s |
| Locked row (no tx) | – | – | 0.28 s |
| Frozen banner + Locked badge (freeze tx) | `2kWZHXbw…JEw9` | 2.7 s | – |
| Back to Active (admin unfreeze, no feed row) | `5KMwfx7t…D3Tf` | 4.1 s | – |

How to read this:

- **From the server's insert, every feed event reached the screen in under 2 s (0.3–1.3 s).**
- **From block time, only the send is at or under 2 s.** The others took 2.6–2.9 s.
- `blockTime` has 1 s resolution and is rounded down, so the true block-to-screen figures are up to 1 s lower than listed.
- Of each figure, 1.6–2.0 s happens before the page is involved: the server polls for confirmation, then inserts the row (`created_at − blockTime`).
- So the "within 2 s of the transaction confirming" target is **met for the page's own part, but not end to end** for rejections and add-recipient. Meeting it end to end needs a server change (writing the feed row sooner), which is outside M4's scope.
- The unfreeze has no feed row. It reached the card through polling; the websocket `onAccountChange` push was not shown to fire in this run.

**Console.** During both golden-path runs, the page logged `429 Too Many Requests` from `api.devnet.solana.com`. web3.js retried each one automatically. In that window the golden-path script itself, the server code it runs, and the page all hit the public RPC from one IP. With nothing else running, these checks logged no messages:

- local production build, 40 s idle: zero errors and zero warnings (Playwright);
- deployed page: no console messages at all (built-in browser).

## 4. Behavior under failure (observed)

| Case | How | Observed |
|---|---|---|
| Supabase down from page load | Playwright aborted every `*.supabase.co` request and closed its websockets | 8.8 s after navigation the feed showed "Live updates paused, retrying" (badge "Paused", mode `paused`). The wallet card kept working from the chain (balance 94, "6 of 20 test USDC today", header "Reading devnet"). Screenshot `supabase-blocked.png`. |
| Supabase back | Unblocked the HTTP requests (the websocket stayed blocked) | Polling recovered and rows appeared within 1.9 s (mode `polling`, paused message gone) |
| Whole network offline mid-session | `context.setOffline(true)` | Header "Reconnecting", plus the card notice "Reconnecting. Showing the last data read from devnet." Balance stayed 94 (last good value, not blank or zero) and all 5 feed rows stayed. Back online, it returned to "Reading devnet". Screenshot `offline-reconnecting.png`. |
| Realtime never subscribes | Same blocked-websocket setup | After 5 s it switched to 3 s polling (mode `polling`) |
| Vault missing | Page pointed at an uncreated PDA | "Vault not found on devnet". When golden-path then created the vault, the card filled in by itself. |

The prompt said to block the host in devtools. Playwright's `page.route` / `routeWebSocket` was used instead, as a scripted equivalent.

## 5. Deviations from the prompt

1. **No `vault` column and no migration.** Rows are attributed by on-chain signature membership, plus the short address for `locked`/`freeze` rows (section 1). Consequence: rejections written with preflight on (`DEMO_SHOW_REJECTIONS=false`) carry no signature, so the page cannot attribute them and does not show them. In the demo setting (`true`) they are shown.
2. **IDL decoding without Anchor in the browser.** The layout comes from the IDL JSON. Equivalence to Anchor's IDL coder is tested on real devnet bytes. The IDL is copied into `web/idl/`, because the Vercel project deploys `web/` alone. A test fails if the copy drifts from `idl/`.
3. **Deploy method.** `vercel deploy --prod` from `web/` (project root is `web/` itself), not a Git integration. Only the six `NEXT_PUBLIC_*` variables are set, on production and preview. There is no server URL and no secret.
4. **`vercel link` wrote a `VERCEL_OIDC_TOKEN` into `web/.env.local`.** It was removed. The file is gitignored and now holds only the six public values.
5. **Extra realtime path.** A websocket `onAccountChange` on the vault was added, on top of the 4 s poll.
6. **The end-to-end 2 s target is not met for every event** (section 3). The page's own share is under 2 s; the server's confirm-then-insert step is the larger part.
7. **Measurement setup.** The golden-path measurement used a local production build pointed at the golden-path vault, not the deployed page. golden-path always uses a fresh number, so the deployed demo vault does not change during a run.

## 6. Known limitations

- One hardcoded demo vault (`NEXT_PUBLIC_DEMO_VAULT` = `2hzH…U5rC`, the M3 call vault). The page is public and shows that vault's data to anyone.
- Countdown, relative times and the expired-window check use the **browser clock**. A skewed clock (this machine's was 1.46 s off) shifts them. The program uses chain time.
- **Public devnet RPC.** Each viewer makes about 3 requests every 4 s. Under shared load it returns 429s, which web3.js retries, so updates slow down. Fix: a dedicated devnet RPC (for example a domain-restricted key) via `NEXT_PUBLIC_SOLANA_RPC_URL`. Any key in that URL is public.
- Attribution covers the vault's last 100 signatures, so older feed rows drop off. Only the latest 30 rows are shown.
- Initial load took about 6–10 s on public devnet. "Reading devnet…" and "Loading activity…" are shown meanwhile.
- The pending→active flip is covered by unit tests. Live, recipient `DpsL…U9QJ` showed "Waiting 05:13" and later showed "Active", but each reading came from a fresh page load. A flip in place, with the page left open, was **not observed**.
- `Locked` relies on `frozen && failed_pin_count >= 3` from the account. The count itself is never displayed.
- The deployed page shows the CapExceeded rejection from the M3 call because that run had `DEMO_SHOW_REJECTIONS=true`. With it `false`, a live rejection would not appear.

## 7. Self-review

**What a viewer learns in 10 seconds:**

- the balance in test USDC;
- that a send landed on Solana (green row plus explorer link);
- that the program, not the server, blocked an over-limit send (red row "Blocked by the Dialo program: daily limit (CapExceeded)", with the failed transaction on the explorer);
- that the limit meter shows spent against cap, with "Enforced by the Solana program";
- that a new recipient shows a live "Waiting mm:ss" countdown.

**Privacy.** The page shows:

- shortened wallets (4+4);
- amounts;
- IDL error names;
- the vault and program addresses (the only full addresses, behind Copy buttons);
- a binary Locked badge.

It never reads or shows the phone hash, phone numbers, PIN data, nicknames, or a numeric failure count. Supabase access is the anon key, under RLS that allows `select` on `feed_events` only. That was verified in M2 and is unchanged.

**Claims, checked against M1/M3:**

- "The server can only tighten limits": invariant 1, tested in M1.
- "Money moves only to recipients that finished their wait": invariant 2, and the RecipientNotActive rejection is visible.
- "Daily limit is checked by the program, not by us": the CapExceeded failed tx (custom 6008) is on chain.
- "Demo on devnet. The program upgrade key is held by the team": stated as a limit, not hidden.

Two pieces of page wording go slightly further than the program does:

- "Waiting period started. It cannot be paid until the wait ends." This matches the program for recipients the operator adds. Owner-added recipients activate immediately; none of those are added during a call.
- "Frozen on chain. No money can leave until an admin review." The program lets the admin key unfreeze. "Admin review" describes the process, not something the program enforces.

## 8. Verdict: **GO for M5**

The page does its job on devnet, all checks pass, and it is deployed. **Single biggest risk: the public devnet RPC.** Rate limits (429) slow both the server's confirmation and the page during a live demo. M5 should move both to a dedicated devnet RPC endpoint.
