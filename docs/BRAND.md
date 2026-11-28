# Dialo brand

The source files are in `brand/` and are copied unchanged to `web/public/brand/`. Do not redraw or edit their
geometry.

## Files

| File | Use on | Notes |
|---|---|---|
| `dialo-mark.svg` | any background | App mark: the glyph on a dark rounded square. Favicon (`web/app/icon.svg`). |
| `dialo-mark.png` | anywhere a raster is needed | 512 px, rendered from `dialo-mark.svg`. The 180 px Apple icon (`web/app/apple-icon.png`) comes from the same SVG. |
| `dialo-glyph.svg` | dark backgrounds | Glyph without the square. Its main strokes use `currentColor` (default `#F4F6FB`), so set a light color on dark surfaces. |
| `dialo-lockup-dark.svg` | dark backgrounds | Mark plus "dialo" wordmark in light ink. Used in the site nav, the footer and the Open Graph image. |
| `dialo-lockup-light.svg` | light backgrounds | Same lockup with the wordmark in dark ink `#0B1020`. |

## Color tokens

| Token | Value | Use |
|---|---|---|
| Background | `#070A14` | page |
| Surface | `#0E1424` | cards |
| Border | `rgba(255,255,255,0.08)` | 1 px hairlines |
| Text | `#F4F6FB` | body and headings |
| Muted | `#9AA3B8` | secondary text (7.8:1 on the background) |
| Accent mint | `#6BF2C4` | live dot, active states, key numbers, the one primary button, the signal arcs |
| Danger | `#FF6B6B` | only the program rejection (CapExceeded) and the frozen state |
| Mark square | `#151C33` to `#070A14` | the mark's own background, part of the file |

## Clear space and size

- **Clear space:** keep empty space around the mark and the lockup equal to the height of the "d" bowl (the circle of
  the "d"). Nothing else may enter it.
- **Minimum size:** mark 24 px, lockup 96 px wide.

## Do not

- Recolor the signal arcs. They stay mint (`#6BF2C4` on the mark and lockups, `#2EDDA6` on the glyph file).
- Stretch, skew or rotate any file. Scale proportionally only.
- Add drop shadows, glows, outlines or gradients.
- Put the dark lockup on a light background, or the light lockup on a dark one.
- Rebuild the logo from text in a font. Use the files.
