# M4c report: Pixel Meadow redesign of the landing page and dashboard

Date: 29 Nov 2026. Branch: `redesign-pixel-meadow` (not committed, not merged). Preview:
`https://dialo-ckrwcqy3i-satoshi-bfb4.vercel.app` (Vercel login required; production
`https://dialo-web-rho.vercel.app` is unchanged).

**Verdict: NO-GO to promote as is.** The page looks right, and lint, typecheck and unit tests pass. But the Lighthouse,
failure-state and real-event checks were not completed on the final code (section 7). Run them on the preview first.

## 1. What changed

| File | Change |
|---|---|
| `web/app/page.tsx` | new landing page: frosted pill nav, highland hero with call card and phone sprite, proof strip, how it works (3 step cards), live, "the program says no", what is real, FAQ (7, including "What is Dialo?", added after submission), closing band, footer |
| `web/app/live/page.tsx` | new full-screen `/live` route: same `LiveDashboard`, small lockup, devnet pill |
| `web/app/globals.css` | Pixel Meadow tokens plus `--danger`, `--danger-surface`, `--live`, `--pending` (`--pending-ink`); all section and dashboard styles |
| `web/app/layout.tsx` | DM Sans, Instrument Serif italic and Geist Mono via `next/font` (`display: swap`; serif and mono not preloaded); light theme color |
| `web/app/apple-icon.png` | 180 px, regenerated from `brand/dialo-mark.png` |
| `web/components/PixelScene.tsx` | typed client scene: SSR renders a gradient fallback only, paints in a Web Worker after idle, reserved size (no layout shift), desktop-only parallax, pauses off screen, static under reduced motion |
| `web/components/pixel/engine.ts`, `scene.worker.ts` | TypeScript port of the skill's `pixel-scene.js` (presets `highland` and `meadow`), plus a `textSafe` option that keeps clouds out from behind centered copy |
| `web/components/pixel/PixelArt.tsx` | inline-SVG sprites (`crispEdges`): an original ringing telephone; 8x8 check, shield, hourglass, snowflake, cross icons; the skill's bee and butterfly |
| `web/components/pixel/segments.ts` | `filledSegments()` for the pixel meter: rounds down, never shows more spent than the chain says |
| `web/components/BrandIcons.tsx` | official GitHub and Solana marks (Simple Icons, CC0; Solana in its brand gradient) |
| `web/components/Dashboard.tsx` | presentation only: Wallet and Activity tabs below 1024 px (arrow keys), 20-segment meter with `aria-valuetext`, pixel icons with labels on feed rows, new card styling |
| `web/components/landing/client.tsx` | call card restyled; unused `NavShell` removed |
| `web/test/unit/segments.test.ts` | new: 4 tests for the meter rounding |
| `web/scripts/contrast.py` | contrast check for every token pair |
| `docs/BRAND.md` | tokens, extensions, logo use, pixel-art rules |

**Reused unchanged:** `web/lib/*` and `web/components/hooks.ts` (data layer: devnet and Supabase anon, read only).
`programs/`, `idl/`, `tests/`, `server/`, `voice/` untouched. No existing test was edited.

**Skill parts used:** Paper mode, tokens, product template structure (pill nav, inset hero, proof strip, pastel step
cards, art card, FAQ with `<details>`, closing band, footer), scene presets `highland` (hero) and `meadow` (closing band),
critter sprites, reveal motion. **Not used:** pricing calculator and waitlist form (Dialo has neither), tabs with a
product mock (replaced by the real dashboard), pollen motes (a constant animation loop for little gain), and a scene
inside the art card (a cream panel instead, so no pixel art sits behind proof data).

**Your follow-up requests (29 Nov):** hero switched from dusk to the golden-hour `highland` scene; headline is now
"A stablecoin wallet you can *call.* Its limits live on Solana." with a "Built on Solana · devnet demo" tag; official
GitHub and Solana marks added.

## 2. Checks (real output, final code)

