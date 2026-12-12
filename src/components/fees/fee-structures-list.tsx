"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  addFeeStructureItem,
  deleteFeeStructure,
  deleteFeeStructureItem,
  generateFeeItems,
  renameFeeStructure,
  updateFeeStructureItem,
} from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Layers, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";

type Option = { id: string; name: string; isActive: boolean };

type StructureItem = {
  id: string;
  feeCategoryId: string;
  feeCategoryName: string;
  installmentLabel: string;
  amount: number;
  dueDate: string;
  /** yyyy-mm-dd, for the edit form. */
  dueDateIso: string;
};

type Structure = {
  id: string;
  name: string;
  className: string;
  academicYearName: string;
  items: StructureItem[];
};

export function FeeStructuresList({ structures, categories }: { structures: Structure[]; categories: Option[] }) {
  if (structures.length === 0) {
    return <EmptyState icon={Layers} title="No fee structures yet" description="Create one to define class-wise installments and due dates." />;
  }

  return (
    <div className="space-y-4">
      {structures.map((structure) => (
        <StructureCard key={structure.id} structure={structure} categories={categories} />
      ))}
    </div>
  );
}

function RenameStructureDialog({ structure }: { structure: Structure }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(structure.name);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    startTransition(async () => {
      const result = await renameFeeStructure(structure.id, name.trim());
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success);
        setOpen(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Rename ${structure.name}`}>
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename fee structure</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <Label>Name</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <DialogFooter>
          <Button disabled={isPending || !name.trim()} onClick={handleSave}>
            {isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditInstallmentDialog({ item, categories }: { item: StructureItem; categories: Option[] }) {
  const [open, setOpen] = useState(false);
  const [feeCategoryId, setFeeCategoryId] = useState(item.feeCategoryId);
  const [installmentLabel, setInstallmentLabel] = useState(item.installmentLabel);
  const [amount, setAmount] = useState(String(item.amount));
  const [dueDate, setDueDate] = useState(item.dueDateIso);
  const [isPending, startTransition] = useTransition();
  // Retired categories can't be picked, except the one this installment already uses.
  const options = categories.filter((c) => c.isActive || c.id === item.feeCategoryId);

  function handleSave() {
    startTransition(async () => {
      const result = await updateFeeStructureItem(item.id, { feeCategoryId, installmentLabel: installmentLabel.trim(), amount: Number(amount), dueDate });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success);
        setOpen(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${item.installmentLabel}`}>
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit installment</DialogTitle>
          <DialogDescription>
            Student fees already generated from this installment are updated too, unless something has been paid, waived or added to them.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Category</Label>
            <Select value={feeCategoryId} onValueChange={(v) => v && setFeeCategoryId(v)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Label</Label>
            <Input value={installmentLabel} onChange={(e) => setInstallmentLabel(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Amount</Label>
            <Input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Due date</Label>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button disabled={isPending || !installmentLabel.trim() || !amount || !dueDate} onClick={handleSave}>
            {isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StructureCard({ structure, categories }: { structure: Structure; categories: Option[] }) {
  const [showAdd, setShowAdd] = useState(false);
  const [feeCategoryId, setFeeCategoryId] = useState("");
  const [installmentLabel, setInstallmentLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleGenerate() {
    startTransition(async () => {
      const result = await generateFeeItems(structure.id);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  function handleDeleteStructure() {
    startTransition(async () => {
      const result = await deleteFeeStructure(structure.id);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  function handleDeleteItem(itemId: string) {
    startTransition(async () => {
      const result = await deleteFeeStructureItem(itemId);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  function handleAddItem() {
    if (!feeCategoryId || !installmentLabel.trim() || !amount || !dueDate) return;
    startTransition(async () => {
      const result = await addFeeStructureItem(structure.id, {
        feeCategoryId,
        installmentLabel: installmentLabel.trim(),
        amount: Number(amount),
        dueDate,
      });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success);
        setFeeCategoryId("");
        setInstallmentLabel("");
        setAmount("");
        setDueDate("");
        setShowAdd(false);
      }
    });
  }

  const total = structure.items.reduce((sum, i) => sum + i.amount, 0);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div className="min-w-0">
          <CardTitle className="text-base">{structure.name}</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {structure.className} · {structure.academicYearName} · Total ₹{total.toLocaleString("en-IN")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RenameStructureDialog key={structure.name} structure={structure} />
          <Button variant="outline" size="sm" disabled={isPending} onClick={handleGenerate}>
            <RefreshCw className="h-3.5 w-3.5" /> Generate Items
          </Button>
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="ghost" size="icon-sm" disabled={isPending} />}>
              <Trash2 className="h-3.5 w-3.5 text-destructive" />
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this fee structure?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes &quot;{structure.name}&quot; and its installments. Fee items already generated for students are not affected.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleDeleteStructure}>Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {structure.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No installments yet.</p>
        ) : (
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Installment</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Due Date</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {structure.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.installmentLabel}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{item.feeCategoryName}</Badge>
                    </TableCell>
                    <TableCell>₹{item.amount.toLocaleString("en-IN")}</TableCell>
                    <TableCell className="text-muted-foreground">{item.dueDate}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <EditInstallmentDialog
                        key={`${item.id}-${item.amount}-${item.dueDateIso}-${item.installmentLabel}-${item.feeCategoryId}`}
                        item={item}
                        categories={categories}
                      />
                      <Button variant="ghost" size="icon-sm" disabled={isPending} aria-label={`Delete ${item.installmentLabel}`} onClick={() => handleDeleteItem(item.id)}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {showAdd ? (
          <div className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:flex-wrap sm:items-center">
            <Select value={feeCategoryId} onValueChange={(v) => v && setFeeCategoryId(v)}>
              <SelectTrigger className="sm:w-40">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                {categories.filter((c) => c.isActive).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              placeholder="Label, e.g. Term 2"
              value={installmentLabel}
              onChange={(e) => setInstallmentLabel(e.target.value)}
              className="sm:w-40"
            />
            <Input type="number" min="0" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className="sm:w-28" />
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="sm:w-40" />
            <Button size="sm" disabled={isPending} onClick={handleAddItem}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setShowAdd(true)}>
            <Plus className="h-3.5 w-3.5" /> Add Installment
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
