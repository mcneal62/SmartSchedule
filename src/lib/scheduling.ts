import { and, asc, eq, gt, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { apparatus, department, members, shifts, signups, type Department } from "@/db/schema";
import { isRotationKey, planShifts } from "./rotations";
import { localDateString } from "./time";
import { notify, type DispatchDeps } from "./notifications/dispatcher";
import type { Recipient, ShiftContext } from "./notifications/types";

export class SchedulingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SchedulingError";
  }
}

export async function getDepartment(db: DB): Promise<Department> {
  const [row] = await db.select().from(department).limit(1);
  if (!row) throw new SchedulingError("Department settings are missing. Run `npm run db:seed`.");
  return row;
}

/** Creates shifts for every in-service apparatus for the next `days` days. Safe to re-run. */
export async function generateShifts(db: DB, days = 28, now = new Date()): Promise<number> {
  const dept = await getDepartment(db);
  if (!isRotationKey(dept.rotation)) throw new SchedulingError(`Unknown rotation ${dept.rotation}`);
  const planned = planShifts({
    rotation: dept.rotation,
    anchorDate: dept.anchorDate,
    fromDate: localDateString(now, dept.timeZone),
    days,
    shiftStartTime: dept.shiftStartTime,
    timeZone: dept.timeZone,
  });
  const rigs = await db.select().from(apparatus).where(eq(apparatus.inService, true));
  const values = rigs.flatMap((rig) =>
    planned.map((p) => ({ apparatusId: rig.id, platoon: p.platoon, startsAt: p.startsAt, endsAt: p.endsAt })),
  );
  if (values.length === 0) return 0;
  const inserted = await db
    .insert(shifts)
    .values(values)
    .onConflictDoNothing({ target: [shifts.apparatusId, shifts.startsAt] })
    .returning({ id: shifts.id });
  return inserted.length;
}

export interface ShiftView {
  id: number;
  platoon: string;
  startsAt: Date;
  endsAt: Date;
  apparatus: { id: number; name: string; kind: string; minStaffing: number; maxStaffing: number };
  crew: { signupId: number; memberId: number; name: string }[];
}

/** Shifts that have not ended yet, starting from today, with their active crew. */
export async function listUpcomingShifts(db: DB, days = 7, now = new Date()): Promise<ShiftView[]> {
  const until = new Date(now.getTime() + days * 86_400_000);
  const rows = await db
    .select({ shift: shifts, rig: apparatus })
    .from(shifts)
    .innerJoin(apparatus, eq(apparatus.id, shifts.apparatusId))
    .where(and(gt(shifts.endsAt, now), lte(shifts.startsAt, until)))
    .orderBy(asc(shifts.startsAt), asc(apparatus.name));
  if (rows.length === 0) return [];

  const crewRows = await db
    .select({ signupId: signups.id, shiftId: signups.shiftId, memberId: members.id, name: members.name })
    .from(signups)
    .innerJoin(members, eq(members.id, signups.memberId))
    .where(and(inArray(signups.shiftId, rows.map((r) => r.shift.id)), isNull(signups.cancelledAt)))
    .orderBy(asc(signups.createdAt));

  return rows.map(({ shift, rig }) => ({
    id: shift.id,
    platoon: shift.platoon,
    startsAt: shift.startsAt,
    endsAt: shift.endsAt,
    apparatus: {
      id: rig.id,
      name: rig.name,
      kind: rig.kind,
      minStaffing: rig.minStaffing,
      maxStaffing: rig.maxStaffing,
    },
    crew: crewRows
      .filter((c) => c.shiftId === shift.id)
      .map(({ signupId, memberId, name }) => ({ signupId, memberId, name })),
  }));
}

async function activeCount(tx: Pick<DB, "select">, shiftId: number): Promise<number> {
  const [{ n }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), isNull(signups.cancelledAt)));
  return n;
}

/** Signs a member up for a seat. Locks the shift row so two people can't take the last seat. */
export async function signUp(
  db: DB,
  input: { shiftId: number; memberId: number },
  now = new Date(),
): Promise<{ signupId: number }> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ shift: shifts, rig: apparatus })
      .from(shifts)
      .innerJoin(apparatus, eq(apparatus.id, shifts.apparatusId))
      .where(eq(shifts.id, input.shiftId))
      .for("update", { of: shifts });
    if (!row) throw new SchedulingError("That shift no longer exists.");
    if (row.shift.endsAt <= now) throw new SchedulingError("That shift has already ended.");

    const [member] = await tx.select().from(members).where(eq(members.id, input.memberId));
    if (!member || !member.active) throw new SchedulingError("Member not found.");

    const [existing] = await tx
      .select({ id: signups.id })
      .from(signups)
      .where(
        and(eq(signups.shiftId, input.shiftId), eq(signups.memberId, input.memberId), isNull(signups.cancelledAt)),
      );
    if (existing) throw new SchedulingError("You're already signed up for this shift.");

    if ((await activeCount(tx, input.shiftId)) >= row.rig.maxStaffing) {
      throw new SchedulingError(`${row.rig.name} is full for this shift.`);
    }

    const [created] = await tx
      .insert(signups)
      .values({ shiftId: input.shiftId, memberId: input.memberId })
      .returning({ id: signups.id });
    return { signupId: created.id };
  });
}

export interface CancelResult {
  signupId: number;
  shiftId: number;
  memberId: number;
  staffedAfter: number;
  minStaffing: number;
  /** True when this cancellation took the apparatus below minimum staffing. */
  droppedBelowMinimum: boolean;
}

