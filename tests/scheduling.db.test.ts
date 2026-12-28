/**
 * Integration tests against a real Postgres. Set TEST_DATABASE_URL to an
 * empty database (it is wiped); the suite is skipped without it.
 */
import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import * as schema from "@/db/schema";
import type { DB } from "@/db";
import { dbNotificationStore } from "@/lib/notifications/store";
import type { DispatchDeps } from "@/lib/notifications/dispatcher";
import type { EmailMessage, SmsMessage } from "@/lib/notifications/types";
import {
  cancelSignup,
  generateShifts,
  notifyCancellation,
  notifySignupConfirmed,
  sendDueReminders,
  signUp,
} from "@/lib/scheduling";

const url = process.env.TEST_DATABASE_URL;
const NOW = new Date("2026-12-05T15:00:00Z"); // 10:00 AM New York

describe.skipIf(!url)("scheduling (database)", () => {
  let client: ReturnType<typeof postgres>;
  let db: DB;
  let emails: EmailMessage[];
  let texts: SmsMessage[];
  let deps: DispatchDeps;
  let failEmail = false;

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
      sql`truncate notifications, signups, shifts, apparatus, members, department restart identity cascade`,
    );
    await db.insert(schema.department).values({
      name: "Test FD",
      timeZone: "America/New_York",
      rotation: "24-48",
      anchorDate: "2026-12-05",
      shiftStartTime: "07:00",
      reminderHoursBefore: 24,
    });
    await db.insert(schema.apparatus).values({ name: "Engine 1", minStaffing: 2, maxStaffing: 3 });
    await db.insert(schema.members).values([
      { name: "Chief Officer", role: "officer", email: "officer@example.org" },
      { name: "Jordan Lee", email: "jordan@example.org", phone: "+15551234567", smsOptIn: true },
      { name: "Sam Patel", email: "sam@example.org" },
      { name: "Casey Morgan", email: "casey@example.org" },
      { name: "Riley Fox", email: "riley@example.org" },
    ]);
    emails = [];
    texts = [];
    failEmail = false;
    deps = {
      email: {
        name: "fake",
        send: async (m) => {
          if (failEmail) throw new Error("boom");
          emails.push(m);
          return { id: `em_${emails.length}` };
        },
      },
      sms: { name: "fake", send: async (m) => (texts.push(m), { id: `SM${texts.length}` }) },
      store: dbNotificationStore(db),
    };
  });

  async function shiftOn(date: string) {
    const rows = await db.select().from(schema.shifts).orderBy(schema.shifts.startsAt);
    return rows.find((s) => s.startsAt.toISOString().startsWith(date))!;
  }

  it("generates shifts idempotently with the right platoons", async () => {
    expect(await generateShifts(db, 3, NOW)).toBe(3);
    expect(await generateShifts(db, 3, NOW)).toBe(0);
    const rows = await db.select().from(schema.shifts).orderBy(schema.shifts.startsAt);
    expect(rows.map((r) => r.platoon)).toEqual(["A", "B", "C"]);
    expect(rows[0].startsAt.toISOString()).toBe("2026-12-05T12:00:00.000Z");
  });

  it("enforces seats, duplicates and confirms by email and SMS", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06");
    const { signupId } = await signUp(db, { shiftId: shift.id, memberId: 2 }, NOW);
    await expect(signUp(db, { shiftId: shift.id, memberId: 2 }, NOW)).rejects.toThrow(/already signed up/);
    await signUp(db, { shiftId: shift.id, memberId: 3 }, NOW);
    await signUp(db, { shiftId: shift.id, memberId: 4 }, NOW);
    await expect(signUp(db, { shiftId: shift.id, memberId: 5 }, NOW)).rejects.toThrow(/full/);

    await notifySignupConfirmed(db, deps, signupId);
    expect(emails.map((e) => e.to)).toEqual(["jordan@example.org"]);
    expect(texts.map((t) => t.to)).toEqual(["+15551234567"]);
  });

  it("does not oversell the last seat under concurrent signups", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06");
    const results = await Promise.allSettled(
      [1, 2, 3, 4, 5].map((memberId) => signUp(db, { shiftId: shift.id, memberId }, NOW)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
  });

  it("alerts officers when a cancellation drops below minimum", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06");
    const a = await signUp(db, { shiftId: shift.id, memberId: 2 }, NOW);
    await signUp(db, { shiftId: shift.id, memberId: 3 }, NOW);

    const result = await cancelSignup(db, { signupId: a.signupId, memberId: 2 }, NOW);
    expect(result).toMatchObject({ staffedAfter: 1, minStaffing: 2, droppedBelowMinimum: true });
    await notifyCancellation(db, deps, result);
    expect(emails.map((e) => e.to).sort()).toEqual(["jordan@example.org", "officer@example.org"]);
    expect(emails.find((e) => e.to === "officer@example.org")!.subject).toMatch(/^Below minimum/);

    await expect(cancelSignup(db, { signupId: a.signupId, memberId: 2 }, NOW)).rejects.toThrow(/not found/);
  });

  it("will not let a member cancel someone else's signup", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06");
    const a = await signUp(db, { shiftId: shift.id, memberId: 2 }, NOW);
    await expect(cancelSignup(db, { signupId: a.signupId, memberId: 3 }, NOW)).rejects.toThrow(/not found/);
  });

  it("sends each reminder once, only inside the window, and retries failures", async () => {
    await generateShifts(db, 3, NOW);
    const tomorrow = await shiftOn("2026-12-06"); // starts 2026-12-06 12:00Z, 21h away
    const later = await shiftOn("2026-12-07"); // 45h away, outside the window
    await signUp(db, { shiftId: tomorrow.id, memberId: 3 }, NOW);
    await signUp(db, { shiftId: later.id, memberId: 4 }, NOW);

    failEmail = true;
    expect(await sendDueReminders(db, deps, NOW)).toMatchObject({ candidates: 1, sent: 0, failed: 1 });
    failEmail = false;
    expect(await sendDueReminders(db, deps, NOW)).toMatchObject({ sent: 1 });
    expect(await sendDueReminders(db, deps, NOW)).toMatchObject({ sent: 0, failed: 0 });
    expect(emails.map((e) => e.to)).toEqual(["sam@example.org"]);

    const [row] = await db.select().from(schema.notifications);
    expect(row).toMatchObject({ status: "sent", attempts: 2, kind: "shift_reminder" });
  });
});