```
$ npx tsc --noEmit            → no errors
$ npx eslint .                → exit 0, no problems
$ npx vitest run test/unit
 ✓ test/unit/segments.test.ts (4 tests)
 ✓ test/unit/no-write.test.ts (8 tests)
 ✓ test/unit/links.test.ts (3 tests)
 ✓ test/unit/format.test.ts (23 tests)
 ✓ test/unit/feed-query.test.ts (4 tests)
 ✓ test/unit/vault.test.ts (3 tests)      (includes the IDL drift test)
 Test Files  6 passed (6)
      Tests  45 passed (45)
```

**Build and bundle scan:** passed on every build during the work (`bundle-secrets.test.ts`, 3 tests). The last passing
build was one revision before the final code; the only later changes are removing the unused `dusk` preset and docs.
**The final build and scan were skipped at your request.** Vercel built the preview from the final code.

No new env value pattern was added, so the scan needed no extension.

## 3. Lighthouse

Measured locally against production builds, `lighthouse@12`. **Not measured on the final highland hero.** Results on
this machine swung widely (one mobile run: TBT 557 ms, the next 9.6 s on the same build), partly because leftover
headless Chrome processes were running; those were stopped mid-way. PageSpeed cannot reach the preview (Vercel login).

| Page, profile | Build | Performance | A11y | Best practices | SEO |
|---|---|---|---|---|---|
| `/` mobile | dusk hero, worker paint | 74, 81, 58 | 100 | 100 | 100 |
| `/` desktop | dusk hero, main-thread paint | 98 | 100 | 100 | 100 |
| `/live` mobile | dusk hero, main-thread paint | 51 | 99 | 100 | 100 |
| `/live` desktop | dusk hero, main-thread paint | 56 | 98 | 100 | 100 |

CLS was 0.000 in every run. **Mobile Performance is below the 90 target** and `/live` is below it on both profiles.

Fixes made: scene painting moved to a Web Worker (it was a multi-second main-thread task under 4x throttle); serif and
mono fonts no longer preloaded; `/live` got a visible heading so LCP does not wait for the balance. Remaining causes
seen in traces: React hydration and the Solana/Supabase client chunk on `/live`, and mobile LCP render delay (2.5 s)
on the hero headline. **Not done:** re-measuring after these fixes.

## 4. Contrast, accessibility, reduced motion

**Token pairs** (`python web/scripts/contrast.py`, 30 pairs): all AA. **Lowest: 5.25:1**, `--live` on mint (Active
pill, Live chip). Danger on its surface 5.75:1; ink on the frosted nav 8.72:1 over the darkest sky.

**White text on the pixel scenes**, measured by hiding the text, screenshotting its own bounding box and comparing white
with the 95th-percentile brightest pixel (text-shadow ignored, so a lower bound):

| Text | 1440 px | 390 px |
|---|---|---|
| hero headline (large) | 5.36:1 | 7.78:1 |
| hero lede | 5.35:1 | 4.65:1 |
| hero tag | 10.49:1 | 11.52:1 |
| closing headline (large) | 7.78:1 | 7.43:1 |
| closing line | 4.82:1 | 5.37:1 |

Lowest: **4.65:1**, the hero lede at 390 px. Isolated single pixels (sun glints, flowers) are brighter, and the
text-shadow covers them.

**Accessibility walk, reduced motion, keyboard:** the scripts were written, but **not run on the final code**. Built in:
skip link, visible focus ring on every control, tabs with arrow keys, labeled feed icons, reduced motion turns off
parallax, critters, reveals and the call-card loop (the feed highlight stays as a color flash).

## 5. Screenshots, real event

