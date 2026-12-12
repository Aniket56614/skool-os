"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addCustomFeeItem } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { AlertCircle, Plus } from "lucide-react";

type Option = { id: string; name: string };

export function AddFeeItemDialog({
  studentId,
  academicYearId,
  categories,
}: {
  studentId: string;
  academicYearId: string;
  categories: Option[];
}) {
  const [open, setOpen] = useState(false);
  const [feeCategoryId, setFeeCategoryId] = useState("");
  const [installmentLabel, setInstallmentLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function reset() {
    setFeeCategoryId("");
    setInstallmentLabel("");
    setAmount("");
    setDueDate("");
    setRemarks("");
    setError(null);
  }

  function handleSubmit() {
    setError(null);
    if (!feeCategoryId || !installmentLabel.trim() || !amount || !dueDate) {
      setError("Fill in category, label, amount and due date.");
      return;
    }
    startTransition(async () => {
      const result = await addCustomFeeItem({
        studentId,
        academicYearId,
        feeCategoryId,
        installmentLabel: installmentLabel.trim(),
        amount: Number(amount),
        dueDate,
        remarks: remarks.trim() || undefined,
      });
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
        <Button variant="outline" size="sm">
          <Plus className="h-4 w-4" /> Add Fee Item
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add One-off Fee Item</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          {error ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-2">
            <Label>Category</Label>
            <Select value={feeCategoryId} onValueChange={(v) => v && setFeeCategoryId(v)}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select category" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Label</Label>
              <Input placeholder="e.g. Transport Fee" value={installmentLabel} onChange={(e) => setInstallmentLabel(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Amount</Label>
              <Input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Due Date</Label>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Remarks (optional)</Label>
            <Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <Button onClick={handleSubmit} disabled={isPending}>
            {isPending ? "Adding…" : "Add Fee Item"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
