/**
 * School Setup's sections, in nav order. Lives outside the client shell so the
 * server page can read it too (values exported from a "use client" module
 * reach server code only as client references).
 */
export const SETUP_SECTIONS = ["profile", "years", "holidays", "classes", "subjects", "departments", "houses"] as const;
export type SetupSection = (typeof SETUP_SECTIONS)[number];

export type SectionStatus = {
  /** Short trailing note in the nav (a count, the current year…). */
  meta?: string;
  /** Something here needs doing — shown as an orange dot. */
  attention?: string;
};

export type SetupStep = { label: string; hint: string; done: boolean; section: SetupSection };
