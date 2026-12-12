/**
 * Line icons for social platforms, drawn in lucide's style (24px grid,
 * round caps) because lucide no longer ships brand icons.
 */
export type SocialPlatform = "linkedin" | "instagram" | "x" | "youtube" | "facebook" | "whatsapp" | "discord";

export const SOCIAL_LABELS: Record<SocialPlatform, string> = {
  linkedin: "LinkedIn",
  instagram: "Instagram",
  x: "X",
  youtube: "YouTube",
  facebook: "Facebook",
  whatsapp: "WhatsApp",
  discord: "Discord",
};

const PATHS: Record<SocialPlatform, React.ReactNode> = {
  linkedin: (
    <>
      <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z" />
      <rect width="4" height="12" x="2" y="9" />
      <circle cx="4" cy="4" r="2" />
    </>
  ),
  instagram: (
    <>
      <rect width="20" height="20" x="2" y="2" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <path d="M17.5 6.5h.01" />
    </>
  ),
  x: (
    <>
      <path d="M4 4h4.5L20 20h-4.5z" />
      <path d="m20 4-6.6 7.5" />
      <path d="M10.6 12.5 4 20" />
    </>
  ),
  youtube: (
    <>
      <path d="M2.5 17a24 24 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.6 49.6 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24 24 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.6 49.6 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
      <path d="m10 15 5-3-5-3z" />
    </>
  ),
  facebook: <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />,
  whatsapp: (
    <>
      <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9z" />
      <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
    </>
  ),
  discord: (
    <>
      <path d="M9 12h.01M15 12h.01" />
      <path d="M7.5 7.2a14 14 0 0 1 9 0" />
      <path d="M7 16.8a14 14 0 0 0 10 0" />
      <path d="M15.5 17.5c.5 1 1.5 2.5 2 2.5 1.5 0 2.8-1.7 3.5-3 .7-1.7.5-5.8-1.5-11.5A9.6 9.6 0 0 0 15 4l-.9 1.9a12 12 0 0 0-4.2 0L9 4a9.6 9.6 0 0 0-4.5 1.5C2.5 11.2 2.3 15.3 3 17c.7 1.3 2 3 3.5 3 .5 0 1.5-1.5 2-2.5" />
    </>
  ),
};

export function SocialIcon({ platform, className }: { platform: SocialPlatform; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {PATHS[platform]}
    </svg>
  );
}
