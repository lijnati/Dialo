"use client";
// Pixel-art scene for the hero and closing band. The server renders only the sky-gradient fallback (same markup on
// both sides, so no hydration mismatch); the canvas is painted after the page is idle. The parent reserves the size,
// so nothing shifts. Parallax: desktop pointer only, paused off screen, off under reduced motion.
import { useEffect, useRef } from "react";
import { paint, type SceneOptions } from "./pixel/engine";

type Props = SceneOptions & { className?: string; parallax?: boolean };

// Safari has no requestIdleCallback.
const idle = (fn: () => void) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200));

export default function PixelScene({ className = "", parallax = false, ...opts }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const optsKey = JSON.stringify(opts);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = JSON.parse(optsKey) as SceneOptions;
    const canvas = el.querySelector("canvas")!;
    let last = [0, 0];
    let timer = 0;
    const put = (img: ImageData) => {
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext("2d")!.putImageData(img, 0, 0);
      canvas.dataset.ready = "true";
    };
    // Paint in a worker; fall back to the main thread only if workers are unavailable.
    let worker: Worker | null = null;
    let seq = 0;
    try {
      worker = new Worker(new URL("./pixel/scene.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (e: MessageEvent<{ id: number; img: ImageData }>) => e.data.id === seq && put(e.data.img);
    } catch {
      worker = null;
    }
    const draw = () => {
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h || (Math.abs(w - last[0]!) < 24 && Math.abs(h - last[1]!) < 24)) return;
      last = [w, h];
      if (worker) worker.postMessage({ id: ++seq, w, h, o });
      else put(paint(w, h, o));
    };
    idle(draw);
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(draw, 150);
    });
    ro.observe(el);

    // Parallax on the scene and any [data-depth] sibling inside the same frame.
    const root = el.parentElement;
    const fine = window.matchMedia("(pointer: fine) and (min-width: 1024px)").matches;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Off screen: critter animations pause (CSS reads data-paused) and parallax stops.
    let visible = false;
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (root) root.dataset.paused = String(!visible);
    });
    if (root) io.observe(root);
    let stop = () => io.disconnect();
    if (parallax && root && fine && !reduce) {
      const layers = [...root.querySelectorAll<HTMLElement>("[data-depth]")]; // includes this scene
      let mx = 0,
        my = 0,
        cx = 0,
        cy = 0,
        raf = 0;
      const tick = () => {
        cx += (mx - cx) * 0.05;
        cy += (my - cy) * 0.05;
        for (const l of layers) {
          const d = parseFloat(l.dataset.depth ?? "0.25");
          l.style.transform = `translate3d(${-cx * 40 * d}px, ${-cy * 24 * d}px, 0)`;
        }
        raf = Math.abs(mx - cx) + Math.abs(my - cy) > 0.001 && visible ? requestAnimationFrame(tick) : 0;
      };
      const move = (e: PointerEvent) => {
        mx = e.clientX / innerWidth - 0.5;
        my = e.clientY / innerHeight - 0.5;
        if (visible && !raf) raf = requestAnimationFrame(tick);
      };
      addEventListener("pointermove", move, { passive: true });
      stop = () => {
        io.disconnect();
        removeEventListener("pointermove", move);
        cancelAnimationFrame(raf);
      };
    }
    return () => {
      worker?.terminate();
      ro.disconnect();
      clearTimeout(timer);
      stop();
    };
  }, [optsKey, parallax]);

  return (
    <div ref={ref} className={`scene scene-${opts.preset} ${className}`} data-depth="0.25" aria-hidden="true">
      <canvas className="scene-canvas" />
    </div>
  );
}
