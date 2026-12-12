import { CheckCheck } from "lucide-react";

/**
 * The message as it lands on a parent's phone. Colours are WhatsApp's own dark
 * theme (and a plain SMS thread), not the app's, so the preview reads as the
 * real thing rather than another card in Skool OS.
 */
const WA = { header: "#202c33", chat: "#0b141a", bubble: "#202c33", text: "#e9edef", meta: "#8696a0", accent: "#00a884" };
const SMS = { header: "#1c1c1e", chat: "#000000", bubble: "#2c2c2e", text: "#f2f2f7", meta: "#8e8e93", accent: "#0a84ff" };

export function MessagePreview({ channel, schoolName, title, body, off }: { channel: "WHATSAPP" | "SMS"; schoolName: string; title: string; body: string; off: boolean }) {
  const c = channel === "WHATSAPP" ? WA : SMS;
  const initial = schoolName.trim()[0]?.toUpperCase() ?? "S";
  return (
    <figure aria-label={`Preview of the ${channel === "WHATSAPP" ? "WhatsApp" : "SMS"} message`} className="overflow-hidden rounded-[1.4rem] border border-border-strong shadow-card">
      <div className="flex items-center gap-2.5 px-3.5 py-2.5" style={{ background: c.header }}>
        <span className="flex size-8 items-center justify-center rounded-full text-sm font-semibold" style={{ background: c.accent, color: "#fff" }}>
          {initial}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium" style={{ color: c.text }} data-keep-truncate>
            {schoolName}
          </span>
          <span className="block text-[0.6875rem]" style={{ color: c.meta }}>
            {channel === "WHATSAPP" ? "Business account" : "Text message"}
          </span>
        </span>
      </div>
      <div
        className="px-3 pt-4 pb-5"
        style={{
          background: c.chat,
          // A faint dot texture, like WhatsApp's chat wallpaper; plain black for SMS.
          backgroundImage: channel === "WHATSAPP" ? "radial-gradient(rgba(255,255,255,0.035) 1px, transparent 1px)" : undefined,
          backgroundSize: "14px 14px",
        }}
      >
        <div className={`relative max-w-[88%] rounded-lg px-2.5 pt-1.5 pb-1 transition-opacity ${off ? "opacity-70" : ""}`} style={{ background: c.bubble, borderTopLeftRadius: channel === "WHATSAPP" ? 0 : undefined }}>
          <p className="text-[0.8125rem] leading-snug whitespace-pre-line" style={{ color: c.text }}>
            <span className="font-semibold">
              {schoolName}: {title}
            </span>
            {"\n"}
            {body}
          </p>
          <p className="mt-0.5 flex items-center justify-end gap-1 text-[0.625rem]" style={{ color: c.meta }}>
            5:30 pm
            {channel === "WHATSAPP" ? <CheckCheck className="size-3" style={{ color: "#53bdeb" }} aria-hidden /> : null}
          </p>
        </div>
      </div>
    </figure>
  );
}
