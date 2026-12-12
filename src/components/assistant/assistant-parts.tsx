"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { Check, Copy, Sparkles } from "lucide-react";
import { askAssistant } from "@/actions/assistant";
import { cn } from "@/lib/utils";

export type AssistantPrompt = { text: string; group: string };
export type ChatMessage = { role: "user" | "assistant"; content: string; isError?: boolean };

// --- Recent questions (per-browser convenience) -----------------------------
const RECENTS_KEY = "school-os:assistant-recents";
const recentListeners = new Set<() => void>();
function readRecentRaw() {
  try {
    return localStorage.getItem(RECENTS_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}
function pushRecentQuestion(q: string) {
  try {
    const list: string[] = JSON.parse(readRecentRaw());
    localStorage.setItem(RECENTS_KEY, JSON.stringify([q, ...list.filter((x) => x !== q)].slice(0, 10)));
  } catch {
    /* optional */
  }
  recentListeners.forEach((l) => l());
}
export function clearRecentQuestions() {
  try {
    localStorage.removeItem(RECENTS_KEY);
  } catch {
    /* optional */
  }
  recentListeners.forEach((l) => l());
}
export function useRecentQuestions(): string[] {
  const raw = useSyncExternalStore(
    (cb) => {
      recentListeners.add(cb);
      return () => recentListeners.delete(cb);
    },
    readRecentRaw,
    () => "[]"
  );
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

// --- Conversation state ------------------------------------------------------
/** One chat thread against the assistant action. `send` returns false when nothing was sent. */
export function useAssistantConversation(disabled: boolean) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isPending, startTransition] = useTransition();

  function ask(question: string, prior: ChatMessage[]) {
    const history = prior.filter((m) => !m.isError).map(({ role, content }) => ({ role, content }));
    setMessages([...prior, { role: "user", content: question }]);
    pushRecentQuestion(question);
    startTransition(async () => {
      const result = await askAssistant({ question, history });
      setMessages((prev) => [
        ...prev,
        result.answer
          ? { role: "assistant", content: result.answer }
          : { role: "assistant", content: result.error ?? "Something went wrong.", isError: true },
      ]);
    });
  }

  function send(text: string): boolean {
    const question = text.trim();
    if (!question || isPending || disabled) return false;
    ask(question, messages);
    return true;
  }

  /** Re-asks the last question after a failed answer. */
  function retryLast() {
    const lastUser = messages.findLastIndex((m) => m.role === "user");
    if (lastUser < 0 || isPending) return;
    ask(messages[lastUser].content, messages.slice(0, lastUser));
  }

  return { messages, isPending, send, retryLast, reset: () => setMessages([]) };
}

// --- Visual pieces -----------------------------------------------------------
export function AiOrb({ size = "md", className }: { size?: "sm" | "md" | "lg"; className?: string }) {
  const dims = size === "lg" ? "size-14 rounded-2xl" : size === "md" ? "size-8 rounded-lg" : "size-7 rounded-lg";
  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br from-violet via-primary to-cyan text-white shadow-[0_6px_20px_-6px_var(--violet)]",
        dims,
        className
      )}
    >
      <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/10 to-white/20" />
      <Sparkles className={cn("relative", size === "lg" ? "size-6" : "size-3.5")} strokeWidth={2} />
    </div>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard blocked */
        }
      }}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[0.6875rem] text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
      aria-label="Copy answer"
    >
      {copied ? <Check className="size-3" /> : <Copy className="size-3" />} {copied ? "Copied" : "Copy"}
    </button>
  );
}

/** Renders the assistant's plain-text answer: paragraphs, with "- " lines grouped into bullet lists. */
export function AnswerText({ text }: { text: string }) {
  const blocks: (string | string[])[] = [];
  for (const raw of text.replace(/\*\*(.+?)\*\*/g, "$1").split("\n")) {
    const bullet = raw.match(/^\s*[-•*]\s+(.*)$/);
    const last = blocks[blocks.length - 1];
    if (bullet) {
      if (Array.isArray(last)) last.push(bullet[1]);
      else blocks.push([bullet[1]]);
    } else if (raw.trim()) {
      blocks.push(raw.trim());
    }
  }
  return (
    <div className="space-y-2">
      {blocks.map((b, i) =>
        Array.isArray(b) ? (
          <ul key={i} className="space-y-1">
            {b.map((item, j) => (
              <li key={j} className="flex gap-2">
                <span aria-hidden className="mt-[0.6em] size-1 shrink-0 rounded-full bg-primary" />
                <span className="min-w-0">{item}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>{b}</p>
        )
      )}
    </div>
  );
}
