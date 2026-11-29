/* eslint-disable @next/next/no-img-element -- static brand SVG */
import type { Metadata } from "next";
import Link from "next/link";
import { LiveDashboard } from "@/components/landing/client";

export const metadata: Metadata = {
  title: "Dialo live: Solana devnet",
  description: "The Dialo demo vault, live from Solana devnet. Read only: nothing on this page can move money.",
};

// Full-bleed dashboard for recording the video and for a second screen. Same component as the landing page.
export default function LivePage() {
  return (
    <main className="live-page">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="nav-logo" aria-label="Dialo home">
          <img src="/brand/dialo-lockup-light.svg" alt="Dialo" width={98} height={28} className="h-7 w-auto" />
        </Link>
        <span className="devnet-pill">Devnet · test USDC · read only</span>
      </header>
      <h1 className="h2 mb-1">Live on Solana devnet</h1>
      <p className="muted mb-6">Real data from the demo vault. Nothing on this page can move money.</p>
      <LiveDashboard />
    </main>
  );
}
