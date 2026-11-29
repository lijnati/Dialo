"use client";
// Small client islands for the landing page: scroll reveal, the illustrative call card, the lazy live dashboard.
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

/** Fades a section up the first time it enters the viewport. Content is visible without JS. */
export function Reveal({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return; // already on screen: no animation
    setShown(false);
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -10% 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${className}`} data-shown={shown}>
      {children}
    </div>
  );
}

const LINES: { who: "agent" | "you"; text: string; keypad?: boolean }[] = [
  { who: "agent", text: "Your balance is 100 test USDC." },
  { who: "you", text: "Send 5 to Abebe." },
  { who: "agent", text: "Send 5 test USDC to Abebe? Enter your PIN to confirm." },
  { who: "you", text: "• • • •", keypad: true },
  { who: "agent", text: "Sent 5 test USDC to Abebe." },
];

/** Illustrative call (not live data). Lines appear one by one and loop; all shown at once under reduced motion. */
export function CallCard() {
  const [step, setStep] = useState(LINES.length);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let n = LINES.length + 2; // the first tick restarts the conversation from the top
    const id = setInterval(() => {
      n = n >= LINES.length + 2 ? 0 : n + 1; // two beats of rest at the end, then loop
      setStep(n);
    }, 1400);
    return () => clearInterval(id);
  }, []);
  return (
    <figure className="call-card" aria-label="Example call">
      <div className="call-top">
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static SVG */}
        <img src="/brand/dialo-mark.svg" alt="" width={36} height={36} className="rounded-[9px]" />
        <div className="flex-1">
          <p className="font-semibold">Dialo</p>
          <p className="muted text-[12.5px]">Devnet wallet</p>
        </div>
        <span className="mono num muted text-sm" aria-label="Call time 42 seconds">
          00:42
        </span>
      </div>
      <ol className="call-lines" aria-live="off">
        {LINES.map((l, i) => (
          <li key={i} className={`call-line bubble ${l.who === "agent" ? "bubble-agent" : "bubble-you"}`} data-on={i < step}>
            {l.keypad ? (
              <span>
                <span className="sr-only">PIN typed on the keypad</span>
                <span aria-hidden className="mono tracking-widest">
                  {l.text}
                </span>
                <span className="muted ml-2 text-xs">keypad</span>
              </span>
            ) : (
              <>
                <span className="sr-only">{l.who === "agent" ? "Dialo: " : "You: "}</span>
                {l.text}
              </>
            )}
          </li>
        ))}
      </ol>
      <figcaption className="call-cap">Example call. The live data is below.</figcaption>
    </figure>
  );
}

function LiveSkeleton() {
  return (
    <div className="dgrid" role="status" aria-busy="true" aria-label="Loading live data">
      <div className="dcard">
        <div className="skeleton h-5 w-32" />
        <div className="skeleton mt-6 h-14 w-48" />
        <div className="skeleton mt-8 h-2 w-full" />
        <div className="skeleton mt-8 h-10 w-full" />
      </div>
      <div className="dcard">
        <div className="skeleton h-5 w-24" />
        <div className="skeleton mt-6 h-20 w-full" />
        <div className="skeleton mt-3 h-20 w-full" />
      </div>
    </div>
  );
}

const Dashboard = dynamic(() => import("@/components/Dashboard"), { ssr: false, loading: LiveSkeleton });

/**
 * The live dashboard is a separate chunk (Solana and Supabase clients, about 220 KB) that mounts only when the live
 * section is within about one screen of the viewport, so it never competes with the first paint. A direct link to
 * #live mounts it at once.
 */
export function LiveDashboard() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "100% 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref}>{near ? <Dashboard /> : <LiveSkeleton />}</div>;
}
