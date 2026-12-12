"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ArrowUp, Sparkles, RotateCcw, History, SquarePen, AlertTriangle, CornerDownLeft, Trash2 } from "lucide-react";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  AiOrb,
  CopyButton,
  clearRecentQuestions,
  useAssistantConversation,
  useRecentQuestions,
  type AssistantPrompt,
} from "./assistant-parts";

export type { AssistantPrompt };

function HistoryMenu({ recents, disabled, onPick }: { recents: string[]; disabled: boolean; onPick: (q: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="sm" aria-label="Recent questions" />}>
        <History />
        <span className="hidden sm:inline">History</span>
        {recents.length > 0 ? (
          <span className="rounded-full bg-violet/15 px-1.5 text-[0.625rem] font-semibold tabular-nums text-violet">{recents.length}</span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(20rem,calc(100vw-1.5rem))] gap-1 p-2">
        <div className="flex items-center justify-between px-2 pt-1 pb-1.5">
          <p className="text-label">Recent questions</p>
          {recents.length > 0 ? (
            <button
              type="button"
              onClick={clearRecentQuestions}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.6875rem] text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Trash2 className="size-3" /> Clear
            </button>
          ) : null}
        </div>
        {recents.length === 0 ? (
          <p className="px-2 pb-2 text-xs text-muted-foreground">Questions you ask will appear here on this device.</p>
        ) : (
          <ul className="max-h-80 space-y-0.5 overflow-y-auto">
            {recents.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setOpen(false);
                    onPick(q);
                  }}
                  className="group flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[0.8125rem] text-foreground/85 transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                >
                  <History className="mt-0.5 size-3.5 shrink-0 text-subtle-foreground" />
                  <span className="line-clamp-2 flex-1">{q}</span>
                  <CornerDownLeft className="mt-0.5 size-3 shrink-0 text-subtle-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function AssistantChat({
  suggestions,
  disabledReason,
  userName,
  sidePanel,
}: {
  suggestions: AssistantPrompt[];
  disabledReason?: string;
  userName: string;
  /** Server-rendered extras (school insights) shown beside the chat. */
  sidePanel?: React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const { messages, isPending, send: ask, retryLast, reset } = useAssistantConversation(!!disabledReason);
  const [draft, setDraft] = useState(searchParams.get("q") ?? "");
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recents = useRecentQuestions();

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isPending]);

  function send(text: string) {
    if (ask(text)) setDraft("");
  }

  const firstName = userName.split("@")[0].split(" ")[0];

  return (
    <div className={cn("grid items-start gap-4", sidePanel && "lg:grid-cols-[minmax(0,1fr)_300px]")}>
      <section
        aria-label="Chat"
        className="surface relative flex h-[calc(100dvh-15rem)] min-h-[30rem] flex-col overflow-hidden md:h-[calc(100dvh-14rem)]"
      >
        <div aria-hidden className="bg-glow pointer-events-none absolute inset-x-0 top-0 h-64 opacity-70" />

        <div className="relative flex items-center justify-between border-b px-4 py-2.5">
          <div className="flex items-center gap-2 text-[0.8125rem]">
            <span className="relative flex size-2">
              <span className={cn("absolute inline-flex size-full rounded-full", disabledReason ? "bg-amber" : "animate-ping bg-emerald opacity-60")} />
              <span className={cn("relative inline-flex size-2 rounded-full", disabledReason ? "bg-amber" : "bg-emerald")} />
            </span>
            <span className="font-medium">{disabledReason ? "Unavailable" : "Connected to live school data"}</span>
          </div>
          <div className="flex items-center gap-1">
            <HistoryMenu recents={recents} disabled={!!disabledReason || isPending} onPick={send} />
            {messages.length > 0 ? (
              <Button variant="ghost" size="sm" onClick={reset} disabled={isPending}>
                <SquarePen /> <span className="hidden sm:inline">New chat</span>
              </Button>
            ) : null}
          </div>
        </div>

        <div role="log" aria-live="polite" aria-label="Conversation" className="relative flex-1 space-y-5 overflow-y-auto px-4 py-6 md:px-8">
          {messages.length === 0 ? (
            <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center gap-6 text-center">
              <div className="animate-fade-in-up">
                <AiOrb size="lg" />
              </div>
              <div className="animate-fade-in-up space-y-1.5" style={{ "--stagger-delay": "60ms" } as React.CSSProperties}>
                <h2 className="text-title">How can I help, {firstName}?</h2>
                <p className="text-sm text-muted-foreground">
                  Ask in plain language. Answers come from live school records and only include what your role can see.
                </p>
              </div>
              {disabledReason ? (
                <p className="tone-amber flex items-center gap-2 rounded-xl border border-tone/30 bg-tone/10 px-4 py-2.5 text-sm text-tone">
                  <AlertTriangle className="size-4 shrink-0" /> {disabledReason}
                </p>
              ) : (
                <div className="grid w-full gap-2 sm:grid-cols-2">
                  {suggestions.slice(0, 6).map((s, i) => (
                    <button
                      key={s.text}
                      type="button"
                      onClick={() => send(s.text)}
                      className="group animate-fade-in-up rounded-xl border bg-card/80 p-3.5 text-left shadow-card backdrop-blur transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-violet/40 hover:shadow-raised"
                      style={{ "--stagger-delay": `${120 + i * 50}ms` } as React.CSSProperties}
                    >
                      <p className="text-label mb-1 text-violet">{s.group}</p>
                      <p className="text-[0.8125rem] font-medium text-foreground/90 group-hover:text-foreground">{s.text}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            messages.map((m, i) => (
              <div key={i} className={cn("animate-fade-in-up flex gap-3", m.role === "user" && "flex-row-reverse")}>
                {m.role === "assistant" ? <AiOrb size="sm" /> : <PersonAvatar name={userName} size="sm" />}
                <div className={cn("min-w-0 max-w-[85%] space-y-1", m.role === "user" && "items-end text-right")}>
                  <div
                    className={cn(
                      "inline-block rounded-2xl px-4 py-2.5 text-left text-sm leading-relaxed whitespace-pre-wrap",
                      m.role === "user" && "rounded-tr-md bg-primary text-primary-foreground",
                      m.role === "assistant" && !m.isError && "rounded-tl-md border bg-surface-raised",
                      m.isError && "tone-rose rounded-tl-md border border-tone/30 bg-tone/10 text-tone"
                    )}
                  >
                    {m.content}
                  </div>
                  {m.role === "assistant" ? (
                    <div className="flex gap-1">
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
                  ) : null}
                </div>
              </div>
            ))
          )}
          {isPending ? (
            <div className="flex items-center gap-3" aria-label="Assistant is thinking">
              <AiOrb size="sm" />
              <div className="flex items-center gap-1 rounded-2xl rounded-tl-md border bg-surface-raised px-4 py-3.5">
                {[0, 1, 2].map((d) => (
                  <span
                    key={d}
                    className="size-1.5 animate-bounce rounded-full bg-violet"
                    style={{ animationDelay: `${d * 120}ms` }}
                  />
                ))}
              </div>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
          className="relative border-t bg-surface/60 p-3 md:p-4"
        >
          {messages.length > 0 && !disabledReason ? (
            <div
              aria-label="Suggested prompts"
              className="mb-2.5 flex flex-wrap gap-1.5 max-md:[&>:nth-child(n+5)]:hidden"
            >
              {suggestions.map((s) => (
                <button
                  key={s.text}
                  type="button"
                  disabled={isPending}
                  onClick={() => send(s.text)}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card/80 px-3 py-1 text-left text-xs text-foreground/80 transition-colors hover:border-violet/40 hover:bg-violet/8 hover:text-foreground disabled:opacity-50"
                >
                  <Sparkles className="size-3 shrink-0 text-violet" /> {s.text}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex items-end gap-2 rounded-2xl border bg-card p-1.5 pl-3.5 shadow-card transition-[border-color,box-shadow] focus-within:border-violet/50 focus-within:ring-3 focus-within:ring-violet/15">
            <label htmlFor="assistant-input" className="sr-only">
              Ask a question
            </label>
            <textarea
              id="assistant-input"
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(draft);
                }
              }}
              placeholder={disabledReason ? "Assistant unavailable" : "Ask about attendance, fees, exams, staff…"}
              rows={1}
              maxLength={1000}
              disabled={isPending || !!disabledReason}
              className="field-sizing-content max-h-40 min-h-9 flex-1 resize-none bg-transparent py-2 text-sm outline-none placeholder:text-subtle-foreground disabled:opacity-60"
            />
            <Button
              type="submit"
              size="icon"
              className="rounded-xl"
              disabled={isPending || !draft.trim() || !!disabledReason}
              aria-label="Send"
            >
              <ArrowUp className="size-4" strokeWidth={2.5} />
            </Button>
          </div>
          <p className="mt-2 hidden text-center text-[0.6875rem] text-subtle-foreground sm:block">
            Enter to send · Shift + Enter for a new line · AI can make mistakes — verify important figures in the module.
          </p>
        </form>
      </section>

      {sidePanel ? (
        <aside
          aria-label="School insights"
          className="space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-14rem)] lg:min-h-[30rem] lg:overflow-y-auto lg:[scrollbar-width:thin]"
        >
          {sidePanel}
        </aside>
      ) : null}
    </div>
  );
}
