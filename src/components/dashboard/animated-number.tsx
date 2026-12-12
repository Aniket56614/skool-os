"use client";

import { useEffect, useState } from "react";

/**
 * Counts up to `value` once on mount (skipped with reduced motion). The server
 * renders the final figure, so the number is right without JavaScript.
 */
export function AnimatedNumber({ value, delay = 0, duration = 900 }: { value: number; delay?: number; duration?: number }) {
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (value === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let start: number | null = null;
    const tick = (t: number) => {
      start ??= t + delay;
      const p = Math.min(1, Math.max(0, (t - start) / duration));
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, delay, duration]);

  return <>{shown.toLocaleString("en-IN")}</>;
}
