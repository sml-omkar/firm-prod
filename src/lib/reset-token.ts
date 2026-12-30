import crypto from "node:crypto";

/** How long a welcome / password-reset link stays valid. */
export const RESET_HOURS = 48;

/** Single-use token: only its SHA-256 hash is stored in the database. */
export function newResetToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashResetToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function resetExpiry(): Date {
  return new Date(Date.now() + RESET_HOURS * 3600 * 1000);
}

export function isResetToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(token);
}
