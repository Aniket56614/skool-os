"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteTimetablePeriod, upsertTimetablePeriod } from "@/actions/timetable";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Pencil } from "lucide-react";

export type PeriodRow = {
  id: string;
  name: string;
  order: number;
  startTime: string;
  endTime: string;
  isBreak: boolean;
};

function PeriodFormDialog({ period, nextOrder, trigger }: { period?: PeriodRow; nextOrder: number; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState(period?.name ?? "");
  const [order, setOrder] = useState(String(period?.order ?? nextOrder));
  const [startTime, setStartTime] = useState(period?.startTime ?? "08:00");
  const [endTime, setEndTime] = useState(period?.endTime ?? "08:45");
  const [isBreak, setIsBreak] = useState(period?.isBreak ?? false);

  function handleSave() {
    if (!name.trim()) {
      toast.error("Name is required.");
      return;
    }
    startTransition(async () => {
      const result = await upsertTimetablePeriod({
        id: period?.id,
        name,
        order: Number(order),
        startTime,
        endTime,
        isBreak,
      });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Saved.");
        setOpen(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{period ? "Edit Period" : "New Period"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Order</Label>
              <Input type="number" min={1} value={order} onChange={(e) => setOrder(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Start Time</Label>
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>End Time</Label>
              <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Switch checked={isBreak} onCheckedChange={setIsBreak} />
            <Label>This is a break (not a teaching period)</Label>
          </div>
        </div>
        <DialogFooter>
          <Button disabled={isPending} onClick={handleSave}>
            {isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PeriodManager({ periods }: { periods: PeriodRow[] }) {
  const nextOrder = periods.length > 0 ? Math.max(...periods.map((p) => p.order)) + 1 : 1;

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <PeriodFormDialog
          nextOrder={nextOrder}
          trigger={
            <Button size="sm">
              <Plus className="h-4 w-4" /> New Period
            </Button>
          }
        />
      </div>
      <div className="surface overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Time</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {periods.map((p) => (
              <TableRow key={p.id}>
                <TableCell>{p.order}</TableCell>
                <TableCell className="font-medium">{p.name}</TableCell>
                <TableCell className="text-muted-foreground">
                  {p.startTime}–{p.endTime}
                </TableCell>
                <TableCell>{p.isBreak ? <Badge variant="secondary">Break</Badge> : <Badge variant="outline">Teaching</Badge>}</TableCell>
                <TableCell className="text-right">
                  <PeriodFormDialog
                    period={p}
                    nextOrder={nextOrder}
                    trigger={
                      <Button size="icon-sm" variant="ghost" aria-label={`Edit ${p.name}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    }
                  />
                  <ConfirmActionButton
                    label={`Delete ${p.name}`}
                    confirmMessage={`Delete "${p.name}"? Every lesson scheduled in this period, in every class timetable, will be removed too. This can't be undone.`}
                    action={() => deleteTimetablePeriod(p.id)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
