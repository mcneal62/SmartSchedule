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
  listUpcomingShifts,
  notifyCancellation,
  notifySignupConfirmed,
  saveSeats,
  sendDueReminders,
  signUp,
} from "@/lib/scheduling";
import { planAmbulanceSeats, planFireSeats, QUALIFICATION_KEYS } from "@/lib/positions";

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
      sql`truncate notifications, signups, shifts, apparatus_seats, member_apparatus, apparatus, members, department restart identity cascade`,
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
    // Officer (required), Driver (required), Firefighter (optional).
    await saveSeats(db, 1, planFireSeats({ ridingPositions: 3, officerRequired: true, driverRequired: true, requiredRear: 0 }));
    const all = QUALIFICATION_KEYS;
    await db.insert(schema.members).values([
      { name: "Chief Officer", role: "officer", email: "officer@example.org", positions: all },
      { name: "Jordan Lee", email: "jordan@example.org", phone: "+15551234567", smsOptIn: true, positions: all },
      { name: "Sam Patel", email: "sam@example.org", positions: all },
      { name: "Casey Morgan", email: "casey@example.org", positions: all },
      { name: "Riley Fox", email: "riley@example.org", positions: all },
    ]);
    await db.insert(schema.memberApparatus).values([1, 2, 3, 4, 5].map((memberId) => ({ memberId, apparatusId: 1 })));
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

  /** Seat ids of Engine 1 in order: officer, driver, firefighter. */
  async function seats(apparatusId = 1) {
    const rows = await db
      .select()
      .from(schema.apparatusSeats)
      .where(sql`${schema.apparatusSeats.apparatusId} = ${apparatusId}`)
      .orderBy(schema.apparatusSeats.sort);
    return rows.map((r) => r.id);
  }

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
    const [officer, driver, ff] = await seats();
    const { signupId } = await signUp(db, { shiftId: shift.id, memberId: 2, seatId: driver }, NOW);
    await expect(signUp(db, { shiftId: shift.id, memberId: 2, seatId: ff }, NOW)).rejects.toThrow(/already signed up/);
    await expect(signUp(db, { shiftId: shift.id, memberId: 3, seatId: driver }, NOW)).rejects.toThrow(/taken/);
    await signUp(db, { shiftId: shift.id, memberId: 3, seatId: officer }, NOW);
    await signUp(db, { shiftId: shift.id, memberId: 4, seatId: ff }, NOW);
    await expect(signUp(db, { shiftId: shift.id, memberId: 5, seatId: ff }, NOW)).rejects.toThrow(/taken/);

    await notifySignupConfirmed(db, deps, signupId);
    expect(emails.map((e) => e.to)).toEqual(["jordan@example.org"]);
    expect(texts.map((t) => t.to)).toEqual(["+15551234567"]);
  });

  it("does not oversell the last seat under concurrent signups", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06");
    const [, driver] = await seats();
    const results = await Promise.allSettled(
      [1, 2, 3, 4, 5].map((memberId) => signUp(db, { shiftId: shift.id, memberId, seatId: driver }, NOW)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("alerts officers when a cancellation drops below minimum", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06");
    const [officer, driver] = await seats();
    const a = await signUp(db, { shiftId: shift.id, memberId: 2, seatId: officer }, NOW);
    await signUp(db, { shiftId: shift.id, memberId: 3, seatId: driver }, NOW);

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
    const [officer] = await seats();
    const a = await signUp(db, { shiftId: shift.id, memberId: 2, seatId: officer }, NOW);
    await expect(cancelSignup(db, { signupId: a.signupId, memberId: 3 }, NOW)).rejects.toThrow(/not found/);
  });

  it("sends each reminder once, only inside the window, and retries failures", async () => {
    await generateShifts(db, 3, NOW);
    const tomorrow = await shiftOn("2026-12-06"); // starts 2026-12-06 12:00Z, 21h away
    const later = await shiftOn("2026-12-07"); // 45h away, outside the window
    const [officer] = await seats();
    await signUp(db, { shiftId: tomorrow.id, memberId: 3, seatId: officer }, NOW);
    await signUp(db, { shiftId: later.id, memberId: 4, seatId: officer }, NOW);

    failEmail = true;
    expect(await sendDueReminders(db, deps, NOW)).toMatchObject({ candidates: 1, sent: 0, failed: 1 });
    failEmail = false;
    expect(await sendDueReminders(db, deps, NOW)).toMatchObject({ sent: 1 });
    expect(await sendDueReminders(db, deps, NOW)).toMatchObject({ sent: 0, failed: 0 });
    expect(emails.map((e) => e.to)).toEqual(["sam@example.org"]);

    const [row] = await db.select().from(schema.notifications);
    expect(row).toMatchObject({ status: "sent", attempts: 2, kind: "shift_reminder" });
  });

  it("lets members sign up only for positions and apparatus they're qualified for", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06");
    const [officer, driver] = await seats();
    await db.update(schema.members).set({ positions: ["firefighter"] }).where(sql`id = 3`);
    await expect(signUp(db, { shiftId: shift.id, memberId: 3, seatId: officer }, NOW)).rejects.toThrow(
      /Needs the Officer qualification/,
    );
    await expect(signUp(db, { shiftId: shift.id, memberId: 3, seatId: driver }, NOW)).rejects.toThrow(
      /Needs the Driver \/ Pump Operator qualification/,
    );
    await db.delete(schema.memberApparatus).where(sql`member_id = 4`);
    await expect(signUp(db, { shiftId: shift.id, memberId: 4, seatId: officer }, NOW)).rejects.toThrow(
      /Needs the Engine 1 apparatus qualification/,
    );
  });

  it("needs the aerial qualification to drive a ladder", async () => {
    const [ladder] = await db
      .insert(schema.apparatus)
      .values({ name: "Ladder 1", kind: "ladder" })
      .returning({ id: schema.apparatus.id });
    await saveSeats(db, ladder.id, planFireSeats({ ridingPositions: 2, officerRequired: true, driverRequired: true, requiredRear: 0 }));
    await db.insert(schema.memberApparatus).values({ memberId: 2, apparatusId: ladder.id });
    await db.update(schema.members).set({ positions: ["driver_pump"] }).where(sql`id = 2`);
    await generateShifts(db, 2, NOW);
    const shift = (await db.select().from(schema.shifts)).find(
      (s) => s.apparatusId === ladder.id && s.startsAt.toISOString().startsWith("2026-12-06"),
    )!;
    const [, driver] = await seats(ladder.id);
    await expect(signUp(db, { shiftId: shift.id, memberId: 2, seatId: driver }, NOW)).rejects.toThrow(/Aerial Operator/);
    await db.update(schema.members).set({ positions: ["driver_aerial"] }).where(sql`id = 2`);
    await expect(signUp(db, { shiftId: shift.id, memberId: 2, seatId: driver }, NOW)).resolves.toBeTruthy();
  });

  it("keeps members with scheduling access off from signing up", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06");
    const [officer] = await seats();
    await db.update(schema.members).set({ schedulingAccess: "disabled" }).where(sql`id = 2`);
    await expect(signUp(db, { shiftId: shift.id, memberId: 2, seatId: officer }, NOW)).rejects.toThrow(
      /scheduling access is off/,
    );
  });

  it("lets volunteers share a seat across parts of a shift, and counts them toward minimum staffing", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06"); // 7 AM Dec 6 to 7 AM Dec 7 New York
    const [officer, driver] = await seats();
    const h = (n: number) => new Date(shift.startsAt.getTime() + n * 3_600_000);
    await db.update(schema.members).set({ platoon: "V" }).where(sql`id in (3, 4)`);

    // Only volunteers can take part of a shift.
    await expect(
      signUp(db, { shiftId: shift.id, memberId: 2, seatId: driver, startsAt: h(0), endsAt: h(12) }, NOW),
    ).rejects.toThrow(/Only volunteers/);

    await signUp(db, { shiftId: shift.id, memberId: 3, seatId: driver, startsAt: h(12), endsAt: h(24) }, NOW);
    await expect(
      signUp(db, { shiftId: shift.id, memberId: 4, seatId: driver, startsAt: h(10), endsAt: h(14) }, NOW),
    ).rejects.toThrow(/taken for part of that time/);
    await signUp(db, { shiftId: shift.id, memberId: 4, seatId: driver, startsAt: h(0), endsAt: h(12) }, NOW);
    // A whole-shift member can't take a seat someone holds for part of the shift.
    await expect(signUp(db, { shiftId: shift.id, memberId: 2, seatId: driver }, NOW)).rejects.toThrow(/taken/);
    // Times must sit inside the shift.
    await expect(
      signUp(db, { shiftId: shift.id, memberId: 5, seatId: officer, startsAt: h(-1), endsAt: h(2) }, NOW),
    ).rejects.toThrow(/inside the shift|Only volunteers/);

    await signUp(db, { shiftId: shift.id, memberId: 2, seatId: officer }, NOW);
    const view = (await listUpcomingShifts(db, 3, NOW)).find((s) => s.id === shift.id)!;
    expect(view.staffing).toMatchObject({ requiredFilled: 2, requiredTotal: 2, short: false, openOptional: 1 });
    expect(view.crew.filter((c) => c.seatId === driver)).toHaveLength(2);
  });

  it("leaves hidden apparatus off the schedule and won't create their shifts", async () => {
    await db.update(schema.apparatus).set({ scheduled: false }).where(sql`id = 1`);
    expect(await generateShifts(db, 2, NOW)).toBe(0);
    await db.update(schema.apparatus).set({ scheduled: true }).where(sql`id = 1`);
    await generateShifts(db, 2, NOW);
    await db.update(schema.apparatus).set({ scheduled: false }).where(sql`id = 1`);
    expect(await listUpcomingShifts(db, 3, NOW)).toHaveLength(0);
    const shift = await shiftOn("2026-12-06");
    const [officer] = await seats();
    await expect(signUp(db, { shiftId: shift.id, memberId: 2, seatId: officer }, NOW)).rejects.toThrow(
      /isn't on the SmartSchedule list/,
    );
  });

  it("keeps seat ids when riding positions change, and won't remove a seat someone holds", async () => {
    await generateShifts(db, 2, NOW);
    const shift = await shiftOn("2026-12-06");
    const before = await seats();
    await signUp(db, { shiftId: shift.id, memberId: 2, seatId: before[2] }, NOW);

    // Adding a rear seat keeps the first three ids and updates staffing numbers.
    await saveSeats(db, 1, planFireSeats({ ridingPositions: 4, officerRequired: true, driverRequired: true, requiredRear: 1 }), NOW);
    const after = await seats();
    expect(after.slice(0, 3)).toEqual(before);
    const [rig] = await db.select().from(schema.apparatus).where(sql`id = 1`);
    expect(rig).toMatchObject({ minStaffing: 3, maxStaffing: 4 });

    // Turning it into an ambulance would change a seat Jordan holds.
    await expect(
      saveSeats(db, 1, planAmbulanceSeats({ driver: "required", aide: "required", third: "none" }), NOW),
    ).rejects.toThrow(/Jordan Lee is signed up/);
  });
});
