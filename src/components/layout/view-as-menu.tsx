"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { startDemoImpersonation, stopImpersonation } from "@/actions/impersonation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ChevronDown,
  Eye,
  UserCog,
  BookOpen,
  GraduationCap,
  ShieldCheck,
  Users,
  Check,
  Loader2,
  Crown,
  Award,
  ClipboardCheck,
  Briefcase,
  Wallet,
  Bus,
  Truck,
  Library,
  FlaskConical,
} from "lucide-react";
import type { UserRole } from "@prisma/client";
import type { DemoRole } from "@/lib/demo-accounts";
import { toneClass, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";

type RoleOption = { role: UserRole; label: string; icon: typeof Eye; tone: Tone; description: string };

const ROLE_GROUPS: { label: string; roles: RoleOption[] }[] = [
  {
    label: "Platform",
    roles: [{ role: "SUPER_ADMIN", label: "Super Admin", icon: ShieldCheck, tone: "amber", description: "Platform owner" }],
  },
  {
    label: "Leadership",
    roles: [
      { role: "SCHOOL_ADMIN", label: "School Admin", icon: UserCog, tone: "violet", description: "Runs the school" },
      { role: "PRINCIPAL", label: "Principal", icon: Crown, tone: "violet", description: "Whole-school oversight" },
      { role: "VICE_PRINCIPAL", label: "Vice Principal", icon: Award, tone: "violet", description: "Deputy oversight" },
      { role: "ACADEMIC_COORDINATOR", label: "Academic Coordinator", icon: ClipboardCheck, tone: "blue", description: "Timetable, exams & syllabus" },
    ],
  },
  {
    label: "Staff",
    roles: [
      { role: "TEACHER", label: "Teacher", icon: BookOpen, tone: "blue", description: "Classes & marks" },
      { role: "HR_ADMIN", label: "HR / Admin Staff", icon: Briefcase, tone: "cyan", description: "Staff, attendance & leave" },
      { role: "ACCOUNTANT", label: "Accountant", icon: Wallet, tone: "emerald", description: "Fees & collections" },
      { role: "TRANSPORT_MANAGER", label: "Transport Manager", icon: Bus, tone: "orange", description: "Vehicles, routes & drivers" },
      { role: "DRIVER", label: "Driver", icon: Truck, tone: "orange", description: "Own route" },
      { role: "LIBRARIAN", label: "Librarian", icon: Library, tone: "cyan", description: "Books & loans" },
      { role: "LAB_ASSISTANT", label: "Lab Assistant", icon: FlaskConical, tone: "cyan", description: "Assigned labs & equipment" },
    ],
  },
  {
    label: "Families",
    roles: [
      { role: "STUDENT", label: "Student", icon: GraduationCap, tone: "emerald", description: "Own schedule & work" },
      { role: "PARENT", label: "Parent", icon: Users, tone: "rose", description: "Children's progress" },
    ],
  },
];

/**
 * Demo-account switcher (staging only — gated by the viewAs feature flag).
 * `inBanner` renders the compact trigger used inside the impersonation strip.
 */
export function ViewAsMenu({ currentRole, inBanner = false, className }: { currentRole: UserRole; inBanner?: boolean; className?: string }) {
  const [isPending, startTransition] = useTransition();

  function handle(role: UserRole) {
    startTransition(async () => {
      if (role === "SUPER_ADMIN") {
        await stopImpersonation();
        return;
      }
      const result = await startDemoImpersonation(role as DemoRole);
      if (result?.error) toast.error(result.error);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            disabled={isPending}
            className={cn(
              "gap-1.5 rounded-lg px-2 text-muted-foreground hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground sm:px-2.5",
              inBanner && "h-7 text-foreground/90",
              className
            )}
            aria-label={inBanner ? "Switch demo account" : "View as"}
          >
            {isPending ? <Loader2 className="animate-spin" /> : <Eye className="size-3.5" strokeWidth={2} />}
            <span className={cn(!inBanner && "max-sm:sr-only")}>{inBanner ? "Switch" : "View as"}</span>
            <ChevronDown className="size-3 opacity-60 max-sm:hidden" strokeWidth={2} />
          </Button>
        }
      />
      <DropdownMenuContent align="end" sideOffset={8} className="w-64">
        {ROLE_GROUPS.map((group, i) => (
          <DropdownMenuGroup key={group.label}>
            {i > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel>{i === 0 ? "Switch to a demo account" : group.label}</DropdownMenuLabel>
            {group.roles.map((r) => (
              <DropdownMenuItem key={r.role} onClick={() => handle(r.role)} disabled={currentRole === r.role}>
                <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md bg-tone/12 text-tone", toneClass(r.tone))}>
                  <r.icon className="size-3.5" />
                </span>
                <span className="flex flex-col">
                  <span className="text-[0.8125rem] font-medium">{r.label}</span>
                  <span className="text-[0.6875rem] text-muted-foreground">{r.description}</span>
                </span>
                {currentRole === r.role ? <Check className="ml-auto text-primary" /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
