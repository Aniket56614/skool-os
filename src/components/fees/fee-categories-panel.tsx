"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createFeeCategory, deleteFeeCategory, updateFeeCategory } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Pencil, Tag, Trash2 } from "lucide-react";

type FeeCategory = { id: string; name: string; description: string | null; isActive: boolean };

function EditCategoryDialog({ category }: { category: FeeCategory }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(category.name);
  const [description, setDescription] = useState(category.description ?? "");
  const [isActive, setIsActive] = useState(category.isActive);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    startTransition(async () => {
      const result = await updateFeeCategory(category.id, { name: name.trim(), description: description.trim() || undefined, isActive });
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
        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${category.name}`}>
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit fee category</DialogTitle>
          <DialogDescription>Renaming updates every fee that uses this category.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Description</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="flex items-start gap-2">
            <Switch checked={isActive} onCheckedChange={setIsActive} />
            <div>
              <Label>Active</Label>
              <p className="text-xs text-muted-foreground">Inactive categories stay on existing fees but can&apos;t be picked for new ones.</p>
            </div>
          </div>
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

export function FeeCategoriesPanel({ categories }: { categories: FeeCategory[] }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleAdd() {
    if (!name.trim()) return;
    startTransition(async () => {
      const result = await createFeeCategory({ name: name.trim(), description: description.trim() || undefined });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success);
        setName("");
        setDescription("");
      }
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      const result = await deleteFeeCategory(id);
      if (result.error) toast.error(`${result.error} Mark it inactive instead.`);
      else toast.success(result.success);
    });
  }

  return (
    <div className="space-y-4">
      {categories.length === 0 ? (
        <EmptyState icon={Tag} title="No fee categories yet" description="e.g. Tuition, Transport, Hostel, Exam Fee" />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    {c.name}
                    {!c.isActive ? <Badge variant="secondary" className="ml-2">Inactive</Badge> : null}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{c.description || "—"}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <EditCategoryDialog key={`${c.id}-${c.name}-${c.isActive}`} category={c} />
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

      <div className="flex max-w-lg flex-col gap-2 sm:flex-row">
        <Input placeholder="e.g. Tuition Fee" value={name} onChange={(e) => setName(e.target.value)} />
        <Input placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
        <Button onClick={handleAdd} disabled={isPending || !name.trim()}>
          Add
        </Button>
      </div>
    </div>
  );
}
