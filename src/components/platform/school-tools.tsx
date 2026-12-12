"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { cancelSchoolDeletion } from "@/actions/platform";
import { copySchoolSetup, resendLoggedEmail, type SetupPart } from "@/actions/platform-admin";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

const PARTS: { value: SetupPart; label: string }[] = [
  { value: "classes", label: "Classes & sections" },
  { value: "subjects", label: "Departments & subjects" },
  { value: "periods", label: "Bell schedule (periods)" },
  { value: "leaveTypes", label: "Leave types" },
  { value: "feeCategories", label: "Fee categories" },
];

export function CopySetupForm({ schoolId, sources }: { schoolId: string; sources: { id: string; name: string }[] }) {
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [parts, setParts] = useState<SetupPart[]>(PARTS.map((p) => p.value));
  const [isPending, startTransition] = useTransition();

  if (sources.length === 0) return <p className="text-sm text-muted-foreground">There are no other schools to copy from yet.</p>;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await copySchoolSetup(schoolId, sourceId, parts);
          if (result.error) toast.error(result.error);
          else toast.success(result.success);
        });
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="copy-source">Copy from</Label>
        <select
          id="copy-source"
          value={sourceId}
          onChange={(e) => setSourceId(e.target.value)}
          className="h-9 w-full max-w-sm rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {PARTS.map((p) => (
          <label key={p.value} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-primary"
              checked={parts.includes(p.value)}
              onChange={(e) => setParts((prev) => (e.target.checked ? [...prev, p.value] : prev.filter((x) => x !== p.value)))}
            />
            {p.label}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Existing records with the same name are kept. Periods are only replaced while no timetable uses them.</p>
      <Button type="submit" size="sm" loading={isPending} disabled={parts.length === 0}>
        Copy setup
      </Button>
    </form>
  );
}

export function ExportDataButton({ schoolId }: { schoolId: string }) {
  return (
    <Button asChild size="sm" variant="outline">
      <a href={`/api/platform/schools/${schoolId}/export`} download>
        <Download /> Export all data (ZIP)
      </a>
    </Button>
  );
}

export function CancelDeletionButton({ schoolId }: { schoolId: string }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      loading={isPending}
      onClick={() =>
        startTransition(async () => {
          const result = await cancelSchoolDeletion(schoolId);
          if (result.error) toast.error(result.error);
          else toast.success("Deletion cancelled.");
        })
      }
    >
      Cancel deletion
    </Button>
  );
}

export function ResendEmailButton({ logId }: { logId: string }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      loading={isPending}
      onClick={() =>
        startTransition(async () => {
          const result = await resendLoggedEmail(logId);
          if (result.error) return void toast.error(result.error);
          if (result.emailSent === false && result.tempPassword) {
            toast.warning(`Still couldn't send. New temporary password for ${result.email}: ${result.tempPassword}`, { duration: 20_000 });
          } else toast.success(result.success ?? "Sent.");
        })
      }
    >
      Re-send
    </Button>
  );
}
