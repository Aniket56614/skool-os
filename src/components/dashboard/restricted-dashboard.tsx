import { EmptyState } from "@/components/shared/empty-state";
import { Clock } from "lucide-react";

export function RestrictedDashboard({ roleLabel }: { roleLabel: string }) {
  return (
    <EmptyState
      icon={Clock}
      title={`The ${roleLabel} portal isn't available yet`}
      description="This login works, but self-service features for your role are coming in a later phase. Please contact the school office for anything you need right now."
    />
  );
}
