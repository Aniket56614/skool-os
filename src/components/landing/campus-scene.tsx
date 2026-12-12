"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { SceneController, SceneVariant } from "./campus-renderer";
import "./school-scene.css";

/** A permanent, lightweight composition for phones, reduced motion and WebGL failures. */
function CampusPoster() {
  return (
    <svg className="campus-poster" viewBox="130 15 740 450" fill="none" aria-hidden>
      <ellipse cx="510" cy="383" rx="308" ry="42" fill="#cec5b4" opacity=".4" />
      <g strokeLinejoin="round">
        <path d="m178 291 331-158 324 157-332 166z" fill="#d6cfbf" />
        <path d="m178 278 331-158 324 157-332 166z" fill="#f6f0df" />
        <path d="m501 443 332-166v13L501 456z" fill="#bdb39e" />
        <path d="m178 278 323 165v13L178 291z" fill="#d4c9b3" />
        <path d="m359 216 209 103-58 29-209-105z" fill="#e5a08a" />
        <path d="m491 200 38 18-202 100-38-19z" fill="#e5a08a" />
        <path d="m272 205 162-78 159 78-161 80z" fill="#fffaf0" />
        <path d="m272 205 160 80v-89l-160-78z" fill="#ded3bb" />
        <path d="m432 285 161-80v-90l-161 81z" fill="#f2e8d2" />
        <path d="m272 116 161-78 160 77-161 81z" fill="#f9f3e5" />
        <path d="m272 116 161-78 160 77-25 13-135-65-136 66z" fill="#e66b51" />
        {[0, 1, 2, 3, 4].map(i => <path key={i} d={`m${291 + i * 27} ${143 + i * 13} 12 6v29l-12-6z`} fill="#7f857a" />)}
        {[0, 1, 2, 3, 4].map(i => <path key={i} d={`m${451 + i * 27} ${203 - i * 13} 12-6v29l-12 6z`} fill="#9da28c" />)}
        <path d="m564 240 92-46 102 50-92 47z" fill="#fcf6e6" />
        <path d="m564 240 102 51v-82l-102-50z" fill="#dcd0b5" />
        <path d="m666 291 92-47v-82l-92 47z" fill="#ece1c8" />
        <path d="m564 159 92-46 102 49-92 47z" fill="#f6ecd8" />
        <path d="m564 159 92-46 102 49-14 8-88-42-77 38z" fill="#e66b51" />
        <path d="m585 203 17 8v25l-17-8zm31 15 17 8v25l-17-8zm70 7 16-8v25l-16 8zm29-15 16-8v25l-16 8z" fill="#929a80" />
        <path d="m428 348 62-31v-42c0-63-62-63-62-1z" fill="#c4533e" />
        <path d="m407 337 21 11v-74c0-52 62-76 62-17l21 10c0-96-104-75-104 9z" fill="#e87559" />
        <path d="m442 329 34-17v-35c0-29-34-20-34 14z" fill="#f6f0df" />
        <path d="m407 337 21 11v-74c0-51 62-76 62-17l21 10-21 10c0-59-62-35-62 17v54z" fill="#f18c6e" />
        <path d="m604 357 78-38 40 20-77 39z" fill="#db9b5e" />
        <path d="m604 357 41 21v-27l-41-21z" fill="#d58c4d" />
        <path d="m645 378 77-39v-27l-77 39z" fill="#edb976" />
        <path d="m604 330 78-38 40 20-77 39z" fill="#f6ce92" />
        <path d="m655 352 13-6v13l-13 6zm22-11 13-6v13l-13 6zm22-11 13-6v13l-13 6z" fill="#555c54" />
        <ellipse cx="657" cy="376" rx="7" ry="10" fill="#363e36" /><ellipse cx="704" cy="352" rx="7" ry="10" fill="#363e36" />
        {[[237,265],[580,319],[741,264],[350,336]].map(([x,y], i)=><g key={i}><path d={`M${x} ${y}v-47`} stroke="#89795a" strokeWidth="8" /><ellipse cx={x} cy={y-59} rx="22" ry="31" fill={i%2 ? "#929b78" : "#727f61"} /><ellipse cx={x-7} cy={y-69} rx="13" ry="19" fill="#a8ae89" /></g>)}
      </g>
    </svg>
  );
}

