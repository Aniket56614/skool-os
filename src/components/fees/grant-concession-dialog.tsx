"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { grantConcession } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, Percent } from "lucide-react";

type ConcessionOption = { id: string; name: string; valueType: "FLAT" | "PERCENTAGE"; value: number };

export function GrantConcessionDialog({
  feeItemId,
  installmentLabel,
  concessions,
}: {
  feeItemId: string;
  installmentLabel: string;
  concessions: ConcessionOption[];
}) {
  const [open, setOpen] = useState(false);
  const [concessionId, setConcessionId] = useState("");
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function reset() {
    setConcessionId("");
    setRemarks("");
    setError(null);
  }

  function handleSubmit() {
    setError(null);
    if (!concessionId) {
      setError("Select a concession.");
      return;
    }
    startTransition(async () => {
      const result = await grantConcession({ feeItemId, concessionId, remarks: remarks.trim() || undefined });
      if (result.error) {
        setError(result.error);
        return;
      }
      toast.success(result.success);
      setOpen(false);
      reset();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Grant concession">
          <Percent className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Grant Concession — {installmentLabel}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          {error ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {concessions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No concessions configured yet. Add one under Fee Setup first.</p>
          ) : (
            <div className="space-y-2">
              <Label>Concession</Label>
              <Select value={concessionId} onValueChange={(v) => v && setConcessionId(v)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select concession" />
                </SelectTrigger>
                <SelectContent>
                  {concessions.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} ({c.valueType === "PERCENTAGE" ? `${c.value}%` : `₹${c.value.toLocaleString("en-IN")}`})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label>Remarks (optional)</Label>
            <Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <Button onClick={handleSubmit} disabled={isPending || concessions.length === 0}>
            {isPending ? "Granting…" : "Grant Concession"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
