import type { Metadata, Viewport } from "next";
import { DM_Sans, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

const dmSans = DM_Sans({ variable: "--font-dm", subsets: ["latin"], display: "swap" });
const serif = Instrument_Serif({ variable: "--font-serif", subsets: ["latin"], weight: "400", style: "italic", display: "swap", preload: false });
const mono = Geist_Mono({ variable: "--font-mono-geist", subsets: ["latin"], display: "swap", preload: false });

const description =
  "Dialo is a voice wallet demo on Solana devnet: call, confirm with a keypad PIN, and move test USDC under limits a Solana program enforces.";

export const metadata: Metadata = {
  metadataBase: new URL("https://dialo-web-rho.vercel.app"),
  title: "Dialo: a wallet you can call",
  description,
  openGraph: {
    title: "Dialo: a wallet you can call",
    description,
    url: "/",
    siteName: "Dialo",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "Dialo: a wallet you can call", description },
};

export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${dmSans.variable} ${serif.variable} ${mono.variable} antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
