"use client";

import type { UserRole } from "@prisma/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { navItemsForRole } from "@/lib/nav";
import { quickActionsForRole } from "@/lib/quick-actions";
import { useShell, usePlanRoleCan } from "./shell-context";
import { Kbd } from "./kbd";

export function ShortcutsDialog({ role }: { role: UserRole }) {
  const { shortcutsOpen, setShortcutsOpen } = useShell();
  const roleCan = usePlanRoleCan();
  const nav = navItemsForRole(role, roleCan).filter((i) => i.shortcut);
  const create = quickActionsForRole(role, roleCan).filter((a) => a.shortcut);

  const general: { label: string; keys: string[] }[] = [
    { label: "Open command palette", keys: ["Ctrl", "K"] },
    { label: "Toggle sidebar", keys: ["Ctrl", "B"] },
    { label: "Search", keys: ["/"] },
    { label: "Show keyboard shortcuts", keys: ["?"] },
  ];

  return (
    <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Move around Skool OS without touching the mouse. On a Mac, use ⌘ instead of Ctrl.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 sm:grid-cols-2">
          <ShortcutGroup title="General" rows={general} />
          {nav.length ? <ShortcutGroup title="Go to" rows={nav.map((n) => ({ label: n.label, keys: n.shortcut! }))} /> : null}
          {create.length ? (
            <ShortcutGroup title="Create" rows={create.map((a) => ({ label: a.label, keys: a.shortcut! }))} />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ShortcutGroup({ title, rows }: { title: string; rows: { label: string; keys: string[] }[] }) {
  return (
    <div>
      <p className="text-label mb-2">{title}</p>
      <ul className="divide-y divide-border rounded-lg border">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-3 px-3 py-2 text-[0.8125rem]">
            <span className="text-muted-foreground">{r.label}</span>
            <Kbd keys={r.keys} />
          </li>
        ))}
      </ul>
    </div>
  );
}
