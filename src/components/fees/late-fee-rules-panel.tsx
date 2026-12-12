"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createLateFeeRule, deleteLateFeeRule, updateLateFeeRule } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState } from "@/components/shared/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlarmClockOff, Pencil, Trash2 } from "lucide-react";
import type { FeeValueType } from "@prisma/client";

type LateFeeRule = {
  id: string;
  name: string;
  gracePeriodDays: number;
  valueType: FeeValueType;
  value: number;
  isActive: boolean;
};

function EditRuleDialog({ rule }: { rule: LateFeeRule }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(rule.name);
  const [gracePeriodDays, setGracePeriodDays] = useState(String(rule.gracePeriodDays));
  const [valueType, setValueType] = useState<FeeValueType>(rule.valueType);
  const [value, setValue] = useState(String(rule.value));
  const [isActive, setIsActive] = useState(rule.isActive);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    startTransition(async () => {
      const result = await updateLateFeeRule(rule.id, {
        name: name.trim(),
        gracePeriodDays: Number(gracePeriodDays) || 0,
        valueType,
        value: Number(value),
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
        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${rule.name}`}>
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit late fee rule</DialogTitle>
          <DialogDescription>Applies the next time late fees are applied. Late fees already charged aren&apos;t recalculated.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label>Grace days</Label>
              <Input type="number" min="0" value={gracePeriodDays} onChange={(e) => setGracePeriodDays(e.target.value)} />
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
          <div className="flex items-start gap-2">
            <Switch checked={isActive} onCheckedChange={setIsActive} />
            <div>
              <Label>Active</Label>
              <p className="text-xs text-muted-foreground">Only active rules are used when late fees are applied.</p>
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

export function LateFeeRulesPanel({ rules }: { rules: LateFeeRule[] }) {
  const [name, setName] = useState("");
  const [gracePeriodDays, setGracePeriodDays] = useState("0");
  const [valueType, setValueType] = useState<FeeValueType>("FLAT");
  const [value, setValue] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleAdd() {
    if (!name.trim() || !value) return;
    startTransition(async () => {
      const result = await createLateFeeRule({
        name: name.trim(),
        gracePeriodDays: Number(gracePeriodDays) || 0,
        valueType,
        value: Number(value),
      });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success);
        setName("");
        setGracePeriodDays("0");
        setValue("");
      }
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      const result = await deleteLateFeeRule(id);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        When &quot;Apply Late Fees&quot; is run, the oldest active rule below is used for every overdue item.
      </p>
      {rules.length === 0 ? (
        <EmptyState icon={AlarmClockOff} title="No late fee rules yet" />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Grace Period</TableHead>
                <TableHead>Penalty</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">
                    {r.name}
                    {!r.isActive ? <Badge variant="secondary" className="ml-2">Inactive</Badge> : null}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.gracePeriodDays} day(s)</TableCell>
                  <TableCell className="text-muted-foreground">
                    {r.valueType === "PERCENTAGE" ? `${r.value}%` : `₹${Number(r.value).toLocaleString("en-IN")}`}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <EditRuleDialog key={`${r.id}-${r.name}-${r.value}-${r.gracePeriodDays}-${r.isActive}`} rule={r} />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={isPending}
                      onClick={() => handleDelete(r.id)}
                      aria-label={`Delete ${r.name}`}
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
        <Input placeholder="e.g. Standard Late Fee" value={name} onChange={(e) => setName(e.target.value)} className="sm:w-48" />
        <Input
          type="number"
          min="0"
          placeholder="Grace days"
          value={gracePeriodDays}
          onChange={(e) => setGracePeriodDays(e.target.value)}
          className="sm:w-28"
        />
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
