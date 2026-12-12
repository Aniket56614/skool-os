"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUp, Maximize2, RotateCcw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AiOrb, AnswerText, CopyButton, useAssistantConversation, type AssistantPrompt } from "@/components/assistant/assistant-parts";

const ASK_EVENT = "school-os:ask";
const THINKING_STEPS = ["Reading live school records…", "Cross-checking the numbers…", "Writing up the answer…"];

/**
 * The dashboard's AI entry point: one large ask bar, a "Brief me" shortcut and
 * a few role prompts. Answers open in a panel right under the bar.
 */
export function DashboardAssistant({
  brief,
  suggestions,
  disabledReason,
  fullHref = "/assistant",
}: {
  brief: AssistantPrompt;
  suggestions: AssistantPrompt[];
  disabledReason?: string;
  /** The full assistant page (the platform one for Super Admins). */
  fullHref?: string;
}) {
  const { messages, isPending, send, retryLast, reset } = useAssistantConversation(!!disabledReason);
  const [draft, setDraft] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const active = messages.length > 0 || isPending;

  function submit(text: string) {
    if (send(text)) setDraft("");
  }

  // "Ask why" buttons elsewhere on the page hand their question to this bar.
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });
  useEffect(() => {
    const onAsk = (e: Event) => {
      submitRef.current((e as CustomEvent<string>).detail);
      rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, []);

  // Scroll the thread itself — never the page — as answers arrive.
  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, isPending]);

  return (
    <div ref={rootRef} className="scroll-mt-24">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(draft);
        }}
        className="ai-frame rounded-2xl p-px"
      >
        <div className="flex items-end gap-2 rounded-[calc(var(--radius-2xl)-1px)] bg-card p-2 pl-3 transition-shadow focus-within:shadow-[0_0_0_4px_color-mix(in_oklch,var(--primary)_14%,transparent)]">
          <AiOrb size="sm" className="mb-1.5" />
          <label htmlFor="dashboard-ai-input" className="sr-only">
            Ask Skool OS AI
          </label>
          <textarea
            id="dashboard-ai-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(draft);
              }
            }}
            placeholder={disabledReason ? "Assistant unavailable" : active ? "Ask a follow-up" : "Ask anything about your school"}
            rows={1}
            maxLength={1000}
            disabled={isPending || !!disabledReason}
            className="field-sizing-content max-h-32 min-h-10 flex-1 resize-none bg-transparent px-1 py-2.5 text-[0.9375rem] outline-none placeholder:text-subtle-foreground disabled:opacity-60"
          />
          <Button type="submit" size="icon" className="rounded-xl" disabled={isPending || !draft.trim() || !!disabledReason} aria-label="Ask">
            <ArrowUp className="size-4" strokeWidth={2.5} />
          </Button>
        </div>
      </form>

      {disabledReason ? (
        <p className="tone-amber mt-3 flex items-start gap-2 text-[0.8125rem] text-tone">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {disabledReason}
        </p>
      ) : (
        <div aria-label="Suggested questions" className="mt-3 flex flex-wrap gap-2 max-sm:[&>:nth-child(n+4)]:hidden">
          <button
            type="button"
            disabled={isPending}
            onClick={() => submit(brief.text)}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-[0.8125rem] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Sparkles className="size-3.5" strokeWidth={2.25} /> Brief me
          </button>
          {suggestions.slice(0, 3).map((s) => (
            <button
              key={s.text}
              type="button"
              disabled={isPending}
              onClick={() => submit(s.text)}
              className="max-w-full rounded-full border px-3.5 py-1.5 text-left text-[0.8125rem] text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground disabled:opacity-50"
            >
              {s.text}
            </button>
          ))}
        </div>
      )}

      {active ? (
        <section aria-label="Answer" className="mt-4 overflow-hidden rounded-2xl border bg-card motion-safe:animate-fade-in-up">
          <div className="flex items-center gap-1 border-b py-1.5 pr-1.5 pl-4">
            <p className="flex-1 text-[0.8125rem] font-medium text-muted-foreground">Skool OS AI</p>
            <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground">
              <Link href={fullHref} aria-label="Open the full assistant" title="Open the full assistant">
                <Maximize2 />
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={reset}
              disabled={isPending}
              className="text-muted-foreground"
              aria-label="Close and clear the answer"
              title="Close"
            >
              <X />
            </Button>
          </div>
          <div
            ref={threadRef}
            role="log"
            aria-live="polite"
            className="max-h-[28rem] space-y-5 overflow-x-hidden overflow-y-auto p-4 [scrollbar-width:thin] sm:p-5"
          >
            {messages.map((m, i) =>
              m.role === "user" ? (
                <p key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-md bg-muted px-3.5 py-2 text-sm">
                  {m.content}
                </p>
              ) : (
                <div key={i} className="flex gap-3">
                  <AiOrb size="sm" />
                  <div className="min-w-0 flex-1 space-y-1 pt-0.5">
                    <div className={cn("max-w-[72ch] text-[0.9375rem] leading-relaxed", m.isError && "tone-rose text-tone")}>
                      {m.isError ? m.content : <AnswerText text={m.content} />}
                    </div>
                    <div className="-ml-1.5 flex gap-1">
                      {!m.isError ? <CopyButton text={m.content} /> : null}
                      {m.isError && i === messages.length - 1 ? (
                        <button
                          type="button"
                          onClick={retryLast}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[0.6875rem] text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
                        >
                          <RotateCcw className="size-3" /> Retry
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              )
            )}
            {isPending ? <Thinking /> : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/** A small button anywhere on the dashboard that puts a question to the ask bar. */
export function AskButton({ question, children, className }: { question: string; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: question }))} className={className}>
      {children}
    </button>
  );
}

function Thinking() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setStep((s) => Math.min(s + 1, THINKING_STEPS.length - 1)), 2200);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="flex items-center gap-3" aria-label="Assistant is thinking">
      <AiOrb size="sm" className="motion-safe:animate-pulse" />
      <span className="text-sm text-muted-foreground">{THINKING_STEPS[step]}</span>
    </div>
  );
}
