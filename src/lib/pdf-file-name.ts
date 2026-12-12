/** Turns any label into a safe file name ("Class 3 - A" → "Class-3-A"). */
export function pdfFileName(...parts: (string | null | undefined)[]) {
  return parts
    .filter(Boolean)
    .join("-")
    .replace(/[^\w-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}
