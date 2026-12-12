"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ImportResult } from "@/lib/import";
import { headerToKey, type ImportColumn } from "@/lib/import-columns";
import { readSpreadsheet } from "@/lib/read-spreadsheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Download, Upload, FileWarning } from "lucide-react";

export type CsvRecord = Record<string, string>;

/** Turns raw file records into the rows sent to the server, or explains why the file can't be used. */
export type CsvNormalizer<T> = (records: CsvRecord[], headers: string[]) => { rows: T[]; error?: string; summary?: string };

type PreviewColumn<T> = { header: string; cell: (row: T) => ReactNode };

/**
 * The shared "download template → upload Excel/CSV → preview → import" flow used by
 * every bulk-import screen. Rows are sent to the server in chunks so large
 * files (a year of attendance) stay under the server-action body limit and
 * the user sees progress; results from every chunk are merged into one report.
 */
export function CsvImporter<T, R extends ImportResult = ImportResult>({
  templateHref,
  templateControls,
  columns,
  instructions,
  normalize,
  previewColumns,
  onImport,
  noun,
  chunkSize = 500,
  renderResultExtra,
}: {
  templateHref: string;
  /** Extra controls next to the download button (e.g. a month picker). */
  templateControls?: ReactNode;
  /** Known columns: file headers matching a label or key are renamed to the key. */
  columns?: readonly ImportColumn[];
  instructions: ReactNode;
  normalize: CsvNormalizer<T>;
  previewColumns: PreviewColumn<T>[];
  onImport: (rows: T[]) => Promise<R>;
  /** Plural noun for the thing being imported, e.g. "staff members". */
  noun: string;
  chunkSize?: number;
  renderResultExtra?: (results: R[]) => ReactNode;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<T[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [results, setResults] = useState<R[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleFile(file: File) {
    setFileName(file.name);
    setResults([]);
    setRows([]);
    setSummary(null);
    void readSpreadsheet(file, columns ? (h) => headerToKey(h, columns) : undefined).then(({ headers, records, errors: readErrors }) => {
      const normalized = normalize(records, headers);
      setRows(normalized.rows);
      setSummary(normalized.summary ?? null);
      setErrors(normalized.error ? [normalized.error, ...readErrors] : readErrors);
    });
  }

  function handleImport() {
    startTransition(async () => {
      const collected: R[] = [];
      try {
        for (let i = 0; i < rows.length; i += chunkSize) {
          setProgress(i);
          collected.push(await onImport(rows.slice(i, i + chunkSize)));
          setResults([...collected]);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Import failed.");
      } finally {
        setProgress(null);
      }
      const imported = collected.reduce((n, r) => n + r.imported, 0);
      if (imported > 0) {
        toast.success(`Imported ${imported.toLocaleString("en-IN")} ${noun}.`);
        setRows([]);
        router.refresh();
      }
    });
  }

  const imported = results.reduce((n, r) => n + r.imported, 0);
  const skipped = results.flatMap((r) => r.skipped).sort((a, b) => a.row - b.row);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Download the template</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2 text-sm text-muted-foreground">{instructions}</div>
          <div className="flex flex-wrap items-center gap-2">
            {templateControls}
            <Button asChild variant="outline" size="sm">
              <a href={templateHref}>
                <Download className="h-4 w-4" /> Download template
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Upload your file</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center hover:bg-accent/50">
            <Upload className="h-6 w-6 text-muted-foreground" />
            <span className="text-sm font-medium">{fileName ?? "Click to choose an Excel (.xlsx) or CSV file"}</span>
            <input
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
                e.target.value = "";
              }}
            />
          </label>

          {errors.length > 0 ? (
            <Alert variant="destructive">
              <FileWarning className="h-4 w-4" />
              <AlertDescription>{errors.slice(0, 5).join("; ")}</AlertDescription>
            </Alert>
          ) : null}

          {rows.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">
                {summary ?? `${rows.length.toLocaleString("en-IN")} row(s) ready to import.`}
              </p>
              <div className="max-h-64 overflow-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {previewColumns.map((c) => (
                        <TableHead key={c.header}>{c.header}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.slice(0, 20).map((row, i) => (
                      <TableRow key={i}>
                        {previewColumns.map((c) => (
                          <TableCell key={c.header}>{c.cell(row)}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {rows.length > 20 ? (
                <p className="text-xs text-muted-foreground">Showing the first 20 rows.</p>
              ) : null}
              <Button onClick={handleImport} disabled={isPending}>
                {progress !== null
                  ? `Importing… ${progress.toLocaleString("en-IN")} / ${rows.length.toLocaleString("en-IN")}`
                  : `Import ${rows.length.toLocaleString("en-IN")} row(s)`}
              </Button>
            </>
          ) : null}

          {results.length > 0 ? (
            <div className="space-y-2">
              <Alert>
                <AlertDescription>
                  Imported {imported.toLocaleString("en-IN")} {noun}. {skipped.length} row(s) skipped.
                </AlertDescription>
              </Alert>
              {renderResultExtra?.(results)}
              {skipped.length > 0 ? (
                <div className="max-h-48 overflow-auto rounded-lg border p-3 text-sm">
                  {skipped.map((s, i) => (
                    <p key={i} className="text-muted-foreground">
                      Row {s.row}: {s.reason}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
