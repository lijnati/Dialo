// Pixel sprites and icons as inline SVG (server-rendered, no JS). Each row string is one pixel row; a character maps
// to a palette color, "." is empty. Horizontal runs merge into one rect.
type Sprite = { rows: string[]; pal: Record<string, string> };

export const SPRITES = {
  // Original Dialo motif: a desk telephone ringing (handset on top, keypad dots, ring waves).
  phone: {
    pal: { k: "#183d32", b: "#ffe46b", d: "#e2b93c", w: "#fffefa", r: "#fffefa" },
    rows: [
      "................",
      ".r..kkkkkkkk..r.",
      "r..kbbbbbbbbk..r",
      "r.kbbkkkkkkbbk.r",
      ".r.kkk....kkk.r.",
      "......kkkk......",
      ".....kbbbbk.....",
      "....kbbbbbbk....",
      "...kbbwbwbwbk...",
      "...kbbbbbbbbk...",
      "..kbbwbwbwbbbk..",
      "..kbbbbbbbbbbk..",
      "..kddddddddddk..",
      "...kkkkkkkkkk...",
    ],
  },
  // From the pixel-meadow-ui skill (pixel-scene.js), used as small critters at the scene edges.
  bee: {
    pal: { k: "#2a2018", y: "#f6c21c", o: "#e0951a", w: "#f2f9ff", b: "#9cc6e8", e: "#ffffff" },
    rows: ["....bb.bb....", "...bwwbwwb...", "...bwwbwwb...", "....bbkbb....", "..kkkkkkkkk..", ".kyykyykyyek.", "kyyykyykyykkk", "kooykooykyok.", ".koykooykok..", "..kkkkkkkk..."],
  },
  butterfly: {
    pal: { k: "#1b2a55", b: "#3d7fe0", l: "#7fb6ff", w: "#e6f2ff" },
    rows: [".kk.......kk.", "kbbk.....kbbk", "kblbk.k.kblbk", "kbwbbkkkbbwbk", "kbbbbkkkbbbbk", ".kbbbbkbbbbk.", "..kkbbkbbkk..", ".kblbkkkblbk.", "kbwbbk.kbbwbk", "kbbbk...kbbbk", ".kkk.....kkk."],
  },
  // 8x8 feed icons, drawn in currentColor.
  check: { pal: { x: "currentColor" }, rows: ["........", ".......x", "......xx", "x....xx.", "xx..xx..", ".xxxx...", "..xx....", "........"] },
  shield: { pal: { x: "currentColor" }, rows: ["xxxxxxxx", "x......x", "x..xx..x", "x.xxxx.x", "x..xx..x", ".x....x.", "..x..x..", "...xx..."] },
  hourglass: { pal: { x: "currentColor" }, rows: ["xxxxxxxx", ".x....x.", "..xxxx..", "...xx...", "...xx...", "..x..x..", ".xxxxxx.", "xxxxxxxx"] },
  cross: { pal: { x: "currentColor" }, rows: ["........", ".xx..xx.", "..xxxx..", "...xx...", "..xxxx..", ".xx..xx.", "........", "........"] },
  snowflake: { pal: { x: "currentColor" }, rows: ["x..x..x.", ".x.x.x..", "..xxx...", "xxxxxxx.", "..xxx...", ".x.x.x..", "x..x..x.", "........"] },
} satisfies Record<string, Sprite>;

export type SpriteName = keyof typeof SPRITES;

export function PixelArt({ name, scale, label, className }: { name: SpriteName; scale: number; label?: string; className?: string }) {
  const s: Sprite = SPRITES[name];
  const w = s.rows[0]!.length,
    h = s.rows.length;
  const rects: React.ReactNode[] = [];
  s.rows.forEach((row, y) => {
    for (let x = 0; x < w; ) {
      const c = row[x]!;
      let e = x + 1;
      while (e < w && row[e] === c) e++;
      if (s.pal[c]) rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={e - x} height={1} fill={s.pal[c]} />);
      x = e;
    }
  });
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={w * scale}
      height={h * scale}
      shapeRendering="crispEdges"
      className={className}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {rects}
    </svg>
  );
}
