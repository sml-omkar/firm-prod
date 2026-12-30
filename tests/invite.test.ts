import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import * as wf from "@/lib/workflow";
import { loadActor } from "@/lib/auth";
import { mailErrorHint, sendTestEmail, smtpConfig } from "@/lib/email";
import { as, freshDb } from "./helpers";

const sent: { from?: string; to?: string; subject?: string; text?: string }[] = [];
const transports: Record<string, unknown>[] = [];
let failNext = false;

vi.mock("nodemailer", () => ({
  default: {
    createTransport: (opts: Record<string, unknown>) => {
      transports.push(opts);
      return {
        sendMail: async (m: { from?: string; to?: string; subject?: string; text?: string }) => {
          if (failNext) { failNext = false; throw new Error("535 5.7.3 Authentication unsuccessful"); }
          sent.push(m);
          return { messageId: "test-message" };
        },
      };
    },
  },
}));

function setSmtp(on: boolean) {
  process.env.SMTP_HOST = on ? "smtp.office365.com" : "";
  process.env.SMTP_PORT = "587";
  process.env.SMTP_USER = on ? "firm@sanghvimovers.com" : "";
  process.env.SMTP_PASS = on ? "entra-app-password" : "";
  process.env.SMTP_FROM = on ? "FIRM <firm@sanghvimovers.com>" : "";
  delete process.env.AZURE_TENANT_ID;
  delete process.env.AZURE_CLIENT_ID;
  delete process.env.AZURE_CLIENT_SECRET;
}

async function tokenFromEmail() {
  const body = sent[sent.length - 1]?.text ?? "";
  const m = body.match(/\/reset-password\?token=([A-Za-z0-9_-]+)/);
  expect(m).toBeTruthy();
  return m![1];
}

async function admin() {
  return as(await getDb(), "ADMIN");
}

beforeEach(async () => {
  sent.length = 0;
  transports.length = 0;
  failNext = false;
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  setSmtp(true);
  vi.unstubAllGlobals();
  await freshDb();
});

