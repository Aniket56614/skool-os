"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { removeEmailAccount, removeTwilioAccount, saveEmailAccount, saveTwilioAccount, sendTestEmail } from "@/actions/sender-accounts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { AlertCircle, Check, Send } from "lucide-react";

export type EmailAccountView = { host: string; port: number; secure: boolean; username: string; fromEmail: string | null; fromName: string };
export type TwilioAccountView = { accountSid: string; whatsappFrom: string | null; smsFrom: string | null; whatsappContentSid: string | null };

const PRESETS = [
  { key: "gmail", label: "Gmail / Google Workspace", host: "smtp.gmail.com", port: 465, secure: true, hint: "Use an App Password: Google Account, Security, 2-Step Verification, App passwords." },
  { key: "outlook", label: "Outlook / Microsoft 365", host: "smtp.office365.com", port: 587, secure: false, hint: "SMTP sign-in must be allowed for the mailbox in Microsoft 365 admin." },
  { key: "zoho", label: "Zoho Mail", host: "smtp.zoho.in", port: 465, secure: true, hint: "Use an app-specific password if two-factor sign-in is on." },
  { key: "other", label: "Other (SMTP)", host: "", port: 587, secure: false, hint: "Your email provider lists these as SMTP or outgoing mail settings." },
] as const;

function presetOf(host: string) {
  return PRESETS.find((p) => p.host && p.host === host)?.key ?? "other";
}

/** The school's own mailbox: once connected, every email the school sends goes from it. */
export function EmailAccountSettings({ account, schoolName }: { account: EmailAccountView | null; schoolName: string }) {
  const [editing, setEditing] = useState(!account);
  return (
    <section aria-labelledby="mailbox-title" className="surface p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="mailbox-title" className="text-heading">
            {account ? "School emails go from your account" : "Send school emails from your own account"}
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            {account ? (
              <>
                Logins, password resets and the daily summary go from <span className="font-medium text-foreground">{account.fromName} &lt;{account.fromEmail || account.username}&gt;</span>, and only from it. If it stops working, those emails fail and show in the log; they never go out from another address.
              </>
            ) : (
              "Until you connect one, school emails go from Skool OS's address. Connect the school's mailbox so parents and staff get them from an address they recognise. Emails from Skool OS itself (your plan, invoices) still come from Skool OS."
            )}
          </p>
        </div>
        {account ? (
          <span className="tone-emerald flex items-center gap-1 rounded-full border border-tone/40 bg-tone/10 px-2.5 py-0.5 text-xs font-medium text-tone">
            <Check className="h-3.5 w-3.5" /> Connected
          </span>
        ) : null}
      </div>

      {account && !editing ? (
        <>
          <dl className="mt-4 grid gap-x-6 gap-y-2 border-t pt-4 text-sm sm:grid-cols-2">
            <Detail label="Mail server" value={`${account.host}:${account.port} (${account.secure ? "SSL" : "STARTTLS"})`} />
            <Detail label="Signs in as" value={account.username} />
          </dl>
          <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
            <TestEmailButton />
            <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
              Change details
            </Button>
            <RemoveButton
              label="Disconnect"
              confirm="Disconnect the school's email account? School emails will go from Skool OS's address until you connect one again."
              action={removeEmailAccount}
            />
          </div>
        </>
      ) : (
        <div className={cn("mt-4", account && "border-t pt-4")}>
          <EmailForm account={account} schoolName={schoolName} onDone={() => setEditing(false)} onCancel={account ? () => setEditing(false) : undefined} />
        </div>
      )}
    </section>
  );
}

