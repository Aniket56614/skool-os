"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import type { UserRole } from "@prisma/client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { quickActionsForRole } from "@/lib/quick-actions";
import { usePlanRoleCan } from "./shell-context";
import { toneClass } from "@/lib/tones";
import { cn } from "@/lib/utils";

/** The universal "+ New" button — every create action the role is allowed, in one place. */
export function QuickCreateMenu({
  role,
  label = "New",
  size = "sm",
  className,
}: {
  role: UserRole;
  label?: string;
  size?: "sm" | "default";
  className?: string;
}) {
  const roleCan = usePlanRoleCan();
  const actions = quickActionsForRole(role, roleCan);
  if (actions.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size={size}
            className={cn(
              "h-8 gap-1.5 rounded-lg px-2 sm:px-2.5",
              className
            )}
            aria-label="Quick actions"
          >
            <Plus className="size-3.5 transition-transform duration-200 ease-snappy group-aria-expanded/button:rotate-45" strokeWidth={2.5} />
            <span className={cn(size === "sm" && "hidden sm:inline")}>{label}</span>
          </Button>
        }
      />
      <DropdownMenuContent align="end" sideOffset={8} className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Quick actions</DropdownMenuLabel>
          {actions.map((a) => (
            <DropdownMenuItem key={a.id} render={<Link href={a.href} />} className="py-1.5">
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-md bg-tone/12 text-tone",
                  toneClass(a.tone)
                )}
              >
                <a.icon className="size-3.5" strokeWidth={2} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[0.8125rem] font-medium">{a.label}</span>
                <span className="truncate text-[0.6875rem] text-muted-foreground">{a.description}</span>
              </span>
              {a.shortcut ? <DropdownMenuShortcut>{a.shortcut.join(" ")}</DropdownMenuShortcut> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
