"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { importStudents, type BulkImportRow, type BulkImportResult } from "@/actions/students";
import { headerToKey, STUDENT_COLUMNS } from "@/lib/import-columns";
import { readSpreadsheet } from "@/lib/read-spreadsheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ParentLoginRunSummary, useParentLoginRun } from "@/components/students/parent-logins";
import { Download, Upload, FileWarning } from "lucide-react";

function importSummary(r: BulkImportResult) {
  const parts = [`Added ${r.imported}`, `updated ${r.updated}`];
  if (r.unchanged > 0) parts.push(`${r.unchanged} unchanged`);
  return `${parts.join(", ")} student(s).`;
}

export function StudentImport({ canGiveLogins = false }: { canGiveLogins?: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<BulkImportRow[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [result, setResult] = useState<BulkImportResult | null>(null);
  const [isPending, startTransition] = useTransition();
  const [parentLogins, setParentLogins] = useState(false);
  const logins = useParentLoginRun();

  function handleFile(file: File) {
    setFileName(file.name);
    setResult(null);
    logins.reset();
    setRows([]);
    void readSpreadsheet(file, (h) => headerToKey(h, STUDENT_COLUMNS)).then(({ headers, records, errors }) => {
      // Only the admission number is always needed; the server says per row what a new student is missing.
      const missingKey = !headers.includes("admissionNumber");
      setRows(missingKey ? [] : (records as BulkImportRow[]));
      setParseErrors(missingKey ? ["Missing the Admission Number column. Use the template or a student export.", ...errors] : errors);
    });
  }

  function handleImport() {
    startTransition(async () => {
      const res = await importStudents(rows, { parentLogins: canGiveLogins && parentLogins });
      setResult(res);
      if (res.imported + res.updated > 0) {
        toast.success(importSummary(res));
        setRows([]);
        router.refresh();
      }
      if (res.parentLoginEmails.length > 0) await logins.run(res.parentLoginEmails);
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Download the template</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-sm text-muted-foreground">
            Use this template, or a student export from the Students list (it has the same columns). Class and section names must already exist in
            School Setup.
          </p>
          <p className="mb-3 text-sm text-muted-foreground">
            Rows whose admission number already exists update that student, so you can export, fill in roll numbers or
            contact details, and import the file back. Blank cells leave existing values as they are.
          </p>
          <Button asChild variant="outline" size="sm">
            <a href="/api/students/import-template">
              <Download className="h-4 w-4" /> Download template
            </a>
          </Button>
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
              }}
            />
          </label>

          {parseErrors.length > 0 ? (
            <Alert variant="destructive">
              <FileWarning className="h-4 w-4" />
              <AlertDescription>{parseErrors.join("; ")}</AlertDescription>
            </Alert>
          ) : null}

          {rows.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">{rows.length} row(s) ready to import.</p>
              <div className="max-h-64 overflow-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Admission No.</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Section</TableHead>
                      <TableHead>Roll No.</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.slice(0, 20).map((row, i) => (
                      <TableRow key={i}>
                        <TableCell>{row.admissionNumber}</TableCell>
                        <TableCell>
                          {row.firstName} {row.lastName}
                        </TableCell>
                        <TableCell>{row.className}</TableCell>
                        <TableCell>{row.sectionName}</TableCell>
                        <TableCell>{row.rollNumber}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {canGiveLogins ? (
                <div className="flex items-start gap-2.5">
                  <Checkbox id="parent-logins" checked={parentLogins} onCheckedChange={(checked) => setParentLogins(!!checked)} className="mt-0.5" />
                  <Label htmlFor="parent-logins" className="flex-col items-start gap-0.5 font-normal">
                    <span className="font-medium">Create parent logins</span>
                    <span className="text-xs text-muted-foreground">
                      Guardians with a Guardian Email get a login, emailed with a temporary password. One login covers all of a parent&apos;s children.
                    </span>
                  </Label>
                </div>
              ) : null}
              <Button onClick={handleImport} disabled={isPending}>
                {isPending ? "Importing…" : `Import ${rows.length} row(s)`}
              </Button>
            </>
          ) : null}

          {result ? (
            <div className="space-y-2">
              <Alert>
                <AlertDescription>
                  {importSummary(result)} {result.skipped.length} row(s) skipped.
                </AlertDescription>
              </Alert>
              {result.movedLogins.length > 0 ? (
                <div className="rounded-lg border p-3 text-sm text-muted-foreground">
                  {result.movedLogins.map((m) => (
                    <p key={m.email}>
                      {m.name} now signs in with {m.email}
                      {m.emailSent ? "; a new password was emailed there." : ". The email failed; use “Resend login” on the student's profile."}
                    </p>
                  ))}
                </div>
              ) : null}
              {result.skipped.length > 0 ? (
                <div className="max-h-48 overflow-auto rounded-lg border p-3 text-sm">
                  {result.skipped.map((s, i) => (
                    <p key={i} className="text-muted-foreground">
                      Row {s.row}: {s.reason}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {logins.state ? <ParentLoginRunSummary state={logins.state} running={logins.running} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}
