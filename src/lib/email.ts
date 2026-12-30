import "server-only";
import nodemailer from "nodemailer";
import { ROLE_LABEL, type Role } from "./roles";
import { RESET_HOURS } from "./reset-token";

export type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  from: string;
  secure: boolean;
  mode: "password" | "oauth2";
  pass?: string;
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
};

/** SMTP comes from .env so Entra / app-password credentials are never stored in the database.
 *  Default target is Microsoft 365 / Exchange Online (smtp.office365.com:587, STARTTLS).
 *  By default SMTP_USER = mailbox UPN and SMTP_PASS = Entra SMTP app password.
 *  If all AZURE_* values are set, Entra OAuth2 / XOAUTH2 is used instead. */
export function smtpConfig(): SmtpConfig | null {
  const host = (process.env.SMTP_HOST ?? "smtp.office365.com").trim();
  const user = (process.env.SMTP_USER ?? "").trim();
  const pass = process.env.SMTP_PASS ?? "";
  const tenantId = (process.env.AZURE_TENANT_ID ?? "").trim();
  const clientId = (process.env.AZURE_CLIENT_ID ?? "").trim();
  const clientSecret = process.env.AZURE_CLIENT_SECRET ?? "";
  const mode: "password" | "oauth2" = tenantId && clientId && clientSecret ? "oauth2" : "password";
  if (!host || !user) return null;
  if (mode === "password" && !pass) return null;
  if (mode === "oauth2" && (!tenantId || !clientId || !clientSecret)) return null;
  const port = Number(process.env.SMTP_PORT ?? 587) || 587;
  const secure = process.env.SMTP_SECURE === "true" || (process.env.SMTP_SECURE === undefined && port === 465);
  return {
    host, port, user, secure, mode, pass,
    from: (process.env.SMTP_FROM ?? user).trim(),
    tenantId, clientId, clientSecret,
  };
}

/** Absolute URL used in emails, from APP_URL or the incoming request headers. */
export function appOrigin(h?: Headers): string {
  const configured = (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (h) {
    const host = h.get("x-forwarded-host") ?? h.get("host");
    if (host) {
      const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
      return `${proto}://${host}`;
    }
  }
  return "http://localhost:3100";
}

/** Turn common Microsoft 365 / Entra SMTP errors into an actionable message for the administrator. */
export function mailErrorHint(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/535|Authentication unsuccessful|invalid credentials|EAUTH/i.test(msg)) {
    return `${msg} — For Microsoft 365 / Entra: enable Authenticated SMTP on the mailbox, use the full email address (UPN) as SMTP_USER, and use a current Entra app password as SMTP_PASS (or set AZURE_TENANT_ID / AZURE_CLIENT_ID / AZURE_CLIENT_SECRET to use Entra OAuth2).`;
  }
  if (/AUTH not supported|STARTTLS|EHLO/i.test(msg)) {
    return `${msg} — Use SMTP_HOST=smtp.office365.com, SMTP_PORT=587, SMTP_SECURE=false (STARTTLS).`;
  }
  return msg;
}

async function entraAccessToken(cfg: SmtpConfig): Promise<string> {
  const body = new URLSearchParams({
    client_id: cfg.clientId!,
    client_secret: cfg.clientSecret!,
    scope: "https://outlook.office365.com/.default",
    grant_type: "client_credentials",
  });
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId!)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await res.json().catch(() => ({})) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    throw new Error(`Entra token request failed (${res.status}): ${data.error_description ?? data.error ?? "check AZURE_TENANT_ID, AZURE_CLIENT_ID and AZURE_CLIENT_SECRET."}`);
  }
  return data.access_token;
}

export async function sendMail(opts: { to: string; subject: string; text: string; html?: string }): Promise<void> {
  const cfg = smtpConfig();
  if (!cfg) throw new Error("SMTP is not configured. Set SMTP_USER and SMTP_PASS (or AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET for OAuth2) in .env.");
  const auth = cfg.mode === "oauth2"
    ? { type: "OAuth2" as const, user: cfg.user, accessToken: await entraAccessToken(cfg) }
    : { user: cfg.user, pass: cfg.pass! };
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure,
    auth,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  await transport.sendMail({ from: cfg.from, to: opts.to, subject: opts.subject, text: opts.text, ...(opts.html ? { html: opts.html } : {}) });
}

/** Sent when an administrator adds a person with a temporary password. */
export async function sendWelcomeEmail(input: {
  name: string;
  email: string;
  password: string;
  resetUrl: string;
  roles: Role[];
}): Promise<void> {
  const access = input.roles.map((r) => ROLE_LABEL[r]).join(", ");
  await sendMail({
    to: input.email,
    subject: "Your FIRM account is ready – set your password",
    text: [
      `Hello ${input.name},`,
      "",
      "An administrator has created your FIRM (Fleet Exit Cycle – Sanghvi Movers Limited) account.",
      "",
      `Sign in: ${input.resetUrl.replace(/\/reset-password.*$/, "/login")}`,
      "Email: " + input.email,
      "Temporary password: " + input.password,
      "",
      `Before you start, set your own password here (valid for ${RESET_HOURS} hours):`,
      input.resetUrl,
      "",
      `Assigned access: ${access}. ${input.roles.length > 1 ? "After signing in you can switch between your dashboards using “Act as” in the user menu." : ""}`,
      "",
      "If you did not expect this email, contact your FIRM administrator.",
    ].join("\n"),
  });
}

/** Quick credential check from Admin → Settings, sent to the administrator's own mailbox. */
export async function sendTestEmail(to: string): Promise<void> {
  await sendMail({
    to,
    subject: "FIRM – email delivery test",
    text: `Hello,\n\nThis is a test email from FIRM (Fleet Exit Cycle – Sanghvi Movers Limited). Your Microsoft 365 / Entra SMTP settings are working.\n\nNo action is needed.`,
  });
}
