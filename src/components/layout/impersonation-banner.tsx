"use client";

import { useTransition } from "react";
import type { UserRole } from "@prisma/client";
import { stopImpersonation } from "@/actions/impersonation";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Eye, LogOut } from "lucide-react";
import { ViewAsMenu } from "./view-as-menu";

export type ImpersonationInfo = {
  name: string;
  roleLabel: string;
  role: UserRole;
  /** The View As feature flag is on, so the role switcher lives here instead of the topbar. */
  canSwitch: boolean;
  /** Set for a Super Admin support login into a real school (no role switching there). */
  supportMode?: "READ_ONLY" | "FULL_ACCESS" | null;
};

const SUPPORT_MODE_LABELS = { READ_ONLY: "read-only", FULL_ACCESS: "full access" } as const;

function useExit() {
  const [isPending, startTransition] = useTransition();
  return { isPending, exit: () => startTransition(() => stopImpersonation()) };
}

/**
 * Desktop/tablet: one quiet line under the topbar during a "View As" session —
 * who you are viewing as, switch, and exit. Phones use <ImpersonationChip>.
 */
export function ImpersonationBanner({ name, roleLabel, role, canSwitch, supportMode }: ImpersonationInfo) {
  const { isPending, exit } = useExit();

  return (
    <div
      role="status"
      className="tone-amber hidden h-8 items-center justify-between gap-3 border-b bg-tone/5 px-6 text-xs md:flex lg:px-8 print:hidden"
    >
      <p className="flex min-w-0 items-center gap-2 text-muted-foreground">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-tone" />
        <span className="truncate">
          {supportMode ? "Support session as " : "Viewing as "}
          <span className="font-medium text-foreground">{name}</span> · {roleLabel}
          {supportMode ? ` · ${SUPPORT_MODE_LABELS[supportMode]}` : ""}
        </span>
      </p>
      <div className="flex shrink-0 items-center gap-0.5 [&_button]:h-6 [&_button]:text-xs">
        {canSwitch && !supportMode ? <ViewAsMenu currentRole={role} inBanner /> : null}
        <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-foreground" loading={isPending} onClick={exit}>
          {!isPending ? <LogOut /> : null}
          {supportMode ? "End support session" : "Exit to Super Admin"}
        </Button>
      </div>
    </div>
  );
}

/** Phones: a small amber eye in the topbar; tap for who you're viewing as, switch and exit. */
export function ImpersonationChip({ name, roleLabel, role, canSwitch, supportMode }: ImpersonationInfo) {
  const { isPending, exit } = useExit();

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="tone-amber rounded-full bg-tone/12 text-tone hover:bg-tone/18 hover:text-tone md:hidden"
            aria-label={`Viewing as ${name} (${roleLabel}). ${supportMode ? "Support" : "Demo"} session options`}
          />
        }
      >
        <Eye className="size-4.5" strokeWidth={2} />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(18rem,calc(100vw-1.5rem))] gap-3 p-3.5">
        <div className="tone-amber flex items-start gap-2.5">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-tone/12 text-tone">
            <Eye className="size-3.5" strokeWidth={2} />
          </span>
          <p className="min-w-0 text-sm leading-snug">
            Viewing as <span className="font-semibold">{name}</span>
            <span className="block text-xs text-muted-foreground">
              {roleLabel} · {supportMode ? `support session, ${SUPPORT_MODE_LABELS[supportMode]}` : "demo session"}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canSwitch && !supportMode ? <ViewAsMenu currentRole={role} inBanner /> : null}
          <Button size="sm" variant="outline" className="ml-auto" loading={isPending} onClick={exit}>
            {!isPending ? <LogOut /> : null}
            {supportMode ? "End session" : "Exit demo"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
