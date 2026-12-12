"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createFeeStructure } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { AlertCircle, Plus, Trash2 } from "lucide-react";

type Option = { id: string; name: string };

type DraftItem = {
  key: string;
  feeCategoryId: string;
  installmentLabel: string;
  amount: string;
  dueDate: string;
};

function emptyItem(): DraftItem {
  return { key: crypto.randomUUID(), feeCategoryId: "", installmentLabel: "", amount: "", dueDate: "" };
}

export function FeeStructureForm({ classes, academicYears, categories }: { classes: Option[]; academicYears: Option[]; categories: Option[] }) {
  const [open, setOpen] = useState(false);
  const [classId, setClassId] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [name, setName] = useState("");
  const [items, setItems] = useState<DraftItem[]>([emptyItem()]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function updateItem(key: string, patch: Partial<DraftItem>) {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  }

  function reset() {
    setClassId("");
    setAcademicYearId("");
    setName("");
    setItems([emptyItem()]);
    setError(null);
  }

  function handleSubmit() {
    setError(null);
    if (!classId || !academicYearId || !name.trim()) {
      setError("Fill in the class, academic year and name.");
      return;
    }
    if (items.some((it) => !it.feeCategoryId || !it.installmentLabel.trim() || !it.amount || !it.dueDate)) {
      setError("Every installment needs a category, label, amount and due date.");
      return;
    }

    startTransition(async () => {
      const result = await createFeeStructure({
        classId,
        academicYearId,
        name: name.trim(),
        items: items.map((it) => ({
          feeCategoryId: it.feeCategoryId,
          installmentLabel: it.installmentLabel.trim(),
          amount: Number(it.amount),
          dueDate: it.dueDate,
        })),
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
        <Button size="sm">
          <Plus className="h-4 w-4" /> New Fee Structure
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New Fee Structure</DialogTitle>
        </DialogHeader>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
          {error ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Class</Label>
              <Select value={classId} onValueChange={(v) => v && setClassId(v)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select class" />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Academic Year</Label>
              <Select value={academicYearId} onValueChange={(v) => v && setAcademicYearId(v)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select year" />
                </SelectTrigger>
                <SelectContent>
                  {academicYears.map((y) => (
                    <SelectItem key={y.id} value={y.id}>
                      {y.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Structure Name</Label>
            <Input placeholder="e.g. Class 5 Fee Structure 2025-26" value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Installments</Label>
              <Button type="button" variant="outline" size="sm" onClick={() => setItems((prev) => [...prev, emptyItem()])}>
                <Plus className="h-3.5 w-3.5" /> Add Installment
              </Button>
            </div>
            <div className="space-y-3">
              {items.map((item, idx) => (
                <div key={item.key} className="space-y-2 rounded-lg border p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">Installment {idx + 1}</span>
                    {items.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setItems((prev) => prev.filter((it) => it.key !== item.key))}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Select value={item.feeCategoryId} onValueChange={(v) => v && updateItem(item.key, { feeCategoryId: v })}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Category" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      placeholder="Label, e.g. Term 1"
                      value={item.installmentLabel}
                      onChange={(e) => updateItem(item.key, { installmentLabel: e.target.value })}
                    />
                    <Input
                      type="number"
                      min="0"
                      placeholder="Amount"
                      value={item.amount}
                      onChange={(e) => updateItem(item.key, { amount: e.target.value })}
                    />
                    <Input type="date" value={item.dueDate} onChange={(e) => updateItem(item.key, { dueDate: e.target.value })} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={handleSubmit} disabled={isPending}>
            {isPending ? "Creating…" : "Create Fee Structure"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
