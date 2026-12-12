"use client";

import { useEffect, useRef, useState } from "react";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * All of the landing page's pointer and scroll behaviour, wired once by
 * delegation so the page itself can stay a server component:
 *
 * - `[data-reveal]` elements fade in as they scroll into view (stagger with `--i`).
 *   Content is only hidden once this has run (`data-motion` on `.sk`), so the
 *   page reads fine without JavaScript.
 * - `[data-spot]` cards get a spotlight that follows the cursor (`--mx`/`--my`).
 * - `[data-parallax]` tilts toward the cursor (`--px`/`--py`, from -0.5 to 0.5).
 */
export function LandingMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".sk");
    if (!root || reducedMotion()) return;
    root.dataset.motion = "";

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.in = "";
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    root.querySelectorAll("[data-reveal]").forEach((el) => io.observe(el));

    let frame = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      frame = 0;
      const e = last;
      if (!e || !(e.target instanceof Element)) return;
      const spot = e.target.closest<HTMLElement>("[data-spot]");
      if (spot) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty("--mx", `${e.clientX - r.left}px`);
        spot.style.setProperty("--my", `${e.clientY - r.top}px`);
      }
      const par = e.target.closest<HTMLElement>("[data-parallax]");
      if (par) {
        const r = par.getBoundingClientRect();
        par.style.setProperty("--px", ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
        par.style.setProperty("--py", ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
      }
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      last = e;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    // Settle the tilt back to flat when the cursor leaves.
    const onLeave = (e: PointerEvent) => {
      if (!(e.target instanceof HTMLElement) || !e.target.matches("[data-parallax]")) return;
      e.target.style.setProperty("--px", "0");
      e.target.style.setProperty("--py", "0");
    };

    root.addEventListener("pointermove", onMove, { passive: true });
    root.addEventListener("pointerleave", onLeave, true);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave, true);
      delete root.dataset.motion;
    };
  }, []);

  return null;
}

/** A figure that counts up from zero the first time it scrolls into view. Renders the final value on the server. */
export function CountUp({ to, duration = 1400 }: { to: number; duration?: number }) {
  const [value, setValue] = useState(to);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    let frame = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / duration);
          setValue(Math.round(to * (1 - Math.pow(1 - t, 3))));
          if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [to, duration]);

  return (
    <span ref={ref} className="tabular-nums">
      {value}
    </span>
  );
}
