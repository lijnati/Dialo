import { readFile } from "fs/promises";
import path from "path";
import { ImageResponse } from "next/og";

export const alt = "Dialo: a wallet you can call. Solana devnet demo.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const svg = await readFile(path.join(process.cwd(), "public/brand/dialo-lockup-dark.svg"));
  const lockup = `data:image/svg+xml;base64,${svg.toString("base64")}`;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#070A14",
          padding: "80px 88px",
          color: "#F4F6FB",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain img */}
        <img src={lockup} width={448} height={128} alt="" />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 84, fontWeight: 600, letterSpacing: "-0.035em", lineHeight: 1.05 }}>
            A wallet you can call.
          </div>
          <div
            style={{
              marginTop: 28,
              display: "flex",
              alignSelf: "flex-start",
              border: "1px solid rgba(255,255,255,0.16)",
              borderRadius: 999,
              padding: "8px 20px",
              fontSize: 26,
              color: "#9AA3B8",
            }}
          >
            Solana devnet demo
          </div>
        </div>
      </div>
    ),
    size
  );
}
