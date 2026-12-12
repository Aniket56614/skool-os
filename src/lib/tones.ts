/**
 * Semantic tone names used across the UI, mapped onto the accent tokens in
 * globals.css. A component applies `toneClass(tone)` and then paints with
 * `bg-tone/10 text-tone border-tone/30` — so no page ever hardcodes a color.
 *
 * Legacy names (info/success/warning/orange/danger/default) stay accepted so
 * existing call sites keep working.
 */
export type Tone =
  | "default"
  | "primary"
  | "blue"
  | "violet"
  | "cyan"
  | "emerald"
  | "amber"
  | "rose"
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "orange"
  | "danger";

const TONE_CLASS: Record<Tone, string> = {
  default: "tone-primary",
  primary: "tone-primary",
  blue: "tone-blue",
  violet: "tone-violet",
  cyan: "tone-cyan",
  emerald: "tone-emerald",
  amber: "tone-amber",
  rose: "tone-rose",
  neutral: "tone-neutral",
  info: "tone-cyan",
  success: "tone-emerald",
  warning: "tone-amber",
  orange: "tone-amber",
  danger: "tone-danger",
};

export function toneClass(tone: Tone | undefined): string {
  return TONE_CLASS[tone ?? "default"] ?? "tone-primary";
}

/** Icon chip recipe: soft tinted square with the tone's foreground. */
export const TONE_CHIP = "bg-tone/12 text-tone ring-1 ring-inset ring-tone/15";

/**
 * Neutral icon tile for headers, panels and metric cards. Icons there are
 * wayfinding, not status, so they stay monochrome; colour is reserved for
 * meaning (badges, deltas, alerts).
 */
export const ICON_TILE = "bg-muted/60 text-muted-foreground ring-1 ring-inset ring-border";

const SEMANTIC_TONES = new Set<Tone>(["emerald", "amber", "rose", "danger", "success", "warning", "orange"]);

/** True for tones that carry status meaning (good / attention / problem). */
export function isSemanticTone(tone: Tone | undefined): boolean {
  return !!tone && SEMANTIC_TONES.has(tone);
}

/** Status tones keep their colour; decorative ones fall back to the accent. */
export function semanticToneClass(tone: Tone | undefined): string {
  return isSemanticTone(tone) ? toneClass(tone) : "tone-primary";
}