/** Cancels a member's own signup. */
export async function cancelSignup(
  db: DB,
  input: { signupId: number; memberId: number },
  now = new Date(),
): Promise<CancelResult> {
  return db.transaction(async (tx) => {
    const [su] = await tx.select().from(signups).where(eq(signups.id, input.signupId));
    if (!su || su.memberId !== input.memberId || su.cancelledAt) {
      throw new SchedulingError("Signup not found.");
    }
    const [row] = await tx
      .select({ shift: shifts, rig: apparatus })
      .from(shifts)
      .innerJoin(apparatus, eq(apparatus.id, shifts.apparatusId))
      .where(eq(shifts.id, su.shiftId))
      .for("update", { of: shifts });
    if (row.shift.endsAt <= now) throw new SchedulingError("That shift has already ended.");

    const before = await activeCount(tx, su.shiftId);
    await tx.update(signups).set({ cancelledAt: now }).where(eq(signups.id, su.id));
    const after = before - 1;
    return {
      signupId: su.id,
      shiftId: su.shiftId,
      memberId: su.memberId,
      staffedAfter: after,
      minStaffing: row.rig.minStaffing,
      droppedBelowMinimum: before >= row.rig.minStaffing && after < row.rig.minStaffing,
    };
  });
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

function toRecipient(m: typeof members.$inferSelect): Recipient {
  return {
    id: m.id,
    name: m.name,
    email: m.email,
    phone: m.phone,
    emailOptIn: m.emailOptIn,
    smsOptIn: m.smsOptIn,
  };
}

async function shiftContext(db: DB, shiftId: number, appUrl?: string): Promise<ShiftContext> {
  const dept = await getDepartment(db);
  const [row] = await db
    .select({ shift: shifts, rig: apparatus })
    .from(shifts)
    .innerJoin(apparatus, eq(apparatus.id, shifts.apparatusId))
    .where(eq(shifts.id, shiftId));
  if (!row) throw new SchedulingError(`Shift ${shiftId} not found`);
  return {
    shiftId,
    apparatusName: row.rig.name,
    platoon: row.shift.platoon,
    startsAt: row.shift.startsAt,
    endsAt: row.shift.endsAt,
    timeZone: dept.timeZone,
    departmentName: dept.name,
    url: appUrl || undefined,
  };
}

async function getMember(db: DB, id: number) {
  const [m] = await db.select().from(members).where(eq(members.id, id));
  if (!m) throw new SchedulingError(`Member ${id} not found`);
  return m;
}

export async function notifySignupConfirmed(db: DB, deps: DispatchDeps, signupId: number, appUrl?: string) {
  const [su] = await db.select().from(signups).where(eq(signups.id, signupId));
  if (!su) return [];
  const member = await getMember(db, su.memberId);
  const ctx = await shiftContext(db, su.shiftId, appUrl);
  return notify(deps, "signup_confirmed", toRecipient(member), ctx, `signup-${signupId}`);
}

/** Tells the member their signup is cancelled and, if staffing dropped below minimum, alerts officers. */
export async function notifyCancellation(db: DB, deps: DispatchDeps, result: CancelResult, appUrl?: string) {
  const member = await getMember(db, result.memberId);
  const ctx = await shiftContext(db, result.shiftId, appUrl);
  const outcomes = await notify(deps, "signup_cancelled", toRecipient(member), ctx, `signup-${result.signupId}`);

  if (result.droppedBelowMinimum) {
    const officers = await db
      .select()
      .from(members)
      .where(and(eq(members.active, true), inArray(members.role, ["officer", "admin"])));
    const alertCtx: ShiftContext = {
      ...ctx,
      staffed: result.staffedAfter,
      minStaffing: result.minStaffing,
      cancelledBy: member.name,
    };
    for (const officer of officers) {
      outcomes.push(
        ...(await notify(deps, "understaffed_alert", toRecipient(officer), alertCtx, `signup-${result.signupId}`)),
      );
    }
  }
  return outcomes;
}

/**
 * Sends reminders for shifts starting within the department's reminder window.
 * Each member gets one reminder per shift per channel, however often this runs.
 */
export async function sendDueReminders(db: DB, deps: DispatchDeps, now = new Date(), appUrl?: string) {
  const dept = await getDepartment(db);
  const windowEnd = new Date(now.getTime() + dept.reminderHoursBefore * 3_600_000);
  const due = await db
    .select({ shiftId: shifts.id, member: members })
    .from(signups)
    .innerJoin(shifts, eq(shifts.id, signups.shiftId))
    .innerJoin(members, eq(members.id, signups.memberId))
    .where(
      and(
        isNull(signups.cancelledAt),
        eq(members.active, true),
        gte(shifts.startsAt, now),
        lte(shifts.startsAt, windowEnd),
      ),
    );

  const contexts = new Map<number, ShiftContext>();
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const { shiftId, member } of due) {
    if (!contexts.has(shiftId)) contexts.set(shiftId, await shiftContext(db, shiftId, appUrl));
    const outcomes = await notify(deps, "shift_reminder", toRecipient(member), contexts.get(shiftId)!, `shift-${shiftId}`);
    for (const o of outcomes) {
      if (o.status === "sent") sent++;
      else if (o.status === "failed") failed++;
      else if (o.status === "skipped") skipped++;
    }
  }
  return { candidates: due.length, sent, failed, skipped };
}
