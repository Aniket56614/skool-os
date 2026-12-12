import { Eye, LogOut } from "lucide-react";
import { endPlatformPreview } from "@/actions/platform-preview";
import { Button } from "@/components/ui/button";

/** Shown on every page while an Owner previews the platform as another role. */
export function PlatformPreviewBanner({ roleLabel }: { roleLabel: string }) {
  return (
    <div
      role="status"
      className="tone-violet mb-4 flex flex-col gap-3 rounded-lg border border-tone/30 bg-tone/8 px-3.5 py-2.5 text-sm sm:flex-row sm:items-center print:hidden"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Eye className="mt-0.5 size-4 shrink-0 text-tone" aria-hidden />
        <div className="min-w-0">
          <p className="font-medium">
            Previewing as <span className="text-tone">{roleLabel}</span>
          </p>
          <p className="mt-0.5 text-pretty text-muted-foreground">
            You see the sidebar, pages and buttons a {roleLabel} admin sees. Anything you change is real. Ends by itself after 4 hours.
          </p>
        </div>
      </div>
      <form action={endPlatformPreview} className="shrink-0 max-sm:pl-6.5">
        <Button type="submit" size="sm" variant="outline">
          <LogOut /> Exit preview
        </Button>
      </form>
    </div>
  );
}