function EmailForm({ account, schoolName, onDone, onCancel }: { account: EmailAccountView | null; schoolName: string; onDone: () => void; onCancel?: () => void }) {
  const [preset, setPreset] = useState<(typeof PRESETS)[number]["key"]>(account ? presetOf(account.host) : "gmail");
  const [host, setHost] = useState(account?.host ?? PRESETS[0].host);
  const [port, setPort] = useState(String(account?.port ?? PRESETS[0].port));
  const [secure, setSecure] = useState(account?.secure ?? PRESETS[0].secure);
  const [username, setUsername] = useState(account?.username ?? "");
  const [password, setPassword] = useState("");
  const [fromEmail, setFromEmail] = useState(account?.fromEmail ?? "");
  const [fromName, setFromName] = useState(account?.fromName ?? schoolName);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const current = PRESETS.find((p) => p.key === preset)!;
  const needsPassword = !account || account.host !== host || account.username !== username || String(account.port) !== port || account.secure !== secure;

  function pick(key: (typeof PRESETS)[number]["key"]) {
    const p = PRESETS.find((x) => x.key === key)!;
    setPreset(key);
    if (p.host) setHost(p.host);
    setPort(String(p.port));
    setSecure(p.secure);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await saveEmailAccount({ host, port, secure: String(secure), username, password, fromEmail, fromName });
      if (r.error) setError(r.error);
      else {
        toast.success(r.success ?? "Saved.");
        setPassword("");
        onDone();
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <fieldset>
        <legend className="text-xs text-muted-foreground">Email provider</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={preset === p.key}
              onClick={() => pick(p.key)}
              className={cn("rounded-lg border px-3 py-1.5 text-sm transition-colors", preset === p.key ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-accent/40")}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-subtle-foreground">{current.hint}</p>
      </fieldset>

      {preset === "other" ? (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_9rem]">
          <label className="text-xs text-muted-foreground">
            SMTP host
            <Input value={host} onChange={(e) => setHost(e.target.value.trim())} placeholder="smtp.yourschool.edu.in" autoComplete="off" spellCheck={false} className="mt-1" required />
          </label>
          <label className="text-xs text-muted-foreground">
            Port
            <Input type="number" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} className="mt-1" required />
          </label>
          <label className="text-xs text-muted-foreground">
            Security
            <select value={secure ? "ssl" : "starttls"} onChange={(e) => setSecure(e.target.value === "ssl")} className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground">
              <option value="starttls">STARTTLS (587)</option>
              <option value="ssl">SSL/TLS (465)</option>
            </select>
          </label>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground">
          Email address (sign-in)
          <Input type="email" value={username} onChange={(e) => setUsername(e.target.value.trim())} placeholder="office@yourschool.edu.in" autoComplete="off" spellCheck={false} className="mt-1" required />
        </label>
        <label className="text-xs text-muted-foreground">
          {preset === "gmail" ? "App password" : "Password"}
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="mt-1" required={needsPassword} placeholder={needsPassword ? undefined : "Unchanged"} />
        </label>
        <label className="text-xs text-muted-foreground">
          Sender name
          <Input value={fromName} onChange={(e) => setFromName(e.target.value)} className="mt-1" required />
        </label>
        <label className="text-xs text-muted-foreground">
          Send as (optional)
          <Input type="email" value={fromEmail} onChange={(e) => setFromEmail(e.target.value.trim())} placeholder={username || "Same as sign-in"} autoComplete="off" spellCheck={false} className="mt-1" />
        </label>
      </div>
      <p className="text-xs text-subtle-foreground">Send as must be the account itself or an alias it&apos;s allowed to send from. The password is stored encrypted and never shown again.</p>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isPending || !host || !username || !fromName || (needsPassword && !password)}>
          {isPending ? "Signing in to check…" : account ? "Check and save" : "Connect email account"}
        </Button>
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** The school's own Twilio account: once connected, WhatsApp/SMS go from it only. */
export function TwilioAccountSettings({ account }: { account: TwilioAccountView | null }) {
  const [editing, setEditing] = useState(false);
  return (
    <section aria-labelledby="twilio-title" className="surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="twilio-title" className="text-heading">
            Sending account
          </h2>
          <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">
            {account
              ? "Messages go from the school's own Twilio account and numbers, and only from them. The school pays Twilio directly."
              : "Messages go from Skool OS's shared account. Connect the school's own Twilio account to send from your own WhatsApp number and SMS sender ID."}
          </p>
        </div>
        <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", account ? "tone-emerald border-tone/40 bg-tone/10 text-tone" : "text-muted-foreground")}>
          {account ? "School's own" : "Skool OS shared"}
        </span>
      </div>

      {account && !editing ? (
        <>
          <dl className="mt-4 grid gap-x-6 gap-y-2 border-t pt-4 text-sm sm:grid-cols-2">
            <Detail label="Account" value={`${account.accountSid.slice(0, 6)}…${account.accountSid.slice(-4)}`} />
            <Detail label="WhatsApp from" value={account.whatsappFrom ?? "Not set"} />
            <Detail label="SMS from" value={account.smsFrom ?? "Not set"} />
            {account.whatsappContentSid ? <Detail label="WhatsApp template" value={account.whatsappContentSid} /> : null}
          </dl>
          <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
            <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
              Change details
            </Button>
            <RemoveButton
              label="Disconnect"
              confirm="Disconnect the school's Twilio account? The token is deleted and WhatsApp and SMS are switched off."
              action={removeTwilioAccount}
            />
          </div>
        </>
      ) : account ? (
        <div className="mt-4 border-t pt-4">
          <TwilioForm account={account} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
        </div>
      ) : (
        <details className="mt-3 border-t pt-3">
          <summary className="cursor-pointer text-sm text-primary hover:underline">Connect the school&apos;s Twilio account</summary>
          <div className="mt-3">
            <TwilioForm account={null} onDone={() => setEditing(false)} />
          </div>
        </details>
      )}
    </section>
  );
}

function TwilioForm({ account, onDone, onCancel }: { account: TwilioAccountView | null; onDone: () => void; onCancel?: () => void }) {
  const [accountSid, setAccountSid] = useState(account?.accountSid ?? "");
  const [authToken, setAuthToken] = useState("");
  const [whatsappFrom, setWhatsappFrom] = useState(account?.whatsappFrom ?? "");
  const [smsFrom, setSmsFrom] = useState(account?.smsFrom ?? "");
  const [contentSid, setContentSid] = useState(account?.whatsappContentSid ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const needsToken = !account || account.accountSid !== accountSid;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await saveTwilioAccount({ accountSid, authToken, whatsappFrom, smsFrom, whatsappContentSid: contentSid });
      if (r.error) setError(r.error);
      else {
        toast.success(r.success ?? "Saved.");
        setAuthToken("");
        onDone();
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <p className="text-xs text-subtle-foreground">In the Twilio Console, copy the Account SID and Auth Token from the account dashboard.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground">
          Account SID
          <Input value={accountSid} onChange={(e) => setAccountSid(e.target.value.trim())} placeholder="AC…" autoComplete="off" spellCheck={false} className="mt-1" required />
        </label>
        <label className="text-xs text-muted-foreground">
          Auth Token
          <Input type="password" value={authToken} onChange={(e) => setAuthToken(e.target.value)} autoComplete="new-password" className="mt-1" required={needsToken} placeholder={needsToken ? undefined : "Unchanged"} />
        </label>
        <label className="text-xs text-muted-foreground">
          WhatsApp sender number
          <Input value={whatsappFrom} onChange={(e) => setWhatsappFrom(e.target.value.trim())} placeholder="+919876543210" autoComplete="off" spellCheck={false} className="mt-1" />
        </label>
        <label className="text-xs text-muted-foreground">
          SMS number or Messaging Service SID
          <Input value={smsFrom} onChange={(e) => setSmsFrom(e.target.value.trim())} placeholder="+91… or MG…" autoComplete="off" spellCheck={false} className="mt-1" />
        </label>
      </div>
      <label className="block text-xs text-muted-foreground">
        WhatsApp template SID (optional)
        <Input value={contentSid} onChange={(e) => setContentSid(e.target.value.trim())} placeholder="HX…" autoComplete="off" spellCheck={false} className="mt-1" />
        <span className="mt-1 block text-subtle-foreground">An approved template with {"{{1}}"} school name, {"{{2}}"} title, {"{{3}}"} message. Needed to reach parents who haven&apos;t messaged the school in the last 24 hours.</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isPending || !accountSid || (needsToken && !authToken) || (!whatsappFrom && !smsFrom)}>
          {isPending ? "Checking with Twilio…" : account ? "Check and save" : "Connect Twilio"}
        </Button>
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-subtle-foreground">{label}</dt>
      <dd className="truncate text-foreground">{value}</dd>
    </div>
  );
}

function TestEmailButton() {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          const r = await sendTestEmail();
          if (r.error) toast.error(r.error);
          else toast.success(r.success);
        })
      }
    >
      <Send className="h-3.5 w-3.5" /> {isPending ? "Sending…" : "Send test email"}
    </Button>
  );
}

function RemoveButton({ label, confirm, action }: { label: string; confirm: string; action: () => Promise<{ error?: string; success?: string }> }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="text-destructive"
      disabled={isPending}
      onClick={() => {
        if (!window.confirm(confirm)) return;
        startTransition(async () => {
          const r = await action();
          if (r.error) toast.error(r.error);
          else toast.success(r.success);
        });
      }}
    >
      {isPending ? "Disconnecting…" : label}
    </Button>
  );
}
