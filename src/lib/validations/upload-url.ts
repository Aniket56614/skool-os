import { z } from "zod";

/** True for https URLs served by UploadThing's file CDN. */
export function isUploadThingUrl(value: string): boolean {
  try {
    const { protocol, hostname } = new URL(value);
    return protocol === "https:" && (hostname === "utfs.io" || hostname.endsWith(".ufs.sh"));
  } catch {
    return false;
  }
}

/** Only accept files served by UploadThing, so a stored URL can't point at an arbitrary host or scheme. */
export const uploadedFileUrl = (message = "File must be uploaded through the app.") =>
  z.string().url().refine(isUploadThingUrl, message);