`docs/m4c/`: `home-1440.png`, `home-390.png`, `live-1440.png`, `live-390.png` (highland hero, local build using the public
devnet RPC). 0 console errors and no horizontal scroll at 1440 and 390 px on `/` and `/live`. These frames predate one
fix: a stray 1 px white frame around the phone sprite (a clash with Tailwind's `ring` utility, now renamed).

**Real-event timing: not measured.** The plan (a fresh fictional test vault watched on `/live` while
`pnpm golden-path` runs) needs a local build, which was skipped. The data layer is unchanged from M4 and M5, where rows
appeared 0.3 to 1.3 s after the server's insert.

**Failure states (Supabase blocked, offline, vault missing): not re-checked** in the new design.

## 6. Env vars, branch, preview

- No new variables. Existing public ones only (`NEXT_PUBLIC_*`, values not printed).
- The preview was built with `--build-env NEXT_PUBLIC_SOLANA_RPC_URL=<public devnet RPC>`, because the Helius web key
  only allows the production origin. Expect rate limits on the preview's live section.
- Branch `redesign-pixel-meadow`, uncommitted. Preview `https://dialo-ckrwcqy3i-satoshi-bfb4.vercel.app`. Not promoted.

## 7. Deviations and what was cut

1. Lighthouse not re-run on the final hero, and mobile below 90 when last measured (section 3).
2. Real-event timing, failure states, keyboard walk and reduced-motion script not run (sections 4, 5).
3. Final local build and bundle scan skipped at your request.
4. Mobile nav hides its links (no menu), as in M4b.
5. Proof strip shows program and server test counts from `docs/M6-REPORT.md` (46 and 94); web tests are not listed.

## 8. Self-review

- **Claims vs evidence.** "Its limits live on Solana": the cap, the recipient wait and the freeze are program checks.
  "The server passed it on. The program refused it with CapExceeded": the M3 call's failed transaction. The FAQ names the
  weak spots from `SECURITY.md`: PIN digits in the agent platform's tool-call records for 3 days, the team-held upgrade
  key, the 2x cap worst case. **Weakest claim:** "Can I call it from any phone? That is the design", since only enrolled
  numbers on a Twilio trial work today, and the answer says so.
- **Private data:** none. Same feed fields as M4; shortened wallets; no phone or PIN data.
- **Does pixel art make a security product look less serious?** It could, so it is kept to the hero, the closing band and
  small icons. The dashboard, the numbers and every proof sit on plain white, in a normal font. The danger red is
  reserved for a blocked transaction and the frozen state.
- **Weakest section:** "How it works". The step art is a single large pixel icon per card, plainer than the hero.

## 9. Verdict: NO-GO until the checks run

**Single biggest risk:** mobile performance and the live update on the new page are unverified. To close: open the
preview, run PageSpeed or Lighthouse on it once its login is bypassed (or after promoting to a test alias), and watch a
golden-path run update `/live`.

## Appendix: call video

- **Submitted video:** `docs/m4c/dialo-demo-final.mp4`, uploaded as https://youtu.be/fvQaSvxsBVE. 1:42, 1920x1080,
  30 fps, AAC audio, 22 MB. It is the M3 live call (`dialo-talk.aac`) **edited for length**:
  - Cut: the repeated "Abebe, Chaltu" menu loop (85.5 to 118.6 s of the recording, about 33 s).
  - Shortened: pauses over 2 s, down to 0.8 s (1.6 s while the PIN is typed).
  - The 145 s recording became 89 s. The call clock in the video shows the real call time, so the jumps are visible.
    The footer reads "Real call recorded 28 Nov 2026. The PIN is hidden." It does not mention the edit; the YouTube
    description does ("Edited for length").
  - Audio: dynamic normalization lifts the quieter agent voice (a quiet agent line went from -33.9 to -15.3 dB; whole
    video mean -15.6 dB, peak -0.3 dB).
- **Earlier exports:** `dialo-real-call.mp4` (same cut, original levels, footer mentioned the edit),
  `dialo-real-call-louder.mp4` (louder, old footer) and `dialo-real-call-full.mp4` (uncut, 2:38).
- **Captions:** from the ElevenLabs transcript (PIN redacted). The transcript timestamps drift 3 to 5 s from the
  recording, so each line was placed on its own speech block (your voice is the loud track).
- **Side panel:** what happened on chain, with signatures from `docs/M3-REPORT.md`.
- **Audio:** your recording, plus a quiet synthesized pad.
- **Contact sheet:** `call-video-sheet.png`.
- **How it was made:** with the product-film skill, exported in 15 s chunks because a single long capture stalled
  twice. ffmpeg came from `ffmpeg-static` in a scratch folder.
- The videos are not in git (`docs/m4c/*.mp4` is ignored). `NEXT_PUBLIC_VIDEO_URL` is set to the YouTube link in
  production and preview.
