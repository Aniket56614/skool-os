"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCircle2, FileArchive, UploadCloud, X } from "lucide-react";
import type { RestoreSummary } from "@/lib/school-archive";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function size(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Drop (or pick) an export ZIP, then restore it in one step. */
export function RestoreSchoolForm() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<RestoreSummary | null>(null);

  function pick(f: File | undefined | null) {
    if (!f) return;
    if (!/\.zip$/i.test(f.name)) return void toast.error("Choose the .zip file downloaded with “Export data”.");
    setFile(f);
  }

  if (done) {
    const dropped = Object.entries(done.dropped);
    return (
      <div className="rounded-2xl border bg-card p-5 sm:p-6">
        <p className="flex items-center gap-2 font-medium">
          <CheckCircle2 className="size-5 text-emerald" aria-hidden /> {done.schoolName} is back
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {done.rows.toLocaleString("en-IN")} records in {done.tables} tables were restored.
        </p>
        <ul className="mt-4 space-y-2 text-sm">
          <li>It&apos;s switched off for now. Look it over, then activate it from its page.</li>
          <li>All {done.usersReset} logins have a new, unknown password. Reset the School Admin&apos;s password to let them in.</li>
          {dropped.length ? (
            <li className="text-muted-foreground">Left out because what they pointed at no longer exists: {dropped.map(([t, n]) => `${n} ${t}`).join(", ")}.</li>
          ) : null}
        </ul>
        <Button asChild size="sm" className="mt-5">
          <Link href={`/platform/schools/${done.schoolId}`}>Open {done.schoolName}</Link>
        </Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!file) return void toast.error("Choose the export ZIP first.");
        setBusy(true);
        try {
          const body = new FormData();
          body.set("file", file);
          const res = await fetch("/api/platform/schools/restore", { method: "POST", body });
          const json = (await res.json().catch(() => ({ error: "The restore failed." }))) as RestoreSummary & { error?: string };
          if (!res.ok || json.error) toast.error(json.error ?? "The restore failed.");
          else setDone(json);
        } finally {
          setBusy(false);
        }
      }}
    >
      <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" id="restore-file" onChange={(e) => pick(e.target.files?.[0])} />
      {file ? (
        <div className="flex items-center gap-4 rounded-2xl border bg-card p-4 sm:p-5">
          <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <FileArchive className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-medium wrap-anywhere">{file.name}</p>
            <p className="text-[0.8125rem] text-muted-foreground">{size(file.size)}</p>
          </div>
          <button
            type="button"
            onClick={() => setFile(null)}
            disabled={busy}
            aria-label="Choose a different file"
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <label
          htmlFor="restore-file"
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            pick(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-6 py-12 text-center transition-colors duration-200",
            over ? "border-primary/60 bg-primary/5" : "hover:border-border-strong hover:bg-card/60"
          )}
        >
          <UploadCloud className={cn("size-8 transition-colors", over ? "text-primary" : "text-subtle-foreground")} strokeWidth={1.5} aria-hidden />
          <span className="font-medium">Drop the export ZIP here</span>
          <span className="text-[0.8125rem] text-muted-foreground">or click to choose it · the file from “Export data” on the school&apos;s page</span>
        </label>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="submit" loading={busy} disabled={!file}>
          Restore school
        </Button>
        {busy ? <span className="text-[0.8125rem] text-muted-foreground">Rebuilding every table. This can take a minute for a big school.</span> : null}
      </div>
    </form>
  );
}
