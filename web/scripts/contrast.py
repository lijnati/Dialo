"""WCAG contrast for every text/background pair the M4c design uses. Run: python web/scripts/contrast.py
Alpha overlays are composited first (frosted nav = 84% #fffefa over the darkest and lightest scene pixel)."""


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def over(fg, a, bg):
    return tuple(round(f * a + b * (1 - a)) for f, b in zip(rgb(fg), rgb(bg)))


def lum(c):
    c = rgb(c) if isinstance(c, str) else c
    ch = [v / 255 for v in c]
    ch = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in ch]
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]


def ratio(a, b):
    la, lb = sorted([lum(a), lum(b)], reverse=True)
    return (la + 0.05) / (lb + 0.05)


hexs = lambda t: "#%02x%02x%02x" % t
nav_dark = hexs(over("#fffefa", 0.84, "#1b2740"))  # darkest dusk sky pixel behind the nav
nav_light = hexs(over("#fffefa", 0.84, "#f2c993"))  # lightest dusk pixel
PAIRS = [
    ("ink on white", "#183d32", "#ffffff"),
    ("ink-soft on white", "#53665d", "#ffffff"),
    ("ink-soft on paper", "#53665d", "#f7f9f5"),
    ("ink-soft on mint", "#53665d", "#e8f1e5"),
    ("ink-soft on cream", "#53665d", "#fcf0c9"),
    ("ink-soft on ice", "#53665d", "#e7f0f6"),
    ("ink-soft on ice-2 (live frame)", "#53665d", "#edf5fa"),
    ("ink-soft on paper-deep", "#53665d", "#eaf0e8"),
    ("accent link on white", "#21634e", "#ffffff"),
    ("accent link on ice-2", "#21634e", "#edf5fa"),
    ("accent link on mint", "#21634e", "#e8f1e5"),
    ("accent link on ice", "#21634e", "#e7f0f6"),
    ("accent link on paper", "#21634e", "#f7f9f5"),
    ("butter-ink on butter (primary button)", "#313712", "#ffe46b"),
    ("ink on sheet (secondary button)", "#183d32", "#fffefa"),
    ("white on ink (active tab)", "#ffffff", "#183d32"),
    ("live on white", "#1b7048", "#ffffff"),
    ("live on mint (Active pill, Live chip)", "#1b7048", "#e8f1e5"),
    ("live on paper (sent row kind)", "#1b7048", "#f7f9f5"),
    ("pending-ink on pending (Waiting pill)", "#6e5204", "#fff3b8"),
    ("pending-ink on cream (devnet pill)", "#6e5204", "#fcf0c9"),
    ("pending-ink on pending row #fffbe8", "#6e5204", "#fffbe8"),
    ("danger on white", "#b42318", "#ffffff"),
    ("danger on danger-surface (blocked row, frozen)", "#b42318", "#fdeceb"),
    ("white on danger (blocked row icon)", "#ffffff", "#b42318"),
    ("ink-soft on danger-surface (row time)", "#53665d", "#fdeceb"),
    ("ink on danger-surface (row detail)", "#183d32", "#fdeceb"),
    ("ink on frosted nav over darkest sky", "#183d32", nav_dark),
    ("ink on frosted nav over lightest sky", "#183d32", nav_light),
    ("pending-ink on cream pill in nav", "#6e5204", "#fcf0c9"),
]

if __name__ == "__main__":
    rows = sorted(((ratio(f, b), n) for n, f, b in PAIRS))
    for r, n in rows:
        print(f"{r:5.2f}:1  {'AA ' if r >= 4.5 else 'FAIL'}  {n}")
    print(f"lowest: {rows[0][0]:.2f}:1 ({rows[0][1]})")
