import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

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

export const viewport: Viewport = { themeColor: "#070A14", colorScheme: "dark" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