function PortalPoster() {
  return (
    <svg className="campus-poster portal-poster" viewBox="0 0 600 500" fill="none" aria-hidden>
      <ellipse cx="300" cy="424" rx="163" ry="24" fill="#0d0d0d" opacity=".4" />
      <ellipse cx="300" cy="406" rx="128" ry="30" fill="#c9bfa8" />
      <path d="M172 394v12c0 40 256 40 256 0v-12" fill="#d9d0ba" />
      <ellipse cx="300" cy="394" rx="128" ry="30" fill="#eee4ce" />
      <g className="portal-poster-ring"><ellipse cx="300" cy="253" rx="212" ry="89" stroke="#a99c7d" opacity=".65" transform="rotate(-24 300 253)" /><ellipse cx="300" cy="253" rx="203" ry="94" stroke="#d8c4a1" opacity=".35" transform="rotate(26 300 253)" /></g>
      <path d="M208 366V195c0-132 183-132 183 0v171" stroke="#bd5c43" strokeWidth="37" strokeLinecap="round" />
      <path d="M197 358V187c0-132 183-132 183 0v171" stroke="#ed8864" strokeWidth="32" strokeLinecap="round" />
      <g className="portal-poster-book" transform="rotate(-9 300 280)"><path d="m229 268 112-30 47 28-113 31z" fill="#e8b494" /><path d="m229 268 46 29v25l-46-29z" fill="#d36249" /><path d="m275 297 113-31v25l-113 31z" fill="#f6edd8" /><path d="m275 306 113-31m-113 39 113-31" stroke="#d5c8af" /><path d="m229 293 46 29 113-31v6l-113 31-46-29z" fill="#e37a58" /><circle cx="312" cy="266" r="10" fill="#c45e43" /></g>
      <g className="portal-poster-note"><rect x="112" y="211" width="41" height="54" rx="5" fill="#f7ecd5" transform="rotate(-13 112 211)" /><path d="m122 226 20-4m-18 15 15-3" stroke="#a98059" strokeWidth="3" /></g>
      <g><rect x="445" y="282" width="42" height="55" rx="5" fill="#f7ecd5" transform="rotate(12 445 282)" /><path d="m453 301 18 4m-21 8 15 3" stroke="#d36f50" strokeWidth="3" /></g>
      <circle cx="419" cy="161" r="9" fill="#e88865" />
    </svg>
  );
}

export function CampusScene({ variant = "campus" }: { variant?: SceneVariant }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<SceneController | null>(null);
  const pausedRef = useRef(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const media = window.matchMedia(`(min-width: ${variant === "portal" ? 1024 : 768}px) and (pointer: fine) and (prefers-reduced-motion: no-preference)`);
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    let disposed = false;
    let generation = 0;
    let idle: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let release: (() => void) | undefined;
    const cancel = () => {
      generation += 1;
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (timer !== undefined) clearTimeout(timer);
      release?.(); release = undefined; controllerRef.current = null;
      delete host.dataset.ready;
    };
    const schedule = () => {
      cancel();
      if (!media.matches || saveData || disposed) return;
      const current = generation;
      const load = async () => {
        try {
          const { mountCampus } = await import("./campus-renderer");
          if (disposed || current !== generation) return;
          const controller = mountCampus(host, () => { host.dataset.ready = "true"; }, { variant, paused: pausedRef.current });
          controllerRef.current = controller;
          release = controller.dispose;
        } catch { delete host.dataset.ready; }
      };
      if ("requestIdleCallback" in window) idle = window.requestIdleCallback(() => void load(), { timeout: 1800 });
      else timer = setTimeout(() => void load(), 300);
    };
    media.addEventListener("change", schedule);
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    return () => { disposed = true; cancel(); media.removeEventListener("change", schedule); window.removeEventListener("load", schedule); };
  }, [variant]);

  function toggleMotion() {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
    controllerRef.current?.setPaused(next);
  }
  const portal = variant === "portal";
  return (
    <figure className={`campus-figure school-scene-${variant}`} data-motion={paused ? "paused" : "playing"}>
      <div ref={hostRef} className="campus-stage" data-scene={variant} role="img" aria-label={portal ? "A floating book inside a coral gateway, surrounded by connected school records" : "A miniature school campus with a travelling school bus and signals flowing between its spaces"}>
        {portal ? <PortalPoster /> : <CampusPoster />}
      </div>
      {!portal && <>
        <div className="campus-tag campus-tag-attendance" aria-hidden><span className="campus-tag-icon">&#10003;</span><span>Attendance<strong>A good day starts here.</strong></span></div>
        <div className="campus-tag campus-tag-families" aria-hidden><span className="campus-tag-icon">&#8599;</span><span>Families<strong>Always in the loop.</strong></span></div>
      </>}
      <div className="scene-controls"><span className="scene-live-dot" aria-hidden /><span>{paused ? "A moment of stillness" : "A school day, in motion"}</span><button type="button" onClick={toggleMotion} aria-label={paused ? "Play illustration animation" : "Pause illustration animation"}>{paused ? <Play aria-hidden /> : <Pause aria-hidden />}</button></div>
      <figcaption><span><i />{portal ? "People. Records. Possibilities." : "One connected school."}</span><span>{portal ? "School, in sync." : "An illustrated school day"}</span></figcaption>
    </figure>
  );
}
