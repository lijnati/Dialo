# M4b report: landing page with the live dashboard, and the Dialo brand

Date: 28 Nov 2026. URL: **https://dialo-web-rho.vercel.app** (Vercel project `dialo-web`).

**Verdict: GO WITH CHANGES** as the submission link. The page is accurate, accessible and deployed. Two items did not
meet the bar:

- **Mobile Lighthouse Performance: median 80** (target 90).
- **The live-update check was not confirmed** in this milestone (section 5).

## 1. What changed

| File | Change |
|---|---|
| `brand/dialo-mark.png` | new: 512 px, rendered from `dialo-mark.svg` (the brief listed it as provided; it was not, so it was rendered from the SVG, geometry unchanged) |
| `web/public/brand/*` | copies of the 4 SVGs and the PNG, unchanged |
| `web/app/icon.svg` | favicon = `dialo-mark.svg` (old `favicon.ico` removed) |
| `web/app/apple-icon.png` | 180 px, rendered from `dialo-mark.svg` |
| `web/app/opengraph-image.tsx` | 1200x630, `#070A14`, dark lockup, "A wallet you can call.", "Solana devnet demo" label (saved as `docs/m4b/opengraph-image.png`) |
| `web/app/layout.tsx` | metadata (title, accurate description, `openGraph`, `twitter: summary_large_image`), `viewport.themeColor` (Next 16 moved it out of `metadata`), Geist + Geist Mono via `next/font` with `display: swap` |
| `web/app/page.tsx` | the landing page: skip link, nav, hero, how it works, live, safety, what is real, footer |
| `web/components/landing/client.tsx` | client islands: sticky nav state, scroll reveal (IntersectionObserver), illustrative call card, lazy live dashboard with skeleton |
| `web/components/landing/links.ts` | public links: only valid https URLs and full signatures become links; anything unset or malformed hides its link |
| `web/app/globals.css` | dark tokens and the restyled dashboard classes |
| `web/components/Dashboard.tsx` | **presentation only**: page chrome (title, badge, footer facts) moved to the landing page; headings became h3/h4 under the section's h2; the "Live" pill gets the pulsing mint dot; the balance uses Geist Mono |
| `web/next.config.ts` | removed the scaffold's experimental `cacheComponents` and `partialPrefetching` (section 3) |
| `web/test/unit/links.test.ts` | new: 3 tests (no placeholder links, no short or fake signatures, https only) |
| `web/test/scan/bundle-secrets.test.ts` | extended: also fails if the server's private `SOLANA_RPC_URL` value (its Helius key) appears in the bundle |
| `docs/BRAND.md`, `docs/m4b/*` | brand guide, screenshots |

**Reused unchanged:** `web/lib/*` (config, chain, format, supabase, vault) and `web/components/hooks.ts`, so the data
logic is identical: read only, devnet and Supabase anon.

No existing test was changed. The tests that check strings ("Added by the service", "owner or admin unfreezes") still
pass because the copy did not change.

## 2. Checks (real output, final code)

```
$ next typegen && tsc --noEmit
✓ Types generated successfully
$ eslint .
 ✓ test/unit/no-write.test.ts (8 tests)
 ✓ test/unit/links.test.ts (3 tests)
 ✓ test/unit/format.test.ts (23 tests)
 ✓ test/unit/feed-query.test.ts (4 tests)
 ✓ test/unit/vault.test.ts (3 tests)
 Test Files  5 passed (5)
      Tests  41 passed (41)
✓ Compiled successfully in 9.1s
┌ ○ /
├ ○ /_not-found
├ ○ /apple-icon.png
├ ○ /icon.svg
└ ○ /opengraph-image
 ✓ test/scan/bundle-secrets.test.ts (3 tests)       (runs inside pnpm build)
```

