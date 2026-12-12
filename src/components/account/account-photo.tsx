"use client";

import { useRef, useTransition } from "react";
import { toast } from "sonner";
import { Camera, Loader2 } from "lucide-react";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { useUploadThing } from "@/lib/uploadthing";
import { setProfilePhoto } from "@/actions/profile-photo";

/** Large avatar with a camera button to upload or replace your own photo. */
export function AccountPhoto({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isSaving, startTransition] = useTransition();
  const { startUpload, isUploading } = useUploadThing("profilePhotoUploader", {
    onClientUploadComplete: (res) => {
      const url = res[0]?.ufsUrl;
      if (url) save(url);
    },
    onUploadError: (error) => {
      toast.error(error.message);
    },
  });
  const busy = isUploading || isSaving;

  function save(url: string | null) {
    startTransition(async () => {
      const result = await setProfilePhoto({ target: { kind: "self" }, photoUrl: url });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Photo updated.");
    });
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative">
        <PersonAvatar
          name={name}
          photoUrl={photoUrl}
          size="lg"
          className="size-24 text-2xl ring-4 ring-card sm:size-28 sm:text-3xl"
        />
        {busy ? (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-background/70">
            <Loader2 className="size-6 animate-spin text-primary" />
          </span>
        ) : null}
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          aria-label={photoUrl ? "Change photo" : "Upload photo"}
          className="absolute right-0.5 bottom-0.5 flex size-8 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-md transition-transform outline-none hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-60"
        >
          <Camera className="size-4" />
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > 4 * 1024 * 1024) {
              toast.error("Photo must be 4 MB or smaller.");
              return;
            }
            void startUpload([file]);
          }}
        />
      </div>
      {photoUrl ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => save(null)}
          className="text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline disabled:opacity-60"
        >
          Remove photo
        </button>
      ) : (
        <span className="text-xs text-muted-foreground">JPG, PNG or WebP, up to 4 MB</span>
      )}
    </div>
  );
}
