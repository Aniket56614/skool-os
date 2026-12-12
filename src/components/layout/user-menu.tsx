"use client";

import Link from "next/link";
import { useTransition } from "react";
import { LogOut, User, Settings, Keyboard } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { logout } from "@/actions/auth";
import { useShell } from "./shell-context";

export function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?"
  );
}

export function UserMenu({
  userName,
  email,
  photoUrl,
  roleLabel,
  settingsHref,
}: {
  userName: string;
  email: string;
  photoUrl: string | null;
  roleLabel: string;
  /** School settings for admins, account settings for everyone else. */
  settingsHref: string;
}) {
  const { setShortcutsOpen } = useShell();
  const [isPending, startTransition] = useTransition();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Open profile menu"
            className="flex size-9 items-center justify-center rounded-lg outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40 aria-expanded:bg-accent"
          />
        }
      >
        <Avatar className="size-7 ring-1 ring-border">
          {photoUrl ? <AvatarImage src={photoUrl} alt="" /> : null}
          <AvatarFallback className="bg-muted text-[0.6875rem] font-semibold text-foreground">
            {initials(userName)}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-64">
        <div className="flex items-center gap-3 px-2 pt-2 pb-2.5">
          <Avatar className="size-9">
            {photoUrl ? <AvatarImage src={photoUrl} alt="" /> : null}
            <AvatarFallback className="bg-muted text-xs font-semibold text-foreground">
              {initials(userName)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate text-[0.8125rem] font-semibold">{userName}</p>
            <p className="truncate text-xs text-muted-foreground">{email}</p>
            <p className="mt-1 inline-flex rounded bg-muted px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">
              {roleLabel}
            </p>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem render={<Link href="/account" />}>
            <User /> Profile
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href={settingsHref} />}>
            <Settings /> Settings
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setShortcutsOpen(true)}>
            <Keyboard /> Keyboard shortcuts
            <DropdownMenuShortcut>?</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={isPending}
          onClick={() => startTransition(() => logout())}
        >
          <LogOut /> {isPending ? "Signing out…" : "Log out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
