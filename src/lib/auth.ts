import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Actor } from "./actor";
import type { Role } from "./roles";
import { ROLES } from "./roles";
import { loadBus } from "./bus";

const COOKIE = "firm_session";
const HOURS = 12;

function secret() {
  const s = process.env.SESSION_SECRET ?? "";
  if (s.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters (see .env.example).");
  return new TextEncoder().encode(s);
}

export async function loadActor(userId: number, wantedRole?: string): Promise<Actor | null> {
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!u || !u.active) return null;
  const roles = (await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, userId)))
    .map((r) => r.role as Role).filter((r) => (ROLES as readonly string[]).includes(r));
  if (roles.length === 0) return null;
  const role = roles.includes(wantedRole as Role) ? (wantedRole as Role) : roles[0];
  return { id: u.id, name: u.name, email: u.email, roles, role, buCode: u.buCode };
}

export async function getActor(): Promise<Actor | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    // Re-read the user every request: deactivation and role changes apply immediately.
    const actor = await loadActor(Number(payload.sub), String(payload.role ?? ""));
    if (actor) await loadBus();
    return actor;
  } catch {
    return null;
  }
}

export async function requireActor(): Promise<Actor> {
  const a = await getActor();
  if (!a) redirect("/login");
  return a;
}

async function setSession(userId: number, role: string) {
  const token = await new SignJWT({ role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(`${HOURS}h`)
    .sign(secret());
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: HOURS * 3600,
  });
}

export async function signIn(email: string, password: string): Promise<string | null> {
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email.trim().toLowerCase()));
  if (!u || !u.active || !(await bcrypt.compare(password, u.passwordHash))) return "Email or password is wrong.";
  const actor = await loadActor(u.id);
  if (!actor) return "Your account has no role yet. Ask the administrator.";
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, u.id));
  await setSession(u.id, actor.role);
  return null;
}

export async function switchRole(role: string) {
  const a = await requireActor();
  if (!a.roles.includes(role as Role)) return;
  await setSession(a.id, role);
}

export async function signOut() {
  const jar = await cookies();
  jar.delete(COOKIE);
}
