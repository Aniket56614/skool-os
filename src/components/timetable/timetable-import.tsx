"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Download, FileWarning, Upload, CheckCircle2 } from "lucide-react";
import { importTimetable, previewTimetableImport, type TimetableImportPreview } from "@/actions/timetable-import";
import { readXlsxSheets } from "@/lib/read-spreadsheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

type Sheets = { name: string; rows: string[][] }[];
type Mode = "replace" | "fill";

// Matches the server's limits; a timetable is far smaller than this.
const clip = (sheets: Sheets): Sheets =>
  sheets.slice(0, 300).map((s) => ({
    name: s.name.slice(0, 100),
    rows: s.rows.slice(0, 80).map((r) => r.slice(0, 30).map((c) => (c ?? "").slice(0, 300))),
  }));

export function TimetableImport() {
  const router = useRouter();
  const [fileName, setFileName] = useState<string | null>(null);
  const [sheets, setSheets] = useState<Sheets | null>(null);
  const [mode, setMode] = useState<Mode>("replace");
  const [preview, setPreview] = useState<TimetableImportPreview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function check(next: Sheets, nextMode: Mode) {
    startTransition(async () => {
      const res = await previewTimetableImport({ sheets: next, mode: nextMode });
      if (res.error) toast.error(res.error);
      setPreview(res);
    });
  }

  async function handleFile(file: File) {
    setFileName(file.name);
    setPreview(null);
    setDone(null);
    if (!/\.xlsx$/i.test(file.name)) {
      toast.error("Upload the timetable as an Excel (.xlsx) file: one sheet per section.");
      return;
    }
    try {
      const read = clip(await readXlsxSheets(new Uint8Array(await file.arrayBuffer())));
      setSheets(read);
      check(read, mode);
    } catch {
      toast.error("Couldn't read this Excel file. Save it as .xlsx and try again.");
    }
  }

  function handleImport() {
    if (!sheets) return;
    startTransition(async () => {
      const res = await importTimetable({ sheets, mode });
      setPreview(res);
      if (res.error) toast.error(res.error);
      else {
        const msg = `${res.success}${res.planRows ? ` Teaching plans filled in for ${res.planRows} subject${res.planRows === 1 ? "" : "s"}.` : ""}`;
        toast.success(res.success ?? "Imported.");
        setDone(msg);
        setSheets(null);
        router.refresh();
      }
    });
  }

  const total = preview?.sections.reduce((n, s) => n + s.periods, 0) ?? 0;
  const errors = preview?.problems.filter((p) => p.level === "error") ?? [];
  const warnings = preview?.problems.filter((p) => p.level === "warning") ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Get the template</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            One sheet per section, with your days across the top and periods down the side. Fill each cell as{" "}
            <strong className="text-foreground">Subject / Teacher</strong>, e.g. <code>Maths / Rahul Sharma</code>. Add{" "}
            <code>/ Room</code> at the end if you use rooms.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Subject: name or code. Teacher: name or employee ID.</li>
            <li>The teacher can be left out when the section&apos;s plan, or only one teacher, covers that subject.</li>
            <li>Already have your timetable in Excel? Paste each class&apos;s grid into its sheet.</li>
          </ul>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild variant="outline" size="sm">
              <a href="/api/timetable/export?blank=1">
                <Download className="h-4 w-4" /> Download template
              </a>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href="/api/timetable/export">
                <Download className="h-4 w-4" /> Export current timetable
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Upload and check</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-medium">Sections in the file</legend>
            {(
              [
                ["replace", "Replace their timetable", "Each section in the file starts from empty. Sections not in the file aren't touched."],
                ["fill", "Keep what's there, add the rest", "Periods already set stay; the file only fills empty ones."],
              ] as const
            ).map(([value, title, hint]) => (
              <label key={value} className={cn("flex cursor-pointer gap-3 rounded-lg border p-3", mode === value && "border-primary bg-primary/8")}>
                <input
                  type="radio"
                  name="mode"
                  className="mt-1 accent-primary"
                  checked={mode === value}
                  onChange={() => {
                    setMode(value);
                    if (sheets) check(sheets, value);
                  }}
                />
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center hover:bg-accent/50">
            <Upload className="h-6 w-6 text-muted-foreground" />
            <span className="text-sm font-medium">{fileName ?? "Click to choose the timetable (.xlsx)"}</span>
            <input
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
                e.target.value = "";
              }}
            />
          </label>

          {isPending && !preview ? <p className="text-sm text-muted-foreground">Checking the file…</p> : null}

          {done ? (
            <Alert>
              <CheckCircle2 className="h-4 w-4" />
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>{done}</span>
                <Button asChild size="sm" variant="outline">
                  <Link href="/timetable">Open timetable</Link>
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {preview && preview.sections.length > 0 ? (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Section</TableHead>
                    <TableHead>Sheet</TableHead>
                    <TableHead className="text-right">{done ? "Imported" : "Periods to import"}</TableHead>
                    {mode === "replace" ? <TableHead className="text-right">Replacing</TableHead> : null}
                    <TableHead className="text-right">Problems</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.sections.map((s) => (
                    <TableRow key={s.sectionId}>
                      <TableCell className="font-medium">{s.label}</TableCell>
                      <TableCell className="text-muted-foreground">{s.sheet}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.periods}</TableCell>
                      {mode === "replace" ? <TableCell className="text-right text-muted-foreground tabular-nums">{s.replacing}</TableCell> : null}
                      <TableCell className={cn("text-right tabular-nums", s.errors > 0 ? "text-destructive" : "text-muted-foreground")}>{s.errors}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}

          {errors.length > 0 ? (
            <Alert variant="destructive">
              <FileWarning className="h-4 w-4" />
              <AlertDescription>
                <p className="mb-1 font-medium">
                  {errors.length} cell{errors.length === 1 ? "" : "s"} can&apos;t be imported{done ? "" : " and will be skipped"}:
                </p>
                <ul className="max-h-56 space-y-0.5 overflow-y-auto">
                  {errors.map((p, i) => (
                    <li key={i}>
                      {p.sheet ? <strong>{p.sheet}{p.cell ? ` ${p.cell}` : ""}: </strong> : null}
                      {p.message}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          {warnings.length > 0 ? (
            <div className="max-h-48 overflow-y-auto rounded-lg border p-3 text-sm text-muted-foreground">
              {warnings.map((p, i) => (
                <p key={i}>
                  {p.sheet ? <span className="font-medium text-foreground">{p.sheet}{p.cell ? ` ${p.cell}` : ""}: </span> : null}
                  {p.message}
                </p>
              ))}
            </div>
          ) : null}

          {preview && !done && total > 0 ? (
            <Button onClick={handleImport} disabled={isPending}>
              {isPending ? "Importing…" : `Import ${total} period${total === 1 ? "" : "s"}`}
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
