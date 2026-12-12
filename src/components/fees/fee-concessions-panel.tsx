"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createFeeConcession, deleteFeeConcession, updateFeeConcession } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState } from "@/components/shared/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Pencil, Percent, Trash2 } from "lucide-react";
import type { FeeConcessionType, FeeValueType } from "@prisma/client";

type FeeConcession = {
  id: string;
  name: string;
  type: FeeConcessionType;
  valueType: FeeValueType;
  value: number;
  description: string | null;
  isActive: boolean;
};

function EditConcessionDialog({ concession }: { concession: FeeConcession }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(concession.name);
  const [type, setType] = useState<FeeConcessionType>(concession.type);
  const [valueType, setValueType] = useState<FeeValueType>(concession.valueType);
  const [value, setValue] = useState(String(concession.value));
  const [description, setDescription] = useState(concession.description ?? "");
  const [isActive, setIsActive] = useState(concession.isActive);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    startTransition(async () => {
      const result = await updateFeeConcession(concession.id, {
        name: name.trim(),
        type,
        valueType,
        value: Number(value),
        description: description.trim() || undefined,
        isActive,
      });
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
        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${concession.name}`}>
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit concession</DialogTitle>
          <DialogDescription>Changes apply to new grants. Students who already have this concession keep the amount they were given.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={type} onValueChange={(v) => v && setType(v as FeeConcessionType)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DISCOUNT">Discount</SelectItem>
                  <SelectItem value="SCHOLARSHIP">Scholarship</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Value type</Label>
              <Select value={valueType} onValueChange={(v) => v && setValueType(v as FeeValueType)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="FLAT">Flat ₹</SelectItem>
                  <SelectItem value="PERCENTAGE">Percentage</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Value</Label>
              <Input type="number" min="0" value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Description</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="flex items-start gap-2">
            <Switch checked={isActive} onCheckedChange={setIsActive} />
            <div>
              <Label>Active</Label>
              <p className="text-xs text-muted-foreground">Inactive concessions can&apos;t be granted or requested.</p>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button disabled={isPending || !name.trim() || !value} onClick={handleSave}>
            {isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FeeConcessionsPanel({ concessions }: { concessions: FeeConcession[] }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<FeeConcessionType>("DISCOUNT");
  const [valueType, setValueType] = useState<FeeValueType>("FLAT");
  const [value, setValue] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleAdd() {
    if (!name.trim() || !value) return;
    startTransition(async () => {
      const result = await createFeeConcession({ name: name.trim(), type, valueType, value: Number(value) });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success);
        setName("");
        setValue("");
      }
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      const result = await deleteFeeConcession(id);
      if (result.error) toast.error(`${result.error} Mark it inactive instead.`);
      else toast.success(result.success);
    });
  }

  return (
    <div className="space-y-4">
      {concessions.length === 0 ? (
        <EmptyState icon={Percent} title="No concessions yet" description="Discounts and scholarships you can grant to students." />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Value</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {concessions.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    {c.name}
                    {!c.isActive ? <Badge variant="secondary" className="ml-2">Inactive</Badge> : null}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{c.type === "SCHOLARSHIP" ? "Scholarship" : "Discount"}</Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {c.valueType === "PERCENTAGE" ? `${c.value}%` : `₹${Number(c.value).toLocaleString("en-IN")}`}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <EditConcessionDialog key={`${c.id}-${c.name}-${c.value}-${c.isActive}`} concession={c} />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={isPending}
                      onClick={() => handleDelete(c.id)}
                      aria-label={`Delete ${c.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex max-w-3xl flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Input placeholder="e.g. Sibling Discount" value={name} onChange={(e) => setName(e.target.value)} className="sm:w-48" />
        <Select value={type} onValueChange={(v) => v && setType(v as FeeConcessionType)}>
          <SelectTrigger className="sm:w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="DISCOUNT">Discount</SelectItem>
            <SelectItem value="SCHOLARSHIP">Scholarship</SelectItem>
          </SelectContent>
        </Select>
        <Select value={valueType} onValueChange={(v) => v && setValueType(v as FeeValueType)}>
          <SelectTrigger className="sm:w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="FLAT">Flat ₹</SelectItem>
            <SelectItem value="PERCENTAGE">Percentage</SelectItem>
          </SelectContent>
        </Select>
        <Input
          type="number"
          min="0"
          placeholder="Value"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="sm:w-28"
        />
        <Button onClick={handleAdd} disabled={isPending || !name.trim() || !value}>
          Add
        </Button>
      </div>
    </div>
  );
}
