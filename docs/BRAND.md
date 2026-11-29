# Dialo brand

The site uses the **Pixel Meadow** design language (the `pixel-meadow-ui` skill): pixel-art scenes inside rounded
inset frames, calm paper-white sections in deep green ink, pill buttons, DM Sans with one Instrument Serif italic word.
The logo files are unchanged.

## Logo files

The source files are in `brand/` and are copied unchanged to `web/public/brand/`. Do not redraw or edit their geometry.

| File | Use on | Where on the site |
|---|---|---|
| `dialo-lockup-light.svg` | paper, white, and the frosted (84% white) nav pill | hero nav, footer, `/live` header |
| `dialo-lockup-dark.svg` | dark bands only | Open Graph image (dark) |
| `dialo-mark.svg` | any background (it is a self-contained tile) | favicon `web/app/icon.svg`, call card |
| `dialo-mark.png` | anywhere a raster is needed | 512 px; `web/app/apple-icon.png` (180 px) and `favicon.ico` come from it |
| `dialo-glyph.svg` | dark backgrounds, with a light `color` | not used on the site |

- **Clear space:** keep empty space around the mark and the lockup equal to the height of the "d" bowl (the circle of
  the "d"). Nothing else may enter it.
- **Minimum size:** mark 24 px, lockup 96 px wide. (Nav lockup: 112 px. `/live`: 98 px.)

### Do not

- Recolor the signal arcs (mint `#6BF2C4` on the mark and lockups, `#2EDDA6` on the glyph file).
- Stretch, skew or rotate any file. Scale proportionally only.
- Add drop shadows, glows, outlines or gradients to the logo.
- Put the dark lockup on a light background, or the light lockup on a dark one.
- Rebuild the logo from text in a font, or draw it as pixel art.

## Type

| Role | Family | Setting |
|---|---|---|
| Display (hero, closing band) | DM Sans 650 | `max(44px, min(5.4vw, 78px))`, line-height 1.08, tracking -0.04em |
| Accent word (one per headline) | Instrument Serif italic 400 | 1.08em of the headline |
| H2 | DM Sans 600 | `clamp(32px, 3.6vw, 47px)`, tracking -0.035em |
| Body | DM Sans 400 | 15px / 1.6 |
| Money | DM Sans 600 with `font-variant-numeric: tabular-nums` | balance `clamp(48px, 6vw, 72px)` |
| Addresses, countdowns | Geist Mono, tabular | |

Brand marks of others: the GitHub mark and the Solana mark (Solana gradient `#9945FF` to `#14F195`) are the official
shapes from Simple Icons, used only next to their names (nav, proof strip, closing band, footer).

All three fonts are self-hosted through `next/font` with `display: swap`. Money is never set in a pixel font.

## Color tokens

From the skill's `references/tokens.md` (Paper mode):

| Token | Value | Use |
|---|---|---|
| `--paper` | `#f7f9f5` | feed rows, `/live` background |
| `--paper-deep` | `#eaf0e8` | tab track, empty meter segments, Copy buttons |
| `--sheet` | `#fffefa` | call card, light buttons |
| `--ink` | `#183d32` | text (never black) |
| `--ink-soft` | `#53665d` | secondary text |
| `--rule` / `--rule-strong` | `#dce4da` / `#bdcabe` | hairlines |
| `--accent` | `#21634e` | links, filled meter segments, focus ring |
| `--butter` / `--butter-ink` | `#ffe46b` / `#313712` | the one primary button, the new-row highlight |
| `--mint`, `--cream`, `--ice`, `--ice-2` | `#e8f1e5`, `#fcf0c9`, `#e7f0f6`, `#edf5fa` | step cards (always mint, cream, ice), panels |

### Dialo extensions

The skill's pastel palette has no alarm color, and a wallet needs one.

| Token | Value | Derived from | Use, and nothing else |
|---|---|---|---|
| `--danger` | `#b42318` | a clear red that passes AA on white and on its own surface | a transaction the program blocked, the frozen state |
| `--danger-surface` | `#fdeceb` | a tint of `--danger` | background of the blocked row and the frozen notice |
| `--live` | `#1b7048` | the skill's deep green `#21634e`, shifted greener | the live dot, "Active", sent rows |
| `--pending` / `--pending-ink` | `#fff3b8` / `#6e5204` | the skill's butter `#ffe46b` and its status-chip text `#7a5b05` | waiting recipients, "Reconnecting", the devnet pill |

Contrast of every pair is measured in `docs/M4c-REPORT.md` (section 4).

## Shape and motion

- Every interactive surface is a pill (`999px`). Cards 14 px, panels and scene frames 18 px (12 px under 640 px).
- Scene frames are inset 20 px from the page edge (10 px under 640 px). The art never bleeds full width.
- One easing curve: `cubic-bezier(.22, 1, .36, 1)`. Reveals blur in over 1.1 s. Nothing bounces or spins.
- `prefers-reduced-motion: reduce`: no animation, no parallax, the scene is a still frame, the call card shows all lines,
  and a new feed row keeps a color flash with no movement.

## Pixel-art rules applied

1. **Atmosphere only.** Pixel art is in the hero (`highland`, seed 7, golden hour with table mountains and acacias, sky
   stops deepened at the top for text contrast) and the closing band (`meadow`, seed 23, a deeper sky). Both use
   `textSafe`, a Dialo option that keeps clouds out from behind centered copy,
   plus small critters at the scene edges. No pixel art sits behind the wallet, the numbers or the proof transactions.
2. **Stays pixelated, never smoothed.** Scenes paint into a low-res buffer and upscale with
   `image-rendering: pixelated`. Sprites and icons are inline SVG with `shape-rendering: crispEdges`.
3. **Crisp UI on top.** Text, buttons and the dashboard are ordinary vector UI. Fonts are never pixelated.
4. **Original art.** The scene generator (presets `highland` and `meadow` ported to TypeScript) and the bee and butterfly come from the skill (its own procedural art). The
   ringing telephone and the 8x8 icons (check, shield, hourglass, snowflake, cross) were drawn for Dialo on the same
   grid. No sprite or artwork was copied from anywhere else.
5. **Icons carry a label.** Feed icons have an accessible name (`role="img"`, `aria-label`); decorative sprites are
   `aria-hidden`.
6. **Readable on the art.** A shade gradient sits between the scene and the headline; the nav is a frosted pill at 84%
   white, so ink text keeps its contrast whatever is behind it.
