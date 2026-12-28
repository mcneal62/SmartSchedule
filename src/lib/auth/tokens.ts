import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** A random, URL-safe secret for sign-in links and session cookies (256 bits). */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What we store instead of a token, so a database leak can't be used to sign in. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A 6-digit sign-in code, for when the emailed link opens in a different browser. */
export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Codes are salted with their request's token hash, so equal codes hash differently. */
export function hashCode(code: string, tokenHash: string): string {
  return createHash("sha256").update(`${tokenHash}:${code}`).digest("hex");
}

/** Constant-time comparison of two hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Keeps only digits, so "123 456" and "123-456" both work. */
export function normalizeCode(raw: string): string {
  return raw.replace(/\D/g, "");
}

/**
 * Where to go after signing in. Only paths on this site are allowed, so a
 * crafted link can't bounce someone to another website.
 */
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== "string") return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return "/";
  if (raw.startsWith("/login")) return "/";
  return raw;
}