ESLint found one real issue during the work (synchronous setState in the call card's effect). It was fixed by
starting the loop from its rest beat.

## 3. Lighthouse

Run locally against production with `lighthouse@12`. Results swung widely on this machine (one mobile run went from
54 to 95 on an identical page). Google's PageSpeed API was over its shared keyless daily quota, so the final numbers
are **5 runs per profile, median and range**:

| Profile | Performance | Accessibility | Best Practices | SEO |
|---|---|---|---|---|
| Mobile | **80** (97, 80, 84, 77, 80) | 100 (all 5) | 100 (all 5) | 100 (all 5) |
| Desktop | **93** (85, 89, 93, 97, 95) | 100 (all 5) | 100 (all 5) | 100 (all 5) |

Mobile medians: LCP 1.6 to 2.8 s, total blocking time 126 to 1,025 ms, CLS 0.

Fixes made along the way:

1. **The dashboard no longer loads with the page.** The first build loaded the Solana and Supabase client chunk (152 KB
   + 72 KB transferred) right after hydration (mobile TBT 1,180 ms, Performance 74). It is now a separate chunk that
   mounts only when the live section is within about one screen of the viewport. A skeleton renders first.
2. **Removed the experimental Next features** the scaffold enabled (`cacheComponents`, `partialPrefetching`). The page
   now ships 140 KB of JavaScript in total.
3. **Accessibility 96 → 100:** the skeleton's `aria-label` sat on a plain div; it now has `role="status"`.

What still holds mobile below 90: the largest remaining script is React DOM itself (230 KB raw, 72 KB transferred). Its
hydration is the long task under the 4x CPU throttle. No code of ours remains on that path. **Not done:** cutting
hydration further (for example CSS-only scroll reveals). Not measured on Google's servers.

## 4. Screenshots, contrast, accessibility

Screenshots in `docs/m4b/` (local production build, demo vault data, public devnet RPC):

- `desktop-01-hero.png`, `desktop-how.png`, `desktop-live.png`, `desktop-safety.png`, `desktop-real.png`,
  `desktop-footer.png`, `desktop-full.png` (1440 px)
- `mobile-01-hero.png`, `mobile-how.png`, `mobile-live.png`, `mobile-safety.png`, `mobile-full.png` (390 px)
- `opengraph-image.png` (fetched from production)

**Contrast (WCAG):** every text color against every background used, including the tinted rows, computed by script.
All pairs pass AA. **Lowest used pair: danger red on the CapExceeded row's tint, 5.50:1.** Muted text on the page
background is 7.82:1; the primary button is 12.32:1.

**Accessibility walk:**

- **Keyboard:** 19 tab stops in reading order. Every focus ring is a visible 2 px mint outline. The first Tab shows
  "Skip to content" at the top, and Enter moves focus to `main`.
- **Reduced motion:** with `prefers-reduced-motion: reduce`, all 5 call-card lines show at once and no section stays
  hidden. Animations and smooth scroll are off in CSS.
- **390 px:** no horizontal scroll (`scrollWidth` 390). Links and buttons under 44 px tall were found and fixed with
  CSS (explorer links, Copy buttons, logo link).
- **Mobile nav:** at under 768 px only the logo and the badge show; the section links are hidden, not collapsed into a
  menu.
- Lighthouse Accessibility 100 in all 10 runs.

**Console:** 0 errors and 0 warnings on the local production build at 1440 px with Realtime connected.

## 5. Live update check: **not confirmed in M4b**

- `GOLDEN_PHONE=+12015550191 pnpm golden-path` passed (`== GOLDEN PATH OK ==`). It wrote feed rows 181 to 185
  (send, CapExceeded, recipient added, RecipientNotActive, locked) at 17:25:52 to 17:26:08 UTC.
- A local production build watching that vault (`6CMA…PFkX`) had Realtime **live**, but **rendered none of the rows**.
- The local build has to use the public devnet RPC, because the dashboard's Helius key is restricted to the production
  origin and refuses `localhost`. The public RPC rate-limited this machine (183 console errors, 429s), so the
  dashboard never got the vault's signatures. It attributes rows by signature, so it rendered none.
- The data logic is unchanged from M4 and M5, where live updates were measured (0.3 to 1.3 s after the server's
  insert), but **this was not re-observed after the restyle**.
- To close it: add `localhost:3100` to the web key's allowed origins at Helius for testing, or watch the production
  page during the recording's test call.

## 6. Env vars and deployment

New public variables on `dialo-web` (production and preview), names only:

- `NEXT_PUBLIC_REPO_URL`
- `NEXT_PUBLIC_PROOF_CAP_TX`
- `NEXT_PUBLIC_PROOF_PENDING_TX`
- `NEXT_PUBLIC_PROOF_FREEZE_TX`

**`NEXT_PUBLIC_VIDEO_URL` is unset**, so the "Watch the 2-minute demo" button is hidden and "See it live" is the
primary button.

The three proof signatures are full signatures from earlier reports:

- CapExceeded from the M3 live call;
- RecipientNotActive from M4;
- the freeze after 3 wrong PINs from M4.

Verified in the production HTML.

Deployed: https://dialo-web-rho.vercel.app. `/`, `/opengraph-image`, `/icon.svg`, `/apple-icon.png` and the brand files
all return 200. The page has `og:image`, `twitter:card summary_large_image` and the accurate description.

## 7. Deviations and known limitations

1. Mobile Performance median 80 is below the 90 target (section 3).
2. The live-update check was not confirmed after the restyle (section 5).
3. `dialo-mark.png` was not provided, so it was rendered from the SVG.
4. Production smoke-tested with curl only. The 1440 and 390 px screenshots, keyboard walk, reduced-motion check and
   console check ran against a local production build. That build used the public devnet RPC, because the
   origin-restricted Helius key refuses `localhost`.
5. ~~The GitHub link points at a private repository~~ **Update 28 Nov: the repository is now public** (anonymous fetch 200). The link hides if
   `NEXT_PUBLIC_REPO_URL` is unset.
6. The live dashboard mounts only when scrolled near. Someone who never scrolls to it makes no RPC calls (intended).
7. The hero call card shows "Your balance is 100 test USDC." as illustrative copy, labeled "Example call. The live data
   is below."
8. The mobile nav hides the section links instead of offering a menu.

## 8. Self-review

**Claims vs evidence:**

- **Hero:** "A Solana program, not our server, enforces your limits": true. Cap, delay and freeze are program checks
  (invariants 2 to 4).
- **How it works, step 2:** "The server reads back the stored amount and name first, so the voice agent cannot change
  them": true. `confirm_send` takes only the intent id and PIN.
- **Trust line:** "Only the Solana program moves money": true. The vault's token account has no private key (invariant
  6), though the operator key does request transfers.
- **Freeze card:** "Ask Dialo to freeze your wallet, no PIN needed": true (`freeze_wallet` tool). The proof link is the
  lockout freeze, and it is labeled "after 3 wrong PINs", not a voice freeze.
- **What is real:** "A real phone call through ElevenLabs and Twilio": true, M3. The page does not claim the new
  outbound agent has been tested.
- **Overstated:** none found. The weakest claim is "Built for the Dev3pack Global Hackathon": factual, but the event
  rules are unconfirmed (M6).

**Private data:** none exposed. Only public values ship. The bundle scan now also checks the server's Helius URL. The
live section is unchanged: shortened addresses, no phone or PIN data.

**Weakest section visually:** "How it works". Its flow strip of plain pills is functional but plain next to the hero
and the live section.

## 9. Verdict: **GO WITH CHANGES** to use this page as the submission link

Use it. Before submitting:

- Make the repo public, or unset `NEXT_PUBLIC_REPO_URL` so the GitHub links hide.
- Set `NEXT_PUBLIC_VIDEO_URL` once the video exists, and redeploy.
- Watch the live section update during the recording's test call. That also closes section 5.

**Single biggest risk:** the live section is unverified after the restyle. If it fails to update on camera, it
undercuts the demo's centerpiece.
