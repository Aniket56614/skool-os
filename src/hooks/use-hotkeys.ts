"use client";

import { useEffect, useRef } from "react";

export type Hotkey =
  | { kind: "mod"; key: string; handler: () => void } // Ctrl/⌘ + key
  | { kind: "chord"; keys: [string, string]; handler: () => void } // e.g. G then S
  | { kind: "key"; key: string; handler: () => void }; // single key, e.g. "?"

const CHORD_TIMEOUT_MS = 1200;

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable ||
    target.closest("[role=dialog] input, [role=combobox], [role=listbox]") !== null
  );
}

/**
 * Global keyboard shortcuts, Linear-style: modifier combos work everywhere,
 * while single keys and two-key chords are ignored while the user is typing
 * or when a dialog/menu owns focus.
 */
export function useHotkeys(hotkeys: Hotkey[]) {
  const ref = useRef(hotkeys);
  useEffect(() => {
    ref.current = hotkeys;
  });

  useEffect(() => {
    let pending: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function onKeyDown(e: KeyboardEvent) {
      // Browser autofill dispatches keydown events with no `key`.
      if (e.defaultPrevented || e.repeat || !e.key) return;
      const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;

      if (e.metaKey || e.ctrlKey) {
        const hit = ref.current.find((h) => h.kind === "mod" && h.key.toUpperCase() === key);
        if (hit) {
          e.preventDefault();
          hit.handler();
        }
        return;
      }
      if (e.altKey || isTypingTarget(e.target)) return;
      // A modal/menu is open: let it own the keyboard.
      if (document.querySelector("[data-slot=dialog-content], [data-slot=sheet-content], [data-slot=dropdown-menu-content]")) {
        return;
      }

      if (pending) {
        const hit = ref.current.find((h) => h.kind === "chord" && h.keys[0] === pending && h.keys[1] === key);
        pending = null;
        clearTimeout(timer);
        if (hit) {
          e.preventDefault();
          hit.handler();
          return;
        }
      }

      const single = ref.current.find((h) => h.kind === "key" && (h.key === e.key || h.key.toUpperCase() === key));
      if (single) {
        e.preventDefault();
        single.handler();
        return;
      }

      if (ref.current.some((h) => h.kind === "chord" && h.keys[0] === key)) {
        pending = key;
        clearTimeout(timer);
        timer = setTimeout(() => (pending = null), CHORD_TIMEOUT_MS);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      clearTimeout(timer);
    };
  }, []);
}
