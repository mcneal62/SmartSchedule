/**
 * Sign-in against a real Postgres. Set TEST_DATABASE_URL to an empty database
 * (it is wiped); the suite is skipped without it.
 */
import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import * as schema from "@/db/schema";
import type { DB } from "@/db";
import {
  createSession,
  createSignInRequest,
  endAllSessions,
  endSession,
  LOGIN_TTL_MS,
  MAX_CODE_ATTEMPTS,
  MAX_FAILED_CODES_PER_HOUR,
  MAX_REQUESTS_PER_WINDOW,
  memberForSession,
  purgeExpiredAuth,
  redeemCode,
  redeemLinkToken,
  SESSION_TTL_MS,
} from "@/lib/auth/login";
import { memberForExternalIdentity } from "@/lib/auth/external";

const url = process.env.TEST_DATABASE_URL;
const NOW = new Date("2026-12-28T15:00:00Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);
const MIN = 60_000;

function wrongCode(code: string): string {
  return String((Number(code) + 1) % 1_000_000).padStart(6, "0");
}

describe.skipIf(!url)("sign-in (database)", () => {
  let client: ReturnType<typeof postgres>;
  let db: DB;
  let jordanId: number;
  let samId: number;

  beforeAll(() => {
    execSync("npx drizzle-kit migrate", { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    client = postgres(url!, { max: 2, onnotice: () => {} });
    db = drizzle(client, { schema });
  });

  afterAll(async () => {
    await client?.end();
  });

  beforeEach(async () => {
    await db.execute(
      sql`truncate member_identities, sessions, login_tokens, notifications, signups, shifts, apparatus, members, department restart identity cascade`,
    );
    const rows = await db
      .insert(schema.members)
      .values([
        { name: "Jordan Lee", email: "Jordan@Example.org" },
        { name: "Sam Patel", email: "sam@example.org", role: "admin" },
        { name: "Former Member", email: "former@example.org", active: false },
        { name: "No Email" },
      ])
      .returning({ id: schema.members.id });
    jordanId = rows[0].id;
    samId = rows[1].id;
  });

  async function request(email = "jordan@example.org", now = NOW) {
    const r = await createSignInRequest(db, email, now);
    if (r.status !== "created") throw new Error(`expected created, got ${r.status}`);
    return r;
  }

  it("creates a request for a member's email, ignoring case and spaces", async () => {
    const r = await request("  JORDAN@example.ORG ");
    expect(r.member.id).toBe(jordanId);
    expect(r.code).toMatch(/^\d{6}$/);
    expect(r.expiresAt).toEqual(later(LOGIN_TTL_MS));
    const [row] = await db.select().from(schema.loginTokens);
    expect(row.tokenHash).not.toContain(r.token);
    expect(row.codeHash).not.toContain(r.code);
  });

  it("does nothing for unknown or inactive emails", async () => {
    expect((await createSignInRequest(db, "nobody@example.org", NOW)).status).toBe("unknown_email");
    expect((await createSignInRequest(db, "former@example.org", NOW)).status).toBe("unknown_email");
    expect((await createSignInRequest(db, "", NOW)).status).toBe("unknown_email");
    expect(await db.select().from(schema.loginTokens)).toHaveLength(0);
  });

  it("limits sign-in emails per member", async () => {
    for (let i = 0; i < MAX_REQUESTS_PER_WINDOW; i++) await request("jordan@example.org", later(i * 1000));
    expect((await createSignInRequest(db, "jordan@example.org", later(10_000))).status).toBe("rate_limited");
    expect((await createSignInRequest(db, "sam@example.org", later(10_000))).status).toBe("created");
    expect((await createSignInRequest(db, "jordan@example.org", later(16 * MIN))).status).toBe("created");
  });

  it("redeems a link once, before it expires", async () => {
    const r = await request();
    expect(await redeemLinkToken(db, r.token, later(MIN))).toBe(jordanId);
    expect(await redeemLinkToken(db, r.token, later(2 * MIN))).toBeNull();

    const r2 = await request("jordan@example.org", later(3 * MIN));
    expect(await redeemLinkToken(db, r2.token, later(3 * MIN + LOGIN_TTL_MS))).toBeNull();
    expect(await redeemLinkToken(db, "made-up", NOW)).toBeNull();
    expect(await redeemLinkToken(db, "", NOW)).toBeNull();
  });

  it("refuses a link for a member who was deactivated after it was sent", async () => {
    const r = await request();
    await db.update(schema.members).set({ active: false }).where(eq(schema.members.id, jordanId));
    expect(await redeemLinkToken(db, r.token, later(MIN))).toBeNull();
  });

  it("signs in with the code, once", async () => {
    const r = await request();
    const spaced = `${r.code.slice(0, 3)} ${r.code.slice(3)}`;
    expect(await redeemCode(db, "Jordan@example.org", spaced, later(MIN))).toEqual({ ok: true, memberId: jordanId });
    expect(await redeemCode(db, "jordan@example.org", r.code, later(MIN))).toEqual({ ok: false, reason: "invalid" });
    // The link from the same email is used up too.
    expect(await redeemLinkToken(db, r.token, later(MIN))).toBeNull();
  });

  it("only accepts the newest request's code", async () => {
    const first = await request();
    const second = await request("jordan@example.org", later(MIN));
    if (first.code !== second.code) {
      expect((await redeemCode(db, "jordan@example.org", first.code, later(2 * MIN))).ok).toBe(false);
    }
    expect((await redeemCode(db, "jordan@example.org", second.code, later(2 * MIN))).ok).toBe(true);
  });

  it("rejects expired codes and codes for the wrong member", async () => {
    const r = await request();
    expect((await redeemCode(db, "sam@example.org", r.code, later(MIN))).ok).toBe(false);
    expect((await redeemCode(db, "jordan@example.org", r.code, later(LOGIN_TTL_MS + 1))).ok).toBe(false);
    expect((await redeemCode(db, "jordan@example.org", "12345", later(MIN))).ok).toBe(false);
  });

  it("stops accepting a request's code after too many wrong tries, but the link still works", async () => {
    const r = await request();
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
      expect((await redeemCode(db, "jordan@example.org", wrongCode(r.code), later(MIN))).ok).toBe(false);
    }
    expect((await redeemCode(db, "jordan@example.org", r.code, later(MIN))).ok).toBe(false);
    expect(await redeemLinkToken(db, r.token, later(MIN))).toBe(jordanId);
  });

  it("locks code entry for an hour after too many wrong codes across requests", async () => {
    let lastResult;
    let latest = await request();
    for (let i = 0; i < MAX_FAILED_CODES_PER_HOUR; i++) {
      if (i > 0 && i % MAX_CODE_ATTEMPTS === 0) latest = await request("jordan@example.org", later(i * 1000));
      lastResult = await redeemCode(db, "jordan@example.org", wrongCode(latest.code), later(i * 1000 + 500));
    }
    expect(lastResult).toEqual({ ok: false, reason: "locked" });
    const fresh = await request("jordan@example.org", later(20 * MIN));
    expect(await redeemCode(db, "jordan@example.org", fresh.code, later(20 * MIN + 1000))).toEqual({
      ok: false,
      reason: "locked",
    });
    const afterHour = await request("jordan@example.org", later(61 * MIN));
    expect((await redeemCode(db, "jordan@example.org", afterHour.code, later(62 * MIN))).ok).toBe(true);
  });

  it("keeps sessions for 30 days and ends them on sign-out", async () => {
    const s = await createSession(db, jordanId, NOW, "Mozilla/5.0");
    expect(s.expiresAt).toEqual(later(SESSION_TTL_MS));
    expect((await memberForSession(db, s.token, later(MIN)))?.id).toBe(jordanId);
    expect(await memberForSession(db, s.token, later(SESSION_TTL_MS + 1))).toBeNull();
    expect(await memberForSession(db, "made-up", NOW)).toBeNull();
    expect(await memberForSession(db, undefined, NOW)).toBeNull();

    await endSession(db, s.token);
    expect(await memberForSession(db, s.token, later(MIN))).toBeNull();
  });

  it("drops sessions of deactivated members and can sign a member out everywhere", async () => {
    const a = await createSession(db, jordanId, NOW);
    const b = await createSession(db, samId, NOW);
    await db.update(schema.members).set({ active: false }).where(eq(schema.members.id, jordanId));
    expect(await memberForSession(db, a.token, later(MIN))).toBeNull();

    await endAllSessions(db, samId);
    expect(await memberForSession(db, b.token, later(MIN))).toBeNull();
  });

  it("purges expired sessions and old sign-in requests", async () => {
    await request();
    await createSession(db, jordanId, NOW);
    const keep = await createSession(db, samId, later(SESSION_TTL_MS));
    await purgeExpiredAuth(db, later(SESSION_TTL_MS + MIN));
    expect(await db.select().from(schema.loginTokens)).toHaveLength(0);
    const left = await db.select().from(schema.sessions);
    expect(left).toHaveLength(1);
    expect((await memberForSession(db, keep.token, later(SESSION_TTL_MS + MIN)))?.id).toBe(samId);
  });

  it("treats member emails as unique regardless of case", async () => {
    await expect(db.insert(schema.members).values({ name: "Dup", email: "JORDAN@example.org" })).rejects.toThrow();
  });

  describe("outside sign-in (single sign-on seam)", () => {
    const portal = { provider: "portal", subject: "user-123" };

    it("links a member by verified email, then matches by the service's id", async () => {
      expect(await memberForExternalIdentity(db, { ...portal, email: "JORDAN@example.org", emailVerified: true })).toBe(
        jordanId,
      );
      // Later sign-ins match the link even if the email at the service changes.
      expect(await memberForExternalIdentity(db, { ...portal, email: "new@example.org", emailVerified: true })).toBe(
        jordanId,
      );
    });

    it("won't link on an unverified email, an unknown email, or a blank id", async () => {
      expect(await memberForExternalIdentity(db, { ...portal, email: "jordan@example.org" })).toBeNull();
      expect(await memberForExternalIdentity(db, { ...portal, email: "nobody@example.org", emailVerified: true })).toBeNull();
      expect(await memberForExternalIdentity(db, { provider: "portal", subject: " ", email: "jordan@example.org", emailVerified: true })).toBeNull();
      expect(await db.select().from(schema.memberIdentities)).toHaveLength(0);
    });

    it("refuses deactivated members and won't replace an existing link", async () => {
      await memberForExternalIdentity(db, { ...portal, email: "jordan@example.org", emailVerified: true });
      expect(
        await memberForExternalIdentity(db, { provider: "portal", subject: "other", email: "jordan@example.org", emailVerified: true }),
      ).toBeNull();
      await db.update(schema.members).set({ active: false }).where(eq(schema.members.id, jordanId));
      expect(await memberForExternalIdentity(db, portal)).toBeNull();
    });
  });
});
