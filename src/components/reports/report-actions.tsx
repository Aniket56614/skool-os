"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Copies the current URL — filters included — so a colleague sees the same view. */
export function CopyLinkButton() {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          setCopied(true);
          toast.success("Link copied", { description: "Anyone with access to this report sees the same filters." });
          setTimeout(() => setCopied(false), 2000);
        } catch {
          toast.error("Couldn't copy the link");
        }
      }}
    >
      {copied ? <Check /> : <Link2 />} Copy link
    </Button>
  );
}
