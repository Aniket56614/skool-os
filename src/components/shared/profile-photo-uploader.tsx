"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { UploadButton } from "@/lib/uploadthing";
import { setProfilePhoto } from "@/actions/profile-photo";
import type { ProfilePhotoTarget } from "@/lib/validations/profile-photo";
import { cn } from "@/lib/utils";

/** Avatar with upload / replace / remove controls for a profile photo. */
export function ProfilePhotoUploader({
  name,
  photoUrl,
  target,
  avatarClassName,
  stacked = false,
}: {
  name: string;
  photoUrl: string | null;
  target: ProfilePhotoTarget;
  avatarClassName?: string;
  /** Avatar above centred controls (profile ID cards) instead of side by side. */
  stacked?: boolean;
}) {
  const [isPending, startTransition] = useTransition();

  function save(url: string | null) {
    startTransition(async () => {
      const result = await setProfilePhoto({ target, photoUrl: url });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Photo updated.");
    });
  }

  const spinner = isPending ? (
    <span className={cn("absolute inset-0 flex items-center justify-center bg-background/60", stacked ? "rounded-2xl" : "rounded-full")}>
      <Loader2 className="size-5 animate-spin" />
    </span>
  ) : null;

  const upload = (props: { className: string; label: (uploading: boolean) => React.ReactNode }) => (
    <UploadButton
      endpoint="profilePhotoUploader"
      // UploadThing ships its own sizing/colours on the container and button;
      // `!` makes ours win so the control matches the rest of the UI.
      appearance={{
        container: "contents!",
        button: cn(props.className, "w-auto! overflow-visible! after:hidden!"),
        allowedContent: "hidden!",
      }}
      content={{ button: ({ isUploading }) => props.label(!!isUploading) }}
      onClientUploadComplete={(res) => {
        const url = res[0]?.ufsUrl;
        if (url) save(url);
      }}
      onUploadError={(error) => {
        toast.error(error.message);
      }}
    />
  );

  if (stacked) {
    // ID-card layout: the photo stays clear; a small pill toolbar sits beneath it.
    const action =
      "inline-flex! h-7! cursor-pointer items-center gap-1.5 rounded-full! bg-transparent! px-3 text-xs font-medium text-muted-foreground! transition-colors duration-200 hover:bg-accent! hover:text-foreground! focus-within:ring-2 focus-within:ring-ring/40 focus-within:ring-offset-0 disabled:opacity-50 [&_svg]:size-3.5";
    return (
      <div className="flex flex-col items-center gap-3">
        <div className="relative">
          <PersonAvatar name={name} photoUrl={photoUrl} size="lg" className={cn("size-16", avatarClassName)} />
          {spinner}
        </div>
        <div className="inline-flex items-center rounded-full border bg-surface p-0.5 shadow-card">
          {upload({
            className: action,
            label: (uploading) => (
              <>
                {uploading ? <Loader2 className="animate-spin" /> : <Camera />}
                {uploading ? "Uploading…" : photoUrl ? "Change" : "Add photo"}
              </>
            ),
          })}
          {photoUrl ? (
            <>
              <span aria-hidden className="h-4 w-px bg-border-strong" />
              <button
                type="button"
                disabled={isPending}
                onClick={() => save(null)}
                className={cn(action, "hover:bg-destructive/12! hover:text-destructive!")}
              >
                <Trash2 /> Remove
              </button>
            </>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-4">
      <div className="relative">
        <PersonAvatar name={name} photoUrl={photoUrl} size="lg" className={cn("size-16", avatarClassName)} />
        {spinner}
      </div>
      <div className="flex items-center gap-2">
        {upload({
          className:
            "inline-flex! h-8! cursor-pointer items-center rounded-lg! border border-border bg-surface-raised/60! px-3 text-xs font-medium text-foreground! shadow-card transition-colors hover:bg-accent!",
          label: (uploading) => (uploading ? "Uploading…" : photoUrl ? "Change photo" : "Upload photo"),
        })}
        {photoUrl ? (
          <Button type="button" variant="ghost" size="sm" disabled={isPending} onClick={() => save(null)}>
            <Trash2 className="size-3.5" /> Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}
