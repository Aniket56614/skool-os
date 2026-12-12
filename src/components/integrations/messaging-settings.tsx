"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { MESSAGE_EVENTS, SAMPLE_MESSAGES, type MessageEvent } from "@/lib/messaging/events";
import { sendTestMessage, setMessagingChannel, setMessagingDailyLimit, setMessagingEvent } from "@/actions/messaging";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { MessagePreview } from "./message-preview";
import { MessageCircle, MessageSquareText, Send } from "lucide-react";

type Props = {
  schoolName: string;
  status: { whatsapp: boolean; sms: boolean; testOnly: boolean; own: boolean };
  settings: { whatsappEnabled: boolean; smsEnabled: boolean; events: string[]; dailyLimit: number };
  today: { sent: number; failed: number };
  monthSent: number;
  /** The school's own Twilio account, or the platform's shared one. */
  sendingAccount: React.ReactNode;
};

const GROUPS = [
  { audience: "family", title: "To parents", note: "Also reaches parents who never use the app, on the number the school has." },
  { audience: "staff", title: "To staff", note: null },
] as const;

/**
 * Every setting is a switch that saves on its own. Selecting a message type
 * shows it in the phone preview, so you see exactly what a parent will get.
 */
export function MessagingSettings({ schoolName, status, settings, today, monthSent, sendingAccount }: Props) {
  const [whatsapp, setWhatsapp] = useState(settings.whatsappEnabled);
  const [sms, setSms] = useState(settings.smsEnabled);
  const [events, setEvents] = useState(() => new Set(settings.events));
  const [selected, setSelected] = useState<MessageEvent>("absence");
  const [limit, setLimit] = useState(String(settings.dailyLimit));
  const [savedLimit, setSavedLimit] = useState(settings.dailyLimit);
  const [, startTransition] = useTransition();
  const anyChannel = whatsapp || sms;
  const channel: "WHATSAPP" | "SMS" = whatsapp || !sms ? "WHATSAPP" : "SMS";

  function toggleChannel(which: "WHATSAPP" | "SMS", on: boolean) {
    const set = which === "WHATSAPP" ? setWhatsapp : setSms;
    set(on);
    startTransition(async () => {
      const r = await setMessagingChannel(which, on);
      if (r.error) {
        set(!on);
        toast.error(r.error);
      } else toast.success(r.success);
    });
  }

  function toggleEvent(key: MessageEvent, on: boolean) {
    setSelected(key);
    setEvents((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
    startTransition(async () => {
      const r = await setMessagingEvent(key, on);
      if (r.error) {
        toast.error(r.error);
        setEvents((prev) => {
          const next = new Set(prev);
          if (on) next.delete(key);
          else next.add(key);
          return next;
        });
      }
    });
  }

  function saveLimit() {
    const n = Number(limit);
    startTransition(async () => {
      const r = await setMessagingDailyLimit(n);
      if (r.error) toast.error(r.error);
      else {
        setSavedLimit(n);
        toast.success(r.success);
      }
    });
  }

  function test(which: "WHATSAPP" | "SMS") {
    startTransition(async () => {
      const r = await sendTestMessage(which);
      if (r.error) toast.error(r.error);
      else toast.success(r.success);
    });
  }

  const sample = SAMPLE_MESSAGES[selected];
  const sending = events.has(selected) && anyChannel;
  const selectedEvent = MESSAGE_EVENTS.find((e) => e.key === selected)!;
  const unavailable = (name: string) => (status.own ? `Add a ${name} sender to the school's Twilio account below.` : "Not available on this server yet. Connect the school's Twilio account below, or ask Skool OS support.");
  const used = savedLimit > 0 ? Math.min(100, Math.round((today.sent / savedLimit) * 100)) : 100;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-5">
        <section aria-labelledby="channels-title" className="surface">
          <h2 id="channels-title" className="text-heading px-4 pt-4 sm:px-5">
            How messages go out
          </h2>
          <ul className="mt-2 divide-y">
            <ChannelRow
              icon={MessageCircle}
              name="WhatsApp"
              detail={!status.whatsapp ? unavailable("WhatsApp") : whatsapp ? "On. Parents get updates in WhatsApp." : "Off"}
              checked={whatsapp}
              disabled={!status.whatsapp && !whatsapp}
              onChange={(v) => toggleChannel("WHATSAPP", v)}
            />
            <ChannelRow
              icon={MessageSquareText}
              name="SMS"
              detail={!status.sms ? unavailable("SMS") : sms ? (whatsapp ? "Backup. Used only when a WhatsApp message fails." : "On. Parents get a text message.") : "Off"}
              checked={sms}
              disabled={!status.sms && !sms}
              onChange={(v) => toggleChannel("SMS", v)}
            />
          </ul>
          {status.testOnly ? (
            <p className="tone-amber border-t px-4 py-2.5 text-xs text-tone sm:px-5">Test mode on this server: messages are written to the server log, not sent to phones.</p>
          ) : null}
        </section>

        {sendingAccount}

        <div className="lg:hidden">
          <Preview audience={MESSAGE_EVENTS.find((e) => e.key === selected)!.audience} sending={sending} channel={channel} schoolName={schoolName} sample={sample} />
        </div>

        <section aria-labelledby="events-title" className="surface">
          <div className="px-4 pt-4 sm:px-5">
            <h2 id="events-title" className="text-heading">
              What gets sent
            </h2>
            <p className="text-xs text-muted-foreground">{anyChannel ? "Everything else stays inside the app. Select a message to preview it." : "Turn on WhatsApp or SMS above, then choose what to send."}</p>
          </div>
          {GROUPS.map((g, gi) => (
            <div key={g.audience} className={cn("mt-3", gi === GROUPS.length - 1 && "[&>ul]:border-b-0")}>
              <div className="px-4 sm:px-5">
                <h3 className="text-sm font-medium text-foreground">{g.title}</h3>
                {g.note ? <p className="text-xs text-subtle-foreground">{g.note}</p> : null}
              </div>
              <ul className="mt-1.5 divide-y border-y">
                {MESSAGE_EVENTS.filter((e) => e.audience === g.audience).map((e) => {
                  const on = events.has(e.key);
                  const isSelected = selected === e.key;
                  return (
                    <li key={e.key} className={cn("relative flex items-center gap-3 px-4 transition-colors sm:px-5", isSelected && "bg-primary/[0.06]")}>
                      {isSelected ? <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-primary" /> : null}
                      <button type="button" onClick={() => setSelected(e.key)} aria-pressed={isSelected} className="min-w-0 flex-1 py-3 text-left outline-none focus-visible:underline">
                        <span className={cn("block text-sm", on && anyChannel ? "text-foreground" : "text-muted-foreground")}>{e.label}</span>
                        <span className="block text-xs text-subtle-foreground">{e.hint}</span>
                      </button>
                      <Switch checked={on} onCheckedChange={(v) => toggleEvent(e.key, v)} aria-label={`Send “${e.label}” on WhatsApp/SMS`} />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      </div>

      <aside className="min-w-0 space-y-5 lg:sticky lg:top-20 lg:h-fit">
        <div className="hidden lg:block">
          <Preview audience={selectedEvent.audience} sending={sending} channel={channel} schoolName={schoolName} sample={sample} />
        </div>

        <section aria-labelledby="usage-title" className="surface p-4 sm:p-5">
          <h2 id="usage-title" className="text-heading">
            Today
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="text-metric text-2xl text-foreground">{today.sent.toLocaleString("en-IN")}</span> of {savedLimit.toLocaleString("en-IN")} messages
            {today.failed ? <span className="text-rose">, {today.failed} failed</span> : null}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="meter" aria-valuenow={today.sent} aria-valuemin={0} aria-valuemax={savedLimit} aria-label="Messages sent today">
            <div className={cn("h-full rounded-full", used >= 90 ? "bg-rose" : used >= 70 ? "bg-amber" : "bg-primary")} style={{ width: `${Math.max(used, today.sent ? 2 : 0)}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-subtle-foreground">{monthSent.toLocaleString("en-IN")} sent this month. Over the limit, messages stay in the app.</p>

          <form
            className="mt-4 flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveLimit();
            }}
          >
            <label className="min-w-0 flex-1 text-xs text-muted-foreground">
              Daily limit
              <Input type="number" inputMode="numeric" min={0} value={limit} onChange={(e) => setLimit(e.target.value)} className="mt-1" />
            </label>
            <Button type="submit" variant="outline" size="sm" disabled={Number(limit) === savedLimit || limit === ""}>
              Save limit
            </Button>
          </form>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t pt-4">
            <Button type="button" variant="outline" size="sm" onClick={() => test("WHATSAPP")}>
              <Send className="h-3.5 w-3.5" /> Test WhatsApp
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => test("SMS")}>
              <Send className="h-3.5 w-3.5" /> Test SMS
            </Button>
          </div>
          <p className="mt-1.5 text-xs text-subtle-foreground">Sends a sample to the mobile number on your profile.</p>
        </section>
      </aside>
    </div>
  );
}

function ChannelRow({ icon: Icon, name, detail, checked, disabled, onChange }: { icon: typeof MessageCircle; name: string; detail: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", checked ? "tone-emerald bg-tone/12 text-tone" : "bg-muted text-muted-foreground")}>
        <Icon className="size-4.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{name}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={`${name} on or off`} />
    </li>
  );
}

function Preview({ audience, sending, channel, schoolName, sample }: { audience: "family" | "staff"; sending: boolean; channel: "WHATSAPP" | "SMS"; schoolName: string; sample: { title: string; body: string } }) {
  return (
    <section aria-label="Message preview">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-foreground">What {audience === "family" ? "a parent" : "a teacher"} sees</h2>
        <span className={cn("text-xs", sending ? "text-emerald" : "text-subtle-foreground")}>{sending ? (channel === "WHATSAPP" ? "Sent on WhatsApp" : "Sent by SMS") : "In the app only"}</span>
      </div>
      <MessagePreview channel={channel} schoolName={schoolName} title={sample.title} body={sample.body} off={!sending} />
    </section>
  );
}
