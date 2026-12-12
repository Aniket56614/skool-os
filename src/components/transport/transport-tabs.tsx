import { LinkTabs } from "@/components/shared/link-tabs";
import { cn } from "@/lib/utils";

const TABS = [
  { value: "overview", label: "Overview", href: "/transport" },
  { value: "today", label: "Today", href: "/transport/today" },
  { value: "vehicles", label: "Vehicles", href: "/transport/vehicles" },
  { value: "drivers", label: "Drivers", href: "/transport/drivers" },
] as const;

type TabKey = (typeof TABS)[number]["value"];

export function TransportTabs({ active, className }: { active: TabKey; className?: string }) {
  return (
    <LinkTabs<TabKey>
      label="Transport sections"
      value={active}
      options={[...TABS]}
      className={cn("mb-6 w-full sm:w-auto [&>a]:min-h-8 [&>a]:sm:px-4", className)}
    />
  );
}