describe("welcome email and password reset", () => {
  it("emails the temporary password and a single-use reset link, then lets the user set their password and use their roles", async () => {
    const admin = await as(await getDb(), "ADMIN");
    const res = await wf.saveUser(admin, {
      name: "Jane Doe", email: "jane@sanghvimovers.com", roles: ["FPNA", "SALES"],
      buCode: "", designation: "Analyst", password: "temp-password-123",
      appUrl: "https://firm.sanghvimovers.com",
    });
    expect(res).toMatchObject({ emailSent: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("jane@sanghvimovers.com");
    expect(sent[0].from).toBe("FIRM <firm@sanghvimovers.com>");
    expect(sent[0].text).toContain("temp-password-123");
    expect(sent[0].text).toContain("https://firm.sanghvimovers.com/reset-password?token=");
    expect(sent[0].text).toContain("FP&A");
    expect(sent[0].text).toContain("Business Team");
    expect(sent[0].text).toContain("Act as");

    const token = await tokenFromEmail();
    expect(await wf.validateResetToken(token)).toMatchObject({ email: "jane@sanghvimovers.com" });
    expect(await wf.validateResetToken("not-a-real-token")).toBeNull();

    const db = await getDb();
    const [before] = await db.select().from(schema.users).where(eq(schema.users.email, "jane@sanghvimovers.com"));
    expect(await bcrypt.compare("temp-password-123", before.passwordHash)).toBe(true);

    await expect(wf.completePasswordReset(token, "short")).rejects.toThrow(/10 characters/);
    await wf.completePasswordReset(token, "new-strong-password-1");

    // Link is single-use and the old password stops working.
    await expect(wf.completePasswordReset(token, "another-password-1")).rejects.toThrow(/invalid or has expired/);
    const [after] = await db.select().from(schema.users).where(eq(schema.users.email, "jane@sanghvimovers.com"));
    expect(await bcrypt.compare("temp-password-123", after.passwordHash)).toBe(false);
    expect(await bcrypt.compare("new-strong-password-1", after.passwordHash)).toBe(true);
    expect(after.resetTokenHash).toBeNull();

    // Multi-role access: the actor can act as either assigned role (the "Act as" switcher).
    const u = after;
    expect(await loadActor(u.id, "FPNA")).toMatchObject({ role: "FPNA", roles: ["FPNA", "SALES"] });
    expect(await loadActor(u.id, "SALES")).toMatchObject({ role: "SALES", roles: ["FPNA", "SALES"] });
    expect(await loadActor(u.id, "CEO")).toMatchObject({ role: "FPNA" }); // not assigned -> default role
  });

  it("still creates the person when SMTP is not configured, and reports why no email was sent", async () => {
    setSmtp(false);
    expect(smtpConfig()).toBeNull();
    const res = await wf.saveUser(await admin(), {
      name: "No Mail", email: "nomail@sanghvimovers.com", roles: ["INSURANCE"], password: "temp-password-123",
    });
    expect(res.emailSent).toBe(false);
    expect(res.emailError).toMatch(/SMTP/);
    expect(sent).toHaveLength(0);
    const db = await getDb();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.email, "nomail@sanghvimovers.com"));
    expect(u.passwordHash).not.toBe("temp-password-123");
    expect(u.resetTokenHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("keeps the person created if the SMTP server rejects the message", async () => {
    failNext = true;
    const res = await wf.saveUser(await admin(), {
      name: "Mail Fail", email: "fail@sanghvimovers.com", roles: ["MARKETING"], password: "temp-password-123",
    });
    expect(res.emailSent).toBe(false);
    expect(res.emailError).toMatch(/Authentication unsuccessful/);
    expect(res.emailError).toMatch(/Authenticated SMTP/);
    const db = await getDb();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.email, "fail@sanghvimovers.com"));
    expect(u).toBeTruthy();
  });

  it("rejects expired or deactivated reset links", async () => {
    const admin = await as(await getDb(), "ADMIN");
    await wf.saveUser(admin, {
      name: "Expiry Test", email: "expiry@sanghvimovers.com", roles: ["TREASURY"], password: "temp-password-123",
    });
    const token = await tokenFromEmail();
    const db = await getDb();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.email, "expiry@sanghvimovers.com"));
    await db.update(schema.users).set({ resetExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.users.id, u.id));
    expect(await wf.validateResetToken(token)).toBeNull();
    await expect(wf.completePasswordReset(token, "new-strong-password-1")).rejects.toThrow(/expired/);

    await db.update(schema.users).set({ resetExpiresAt: new Date(Date.now() + 3600e3) }).where(eq(schema.users.id, u.id));
    await wf.setUserActive(admin, u.id, false);
    expect(await wf.validateResetToken(token)).toBeNull();
  });

  it("requires an administrator to add people", async () => {
    await expect(wf.saveUser(await as(await getDb(), "FPNA"), {
      name: "Blocked", email: "blocked@sanghvimovers.com", roles: ["SALES"], password: "temp-password-123",
    })).rejects.toThrow(/Only/);
  });

  it("demo admin can add real people who share the same data and can switch their assigned roles", async () => {
    process.env.DEMO_MODE = "true";
    const db = await getDb();
    const demoAdmin = await admin();
    expect(demoAdmin.email).toBe("admin@firm.local");
    const res = await wf.saveUser(demoAdmin, {
      name: "Real Person", email: "real.person@sanghvimovers.com", roles: ["FPNA", "MAINTENANCE"],
      password: "temp-password-123",
    });
    expect(res.emailSent).toBe(true);
    const users = await db.select().from(schema.users);
    expect(users.length).toBe(19); // 18 seeded demo accounts + the real person, in the same database
    const [real] = users.filter((u) => u.email === "real.person@sanghvimovers.com");
    expect(await loadActor(real.id, "FPNA")).toMatchObject({ role: "FPNA", roles: ["FPNA", "MAINTENANCE"] });
    expect(await loadActor(real.id, "MAINTENANCE")).toMatchObject({ role: "MAINTENANCE", roles: ["FPNA", "MAINTENANCE"] });
  });

  it("uses Entra app-password SMTP auth by default and gives a Microsoft 365 hint on auth errors", async () => {
    expect(smtpConfig()).toMatchObject({ host: "smtp.office365.com", port: 587, secure: false, mode: "password", user: "firm@sanghvimovers.com", pass: "entra-app-password" });
    await expect(sendTestEmail("firm@sanghvimovers.com")).resolves.toBeUndefined();
    expect(transports[0].auth).toEqual({ user: "firm@sanghvimovers.com", pass: "entra-app-password" });
    expect(transports[0]).toMatchObject({ requireTLS: true, secure: false });

    failNext = true;
    const adminActor = await admin();
    const res = await wf.saveUser(adminActor, {
      name: "Entra Fail", email: "entra-fail@sanghvimovers.com", roles: ["SALES"], password: "temp-password-123",
    });
    expect(res.emailSent).toBe(false);
    expect(res.emailError).toMatch(/Authenticated SMTP/);
    expect(mailErrorHint(new Error("AUTH not supported"))).toMatch(/smtp.office365.com/);
  });

  it("selects Microsoft Entra OAuth2 / XOAUTH2 automatically when all AZURE_* values are set", async () => {
    process.env.AZURE_TENANT_ID = "tenant-123";
    process.env.AZURE_CLIENT_ID = "app-456";
    process.env.AZURE_CLIENT_SECRET = "secret-789";
    expect(smtpConfig()?.mode).toBe("oauth2");
    expect(() => smtpConfig()).not.toThrow();

    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ access_token: "entra-bearer-token" }) }));
    vi.stubGlobal("fetch", fetchMock);
    await sendTestEmail("firm@sanghvimovers.com");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://login.microsoftonline.com/tenant-123/oauth2/v2.0/token");
    expect(String(init.body)).toContain("scope=https%3A%2F%2Foutlook.office365.com%2F.default");
    expect(transports[0].auth).toEqual({ type: "OAuth2", user: "firm@sanghvimovers.com", accessToken: "entra-bearer-token" });
    expect(sent[sent.length - 1].subject).toBe("FIRM – email delivery test");
    vi.unstubAllGlobals();
  });
});
