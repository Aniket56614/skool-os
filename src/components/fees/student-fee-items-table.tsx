"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteStudentFeeItem, revokeConcession, updateStudentFeeItem } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GrantConcessionDialog } from "@/components/fees/grant-concession-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Pencil, Receipt, X } from "lucide-react";
import type { FeeItemStatus } from "@prisma/client";
import { StatusBadge } from "@/components/shared/status-badge";


export type FeeItemRow = {
  id: string;
  categoryName: string;
  installmentLabel: string;
  amount: number;
  concessionAmount: number;
  lateFeeAmount: number;
  paidAmount: number;
  payable: number;
  outstanding: number;
  dueDate: string;
  /** yyyy-mm-dd, for the edit form. */
  dueDateIso: string;
  remarks: string | null;
  status: FeeItemStatus;
  isCustom: boolean;
  concessions: { id: string; concessionName: string; amount: number }[];
};

function EditFeeItemDialog({ item }: { item: FeeItemRow }) {
  const [open, setOpen] = useState(false);
  const [installmentLabel, setInstallmentLabel] = useState(item.installmentLabel);
  const [amount, setAmount] = useState(String(item.amount));
  const [dueDate, setDueDate] = useState(item.dueDateIso);
  const [remarks, setRemarks] = useState(item.remarks ?? "");
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    startTransition(async () => {
      const result = await updateStudentFeeItem(item.id, { installmentLabel: installmentLabel.trim(), amount: Number(amount), dueDate, remarks: remarks.trim() || undefined });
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
          <DialogTitle>Edit fee item</DialogTitle>
          <DialogDescription>Changes this student only. Possible while nothing has been paid against it.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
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
          <div className="space-y-2 sm:col-span-2">
            <Label>Remarks</Label>
            <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} />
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

type ConcessionOption = { id: string; name: string; valueType: "FLAT" | "PERCENTAGE"; value: number };

export function StudentFeeItemsTable({
  items,
  concessionCatalog,
  canManage,
}: {
  items: FeeItemRow[];
  concessionCatalog: ConcessionOption[];
  canManage: boolean;
}) {
  const [isPending, startTransition] = useTransition();

  function handleRevoke(grantId: string) {
    startTransition(async () => {
      const result = await revokeConcession(grantId);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  if (items.length === 0) {
    return <EmptyState icon={Receipt} title="No fee items" description="Generate items from a fee structure or add a one-off item." />;
  }

  return (
    <div className="surface overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead>Due Date</TableHead>
            <TableHead>Amount</TableHead>
            <TableHead>Concession</TableHead>
            <TableHead>Late Fee</TableHead>
            <TableHead>Paid</TableHead>
            <TableHead>Outstanding</TableHead>
            <TableHead>Status</TableHead>
            {canManage ? <TableHead className="w-28" /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <div className="font-medium">{item.installmentLabel}</div>
                <div className="text-xs text-muted-foreground">
                  {item.categoryName}
                  {item.isCustom ? " · Custom" : ""}
                </div>
                {item.concessions.length > 0 ? (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {item.concessions.map((c) => (
                      <Badge key={c.id} variant="secondary" className="gap-1 py-0.5 pr-1 text-[0.7rem]">
                        {c.concessionName} (−₹{c.amount.toLocaleString("en-IN")})
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => handleRevoke(c.id)}
                            disabled={isPending}
                            className="rounded-full p-0.5 hover:bg-background/50"
                            aria-label={`Revoke ${c.concessionName}`}
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        ) : null}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </TableCell>
              <TableCell className="text-muted-foreground">{item.dueDate}</TableCell>
              <TableCell>₹{item.amount.toLocaleString("en-IN")}</TableCell>
              <TableCell className="text-muted-foreground">
                {item.concessionAmount > 0 ? `−₹${item.concessionAmount.toLocaleString("en-IN")}` : "—"}
              </TableCell>
              <TableCell className="text-muted-foreground">
                {item.lateFeeAmount > 0 ? `+₹${item.lateFeeAmount.toLocaleString("en-IN")}` : "—"}
              </TableCell>
              <TableCell>₹{item.paidAmount.toLocaleString("en-IN")}</TableCell>
              <TableCell className="font-medium">₹{item.outstanding.toLocaleString("en-IN")}</TableCell>
              <TableCell>
                <StatusBadge status={item.status} />
              </TableCell>
              {canManage ? (
                <TableCell className="whitespace-nowrap text-right">
                  {item.status !== "PAID" && item.status !== "WAIVED" ? (
                    <GrantConcessionDialog feeItemId={item.id} installmentLabel={item.installmentLabel} concessions={concessionCatalog} />
                  ) : null}
                  {item.paidAmount === 0 ? (
                    <>
                      <EditFeeItemDialog key={`${item.id}-${item.amount}-${item.dueDateIso}-${item.installmentLabel}`} item={item} />
                      <ConfirmActionButton
                        label={`Remove ${item.installmentLabel}`}
                        confirmMessage={`Remove "${item.installmentLabel}" (₹${item.amount.toLocaleString("en-IN")}) from this student's fees? Any concession on it is removed too.`}
                        action={() => deleteStudentFeeItem(item.id)}
                      />
                    </>
                  ) : null}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
