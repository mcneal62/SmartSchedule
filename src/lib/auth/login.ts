import { and, desc, eq, gt, isNull, lt, lte, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { loginTokens, members, sessions, type Member } from "@/db/schema";
import { hashCode, hashToken, newCode, newToken, normalizeCode, normalizeEmail, safeEqualHex } from "./tokens";

const MINUTE = 60_000;

/** How long an emailed link and code work. */
export const LOGIN_TTL_MS = 15 * MINUTE;
/** How long a browser stays signed in. */
export const SESSION_TTL_MS = 30 * 24 * 60 * MINUTE;
/** At most this many sign-in emails per member in REQUEST_WINDOW_MS. */
export const MAX_REQUESTS_PER_WINDOW = 5;
export const REQUEST_WINDOW_MS = 15 * MINUTE;
/** Wrong codes before one request stops accepting codes (its link still works). */
export const MAX_CODE_ATTEMPTS = 5;
/** Wrong codes per member per hour, across all requests, before code entry locks. */
export const MAX_FAILED_CODES_PER_HOUR = 10;

/** Active member with this email, matched case-insensitively. */
export async function findActiveMemberByEmail(db: DB, rawEmail: string): Promise<Member | null> {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const [m] = await db
    .select()
    .from(members)
    .where(and(sql`lower(${members.email}) = ${email}`, eq(members.active, true)));
  return m ?? null;
}

export type SignInRequest =
  | { status: "created"; member: Member; token: string; code: string; expiresAt: Date }
  | { status: "unknown_email" }
  | { status: "rate_limited" };

/**
 * Starts a sign-in: creates a single-use link token and code for the member
 * with this email. The caller emails them. Callers must show the same message
 * for every status, so the form doesn't reveal who is a member.
 */
export async function createSignInRequest(db: DB, rawEmail: string, now = new Date()): Promise<SignInRequest> {
  const member = await findActiveMemberByEmail(db, rawEmail);
  if (!member) return { status: "unknown_email" };

  const [{ recent }] = await db
    .select({ recent: sql<number>`count(*)::int` })
    .from(loginTokens)
    .where(
      and(
        eq(loginTokens.memberId, member.id),
        gt(loginTokens.createdAt, new Date(now.getTime() - REQUEST_WINDOW_MS)),
      ),
    );
  if (recent >= MAX_REQUESTS_PER_WINDOW) return { status: "rate_limited" };

  const token = newToken();
  const code = newCode();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(now.getTime() + LOGIN_TTL_MS);
  await db.insert(loginTokens).values({
    memberId: member.id,
    tokenHash,
    codeHash: hashCode(code, tokenHash),
    createdAt: now,
    expiresAt,
  });
  return { status: "created", member, token, code, expiresAt };
}

/** Redeems an emailed link. Returns the member id, or null if it's expired, used or unknown. */
export async function redeemLinkToken(db: DB, token: string, now = new Date()): Promise<number | null> {
  if (!token) return null;
  const [row] = await db
    .update(loginTokens)
    .set({ usedAt: now })
    .where(
      and(eq(loginTokens.tokenHash, hashToken(token)), isNull(loginTokens.usedAt), gt(loginTokens.expiresAt, now)),
    )
    .returning({ memberId: loginTokens.memberId });
  if (!row) return null;
  const [m] = await db.select({ active: members.active }).from(members).where(eq(members.id, row.memberId));
  return m?.active ? row.memberId : null;
}

export type CodeResult = { ok: true; memberId: number } | { ok: false; reason: "invalid" | "locked" };

/**
 * Checks a 6-digit code against the member's newest open sign-in request.
 * Wrong codes count toward per-request and per-hour limits, which keeps
 * guessing impractical.
 */
export async function redeemCode(db: DB, rawEmail: string, rawCode: string, now = new Date()): Promise<CodeResult> {
  const code = normalizeCode(rawCode);
  const member = await findActiveMemberByEmail(db, rawEmail);
  if (!member || code.length !== 6) return { ok: false, reason: "invalid" };

  const [{ failed }] = await db
    .select({ failed: sql<number>`coalesce(sum(${loginTokens.attempts}), 0)::int` })
    .from(loginTokens)
    .where(and(eq(loginTokens.memberId, member.id), gt(loginTokens.createdAt, new Date(now.getTime() - 60 * MINUTE))));
  if (failed >= MAX_FAILED_CODES_PER_HOUR) return { ok: false, reason: "locked" };

  const [open] = await db
    .select()
    .from(loginTokens)
    .where(
      and(
        eq(loginTokens.memberId, member.id),
        isNull(loginTokens.usedAt),
        gt(loginTokens.expiresAt, now),
        lt(loginTokens.attempts, MAX_CODE_ATTEMPTS),
      ),
    )
    .orderBy(desc(loginTokens.createdAt), desc(loginTokens.id))
    .limit(1);
  if (!open) return { ok: false, reason: "invalid" };

  if (safeEqualHex(hashCode(code, open.tokenHash), open.codeHash)) {
    const [used] = await db
      .update(loginTokens)
      .set({ usedAt: now })
      .where(and(eq(loginTokens.id, open.id), isNull(loginTokens.usedAt)))
      .returning({ id: loginTokens.id });
    return used ? { ok: true, memberId: member.id } : { ok: false, reason: "invalid" };
  }

  await db
    .update(loginTokens)
    .set({ attempts: sql`${loginTokens.attempts} + 1` })
    .where(eq(loginTokens.id, open.id));
  return { ok: false, reason: failed + 1 >= MAX_FAILED_CODES_PER_HOUR ? "locked" : "invalid" };
}

export async function createSession(
  db: DB,
  memberId: number,
  now = new Date(),
  userAgent?: string | null,
): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    memberId,
    tokenHash: hashToken(token),
    userAgent: userAgent?.slice(0, 300) ?? null,
    createdAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

/** The signed-in member for a session cookie, or null if it's expired, revoked or the member is inactive. */
export async function memberForSession(db: DB, token: string | undefined, now = new Date()): Promise<Member | null> {
  if (!token) return null;
  const [row] = await db
    .select({ member: members })
    .from(sessions)
    .innerJoin(members, eq(sessions.memberId, members.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now), eq(members.active, true)));
  return row?.member ?? null;
}

export async function endSession(db: DB, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** Signs a member out everywhere, for example when they leave the department. */
export async function endAllSessions(db: DB, memberId: number): Promise<void> {
  await db.delete(sessions).where(eq(sessions.memberId, memberId));
}

/** Deletes expired sessions and sign-in requests older than a day. Run from the hourly job. */
export async function purgeExpiredAuth(db: DB, now = new Date()): Promise<void> {
  const dayAgo = new Date(now.getTime() - 24 * 60 * MINUTE);
  await db.delete(sessions).where(lte(sessions.expiresAt, now));
  await db.delete(loginTokens).where(lte(loginTokens.createdAt, dayAgo));
}
