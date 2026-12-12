"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CalendarClock, FileSignature, FileText, Handshake, Receipt, Trash2, UploadCloud, X } from "lucide-react";
import { addSchoolDocument, deleteSchoolDocument, type SchoolDocumentInput } from "@/actions/platform-schools";
import { UploadButton } from "@/lib/uploadthing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChoiceGroup } from "@/components/shared/choice-group";
import { ROW_FX } from "@/components/platform/platform-ui";
import { cn } from "@/lib/utils";

const KINDS = { contract: "Contract", "purchase-order": "Purchase order", agreement: "Agreement", other: "Other" } as const;
type Kind = keyof typeof KINDS;
const KIND_ICON: Record<Kind, typeof FileText> = { contract: FileSignature, "purchase-order": Receipt, agreement: Handshake, other: FileText };

export type DocumentItem = {
  id: string;
  title: string;
  kind: string;
  fileName: string;
  fileUrl: string;
  size: string | null;
  renewsLabel: string | null;
  /** Renews within 30 days (or has already passed). */
  renewsSoon: boolean;
  meta: string;
};

/** Contracts and other files for one school: list, upload, renewal date. */
export function SchoolDocuments({ schoolId, documents, canManage }: { schoolId: string; documents: DocumentItem[]; canManage: boolean }) {
  const [file, setFile] = useState<SchoolDocumentInput["file"] | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Kind>("contract");
  const [renewsOn, setRenewsOn] = useState("");
  const [isPending, startTransition] = useTransition();
  const reset = () => {
    setFile(null);
    setTitle("");
    setKind("contract");
    setRenewsOn("");
  };

  return (
    <div className="space-y-3">
      {documents.length ? (
        <ul className="surface divide-y divide-border overflow-hidden text-sm">
          {documents.map((d) => {
            const Icon = KIND_ICON[d.kind as Kind] ?? FileText;
            return (
              <li key={d.id} className={cn("flex items-start gap-3 px-4 py-3", ROW_FX)}>
                <span aria-hidden className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <a
                    href={d.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium wrap-anywhere underline-offset-4 outline-none hover:text-primary hover:underline focus-visible:text-primary focus-visible:underline"
                  >
                    {d.title}
                  </a>
                  <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">
                    {KINDS[d.kind as Kind] ?? d.kind}
                    {d.size ? ` · ${d.size}` : ""} · {d.meta}
                  </p>
                  {d.renewsLabel ? (
                    <p
                      className={cn(
                        "mt-1.5 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium",
                        d.renewsSoon ? "tone-rose border-tone/30 bg-tone/10 text-tone" : "bg-muted/40 text-muted-foreground"
                      )}
                    >
                      <CalendarClock className="size-3" aria-hidden /> Renews {d.renewsLabel}
                    </p>
                  ) : null}
                </div>
                {canManage ? (
                  <button
                    type="button"
                    aria-label={`Remove ${d.title}`}
                    title="Remove"
                    disabled={isPending}
                    onClick={() =>
                      startTransition(async () => {
                        const r = await deleteSchoolDocument(d.id);
                        if (r.error) toast.error(r.error);
                        else toast.success(r.success);
                      })
                    }
                    className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : !canManage ? (
        <p className="text-sm text-muted-foreground">No files yet.</p>
      ) : null}

      {canManage ? (
        file ? (
          <form
            className="surface space-y-4 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              startTransition(async () => {
                const r = await addSchoolDocument(schoolId, { title: title || file.fileName.replace(/\.[^.]+$/, ""), kind, renewsOn, file });
                if (r.error) return void toast.error(r.error);
                toast.success(r.success);
                reset();
              });
            }}
          >
            <div className="flex items-center gap-2.5 rounded-lg bg-muted/50 px-3 py-2 text-sm">
              <FileText className="size-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-medium">{file.fileName}</span>
              <span className="text-xs text-emerald">Uploaded</span>
              <button
                type="button"
                onClick={reset}
                aria-label="Discard and choose a different file"
                title="Choose a different file"
                className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="doc-title">Name</Label>
              <Input id="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={file.fileName.replace(/\.[^.]+$/, "")} />
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <ChoiceGroup label="Type" value={kind} onChange={setKind} choices={Object.entries(KINDS).map(([value, label]) => ({ value: value as Kind, label }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="doc-renews">Renews on (optional)</Label>
              <Input id="doc-renews" type="date" value={renewsOn} onChange={(e) => setRenewsOn(e.target.value)} className="max-w-48" />
              <p className="text-xs text-muted-foreground">Billing gets a reminder 30 days before.</p>
            </div>
            <div className="flex gap-2">
              <Button type="submit" size="sm" loading={isPending}>
                Save file
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={reset}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-3 rounded-2xl border border-dashed px-4 py-4 sm:flex-row sm:items-center sm:gap-4">
            <span aria-hidden className="hidden size-9 shrink-0 items-center justify-center rounded-full bg-muted/60 text-subtle-foreground sm:flex">
              <UploadCloud className="size-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{documents.length ? "Add another file" : "No files yet"}</p>
              <p className="mt-0.5 text-[0.8125rem] text-pretty text-muted-foreground">
                Keep the signed agreement, purchase orders and quotes here. PDF, Word, Excel or a photo, one at a time.
              </p>
            </div>
            <UploadButton
              endpoint="platformDocumentUploader"
              appearance={{
                container: "items-start sm:items-end shrink-0",
                button:
                  "h-8 w-auto rounded-lg border bg-secondary px-3 text-sm font-medium text-secondary-foreground transition-colors hover:bg-accent after:bg-primary/40 focus-within:ring-3 focus-within:ring-ring/40 ut-uploading:cursor-wait",
                allowedContent: "hidden",
              }}
              content={{
                button: ({ ready, isUploading, uploadProgress }) => (isUploading ? `Uploading… ${uploadProgress}%` : ready ? "Choose a file" : "Getting ready…"),
              }}
              onClientUploadComplete={(res) => {
                const f = res[0];
                if (f) setFile({ fileName: f.name, fileUrl: f.ufsUrl, fileKey: f.key, fileSize: f.size });
              }}
              onUploadError={(error) => {
                toast.error(error.message);
              }}
            />
          </div>
        )
      ) : null}
    </div>
  );
}
