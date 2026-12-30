import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { smtpConfig } from "@/lib/email";
import { getSettings, SETTING_LABELS, type Settings } from "@/lib/settings";
import { Card, PageHead } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { saveSettingsAction, testEmailAction } from "../../../actions";

export default async function SettingsPage() {
  const a = await requireActor();
  if (a.role !== "ADMIN") notFound();
  const s = await getSettings();
  const smtp = smtpConfig();
  const keys = Object.keys(s) as (keyof Settings)[];
  return (
    <>
      <PageHead eyebrow="Administration" title="Settings" sub="Thresholds and FX rates used by FIRM. Changes apply to new actions; past decisions keep their values in the history." />
      <Card>
        <ActionForm action={saveSettingsAction} submit="Save settings" resetOnOk={false}>
          <div className="grid gap-4 sm:grid-cols-3">
            {keys.map((k) => <label key={k} className="field"><span>{SETTING_LABELS[k] ?? k}</span><input name={k} type="number" step="any" min={0} defaultValue={s[k]} required /></label>)}
          </div>
        </ActionForm>
      </Card>
      <Card title="Email delivery (Microsoft 365 / Entra SMTP)" sub="Sends each new person their temporary password and password reset link from User management.">
        {smtp ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">Configured · <b>{smtp.from}</b> via <b>{smtp.host}:{smtp.port}</b> ({smtp.secure ? "TLS" : "STARTTLS"}) · auth: <b>{smtp.mode === "oauth2" ? "Entra OAuth2 (XOAUTH2)" : "Entra SMTP app password"}</b>. Credentials are read from <code>.env</code>.</p>
            <ActionForm action={testEmailAction} submit={`Send test email to ${a.email}`} tone="secondary" />
          </div>
        ) : (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">Not configured. Set <code>SMTP_USER</code> (company mailbox) and <code>SMTP_PASS</code> (Entra SMTP app password) in <code>.env</code>, plus optional <code>SMTP_HOST=smtp.office365.com</code>, <code>SMTP_PORT=587</code>, <code>SMTP_FROM</code> and <code>APP_URL</code>, then restart the server. If all three <code>AZURE_*</code> values are set instead, Entra OAuth2 is used automatically. Until then people can still be added, but no welcome email is sent.</p>
        )}
      </Card>
    </>
  );
}
