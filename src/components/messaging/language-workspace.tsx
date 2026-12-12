"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/shared/panel";
import { setMessageLanguage, setApprovedMessageLanguage, createLanguageTestNotification } from "@/actions/message-languages";
import { MESSAGE_LANGUAGES, messageLanguage, sampleLocalization, renderLocalizedMessage, type MessageLocalization } from "@/lib/messaging/languages";

const selectClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-base sm:text-sm";
export function LanguageWorkspace({ preference, approvedLanguages, canManage }: { preference: string; approvedLanguages: string[]; canManage: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [language, setLanguage] = useState(messageLanguage(preference));
  const [previewLanguage, setPreviewLanguage] = useState(messageLanguage(preference));
  const [key, setKey] = useState<MessageLocalization["key"]>("absence");
  const [reviewed, setReviewed] = useState(false);
  const [status, setStatus] = useState("");
  const sample = sampleLocalization(key);
  const preview = renderLocalizedMessage(sample, previewLanguage, [previewLanguage])!;
  const actual = renderLocalizedMessage(sample, previewLanguage, approvedLanguages)!;
  const enabled = approvedLanguages.includes(previewLanguage);
  return <div className="space-y-5">
    <Panel title="How to use" description="Language preferences apply to future supported messages">
      <p className="text-sm text-muted-foreground">Save your preferred language. The school reviews the absence, fee reminder and pickup templates before enabling Hindi or Marathi. Supported in-app notifications and WhatsApp/SMS then use the recipient&apos;s preference. Other message types keep their original text, and unapproved translations fall back to English.</p>
    </Panel>
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Panel title="Your message language"><form onSubmit={event => { event.preventDefault(); startTransition(async () => { const result = await setMessageLanguage(language); setStatus(result.error ?? result.success ?? ""); if (result.error) toast.error(result.error); else { toast.success("Language preference saved."); router.refresh(); } }); }} className="space-y-4"><label className="block space-y-1 text-sm">Preferred language<select className={selectClass} value={language} onChange={event => setLanguage(messageLanguage(event.target.value))}>{Object.entries(MESSAGE_LANGUAGES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><Button type="submit" disabled={pending}>Save language preference</Button></form><p className="mt-3 text-xs text-muted-foreground">Names, amounts and dates retain the source values. Existing notifications keep the language they were created in.</p></Panel>
      <Panel title="School language availability"><ul className="space-y-3 text-sm">{Object.entries(MESSAGE_LANGUAGES).map(([value, label]) => <li key={value} className="flex flex-wrap justify-between gap-2"><span>{label}</span><span className="text-muted-foreground">{value === "en" ? "Always available" : approvedLanguages.includes(value) ? "School approved" : "English fallback"}</span></li>)}</ul></Panel>
    </div>
    <Panel title="Template preview" description="Fictional sample values; reviewing a preview does not send a message">
      <div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1 text-sm">Event<select className={selectClass} value={key} onChange={event => { setKey(event.target.value as MessageLocalization["key"]); setReviewed(false); }}><option value="absence">Absence recorded</option><option value="feeReminder">Fee reminder</option><option value="feeOverdue">Overdue fee balance</option><option value="pickup">Pickup confirmation</option></select></label><label className="space-y-1 text-sm">Preview language<select className={selectClass} value={previewLanguage} onChange={event => { setPreviewLanguage(messageLanguage(event.target.value)); setReviewed(false); }}>{Object.entries(MESSAGE_LANGUAGES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
      <div className="mt-5 space-y-2 rounded-lg border bg-muted/40 p-5" lang={preview.language}><p className="font-medium">{preview.title}</p><p className="whitespace-pre-wrap text-sm">{preview.body}</p></div>
      <p className="mt-3 text-xs text-muted-foreground">{actual.fallback ? "For actual events, this language currently falls back to English until the school approves it." : "This translation is available for actual supported events."}</p>
      {canManage && previewLanguage !== "en" && <div className="mt-5 space-y-3 border-t pt-4"><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4 accent-primary" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />I reviewed all four templates in this language for use by this school.</label><Button disabled={pending || (!enabled && !reviewed)} variant={enabled ? "outline" : "default"} onClick={() => startTransition(async () => { const result = await setApprovedMessageLanguage(previewLanguage, !enabled); setStatus(result.error ?? result.success ?? ""); if (result.error) toast.error(result.error); else { toast.success(result.success); setReviewed(false); router.refresh(); } })}>{enabled ? "Disable this translation" : "Approve this language"}</Button></div>}
      <div className="mt-5 flex flex-wrap items-center gap-3 border-t pt-4"><Button variant="outline" disabled={pending} onClick={() => startTransition(async () => { const result = await createLanguageTestNotification(key, previewLanguage); setStatus(result.error ?? result.success ?? ""); if (result.error) toast.error(result.error); else { toast.success("Sample saved to your notifications."); router.refresh(); } })}>Create test in my inbox</Button><Link href="/notifications" className="text-sm underline">Open my notifications</Link></div>
      <p className="mt-3 text-xs text-muted-foreground">The test creates an in-app sample for your account only. WhatsApp and SMS delivery use the school&apos;s existing sender, event switches and opt-out settings under Messaging &amp; Payments.</p>
    </Panel>
    <p role="status" aria-live="polite" className="text-sm">{status}</p>
  </div>;
}
