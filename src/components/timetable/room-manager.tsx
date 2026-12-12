"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteRoom, upsertRoom } from "@/actions/timetable";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Pencil } from "lucide-react";

export type RoomRow = { id: string; name: string; capacity: number | null };

function RoomFormDialog({ room, trigger }: { room?: RoomRow; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState(room?.name ?? "");
  const [capacity, setCapacity] = useState(room?.capacity ? String(room.capacity) : "");

  function handleSave() {
    if (!name.trim()) {
      toast.error("Name is required.");
      return;
    }
    startTransition(async () => {
      const result = await upsertRoom({ id: room?.id, name, capacity: capacity ? Number(capacity) : undefined });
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
          <DialogTitle>{room ? "Edit Room" : "New Room"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Capacity (optional)</Label>
            <Input type="number" min={0} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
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

export function RoomManager({ rooms }: { rooms: RoomRow[] }) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <RoomFormDialog
          trigger={
            <Button size="sm">
              <Plus className="h-4 w-4" /> New Room
            </Button>
          }
        />
      </div>
      <div className="surface overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Capacity</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rooms.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{r.name}</TableCell>
                <TableCell>{r.capacity ?? "—"}</TableCell>
                <TableCell className="text-right">
                  <RoomFormDialog
                    room={r}
                    trigger={
                      <Button size="icon-sm" variant="ghost" aria-label={`Edit ${r.name}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    }
                  />
                  <ConfirmActionButton
                    label={`Delete ${r.name}`}
                    confirmMessage={`Delete room "${r.name}"? Lessons and exam papers using it will stay scheduled, just without a room.`}
                    action={() => deleteRoom(r.id)}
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
