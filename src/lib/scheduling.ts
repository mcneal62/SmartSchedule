import { and, asc, eq, gt, gte, inArray, isNull, lte } from "drizzle-orm";
import type { DB } from "@/db";
import {
  apparatus,
  apparatusSeats,
  department,
  memberApparatus,
  members,
  shifts,
  signups,
  type ApparatusSeat,
  type Department,
} from "@/db/schema";
import { canSignUp } from "./auth/permissions";
import {
  checkQualified,
  coverage,
  isVolunteer,
  seatFreeFor,
  seatLabel,
  staffingFor,
  type QualifiedMember,
  type SeatPlan,
  type Staffing,
} from "./positions";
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

/** Creates shifts for every in-service apparatus shown in SmartSchedule for the next `days` days. Safe to re-run. */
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
  const rigs = await db
    .select()
    .from(apparatus)
    .where(and(eq(apparatus.inService, true), eq(apparatus.scheduled, true)));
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

export interface SeatView {
  id: number;
  position: string;
  label: string;
  required: boolean;
}

export interface CrewView {
  signupId: number;
  memberId: number;
  seatId: number | null;
  name: string;
  rank: string | null;
  memberNumber: string | null;
  /** Part of the shift (volunteers); null means the whole shift. */
  startsAt: Date | null;
  endsAt: Date | null;
}

export interface ShiftView {
  id: number;
  platoon: string;
  startsAt: Date;
  endsAt: Date;
  apparatus: { id: number; name: string; kind: string; category: "fire" | "ambulance"; inService: boolean };
  seats: SeatView[];
  crew: CrewView[];
  staffing: Staffing;
}

export async function seatsByApparatus(db: Pick<DB, "select">, apparatusIds: number[]) {
  const out = new Map<number, ApparatusSeat[]>();
  if (apparatusIds.length === 0) return out;
  const rows = await db
    .select()
    .from(apparatusSeats)
    .where(inArray(apparatusSeats.apparatusId, apparatusIds))
    .orderBy(asc(apparatusSeats.sort), asc(apparatusSeats.id));
  for (const r of rows) out.set(r.apparatusId, [...(out.get(r.apparatusId) ?? []), r]);
  return out;
}

/**
 * Shifts that have not ended yet, starting from today, with their seats and
 * active crew. Apparatus hidden from SmartSchedule are left out.
 */
export async function listUpcomingShifts(db: DB, days = 7, now = new Date()): Promise<ShiftView[]> {
  const until = new Date(now.getTime() + days * 86_400_000);
  const rows = await db
    .select({ shift: shifts, rig: apparatus })
    .from(shifts)
    .innerJoin(apparatus, eq(apparatus.id, shifts.apparatusId))
    .where(and(gt(shifts.endsAt, now), lte(shifts.startsAt, until), eq(apparatus.scheduled, true)))
    .orderBy(asc(shifts.startsAt), asc(apparatus.name));
  if (rows.length === 0) return [];

  const [crewRows, seats] = await Promise.all([
    db
      .select({
        signupId: signups.id,
        shiftId: signups.shiftId,
        seatId: signups.seatId,
        startsAt: signups.startsAt,
        endsAt: signups.endsAt,
        memberId: members.id,
        name: members.name,
        rank: members.rank,
        memberNumber: members.memberNumber,
      })
      .from(signups)
      .innerJoin(members, eq(members.id, signups.memberId))
      .where(and(inArray(signups.shiftId, rows.map((r) => r.shift.id)), isNull(signups.cancelledAt)))
      .orderBy(asc(signups.startsAt), asc(signups.createdAt)),
    seatsByApparatus(db, [...new Set(rows.map((r) => r.rig.id))]),
  ]);

  return rows.map(({ shift, rig }) => {
    const rigSeats = seats.get(rig.id) ?? [];
    const crew: CrewView[] = crewRows
      .filter((c) => c.shiftId === shift.id)
      .map((c) => ({
        signupId: c.signupId,
        memberId: c.memberId,
        seatId: c.seatId,
        name: c.name,
        rank: c.rank,
        memberNumber: c.memberNumber,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
      }));
    return {
      id: shift.id,
      platoon: shift.platoon,
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      apparatus: { id: rig.id, name: rig.name, kind: rig.kind, category: rig.category, inService: rig.inService },
      seats: rigSeats.map((seat) => ({
        id: seat.id,
        position: seat.position,
        label: seatLabel(seat.position, rig.kind),
        required: seat.required,
      })),
      crew,
      staffing: staffingFor(rigSeats, crew),
    };
  });
}

/** A member's Apparatus Qualifications and SmartSchedule Positions. */
export async function qualificationsOf(db: Pick<DB, "select">, memberId: number): Promise<QualifiedMember> {
  const [member] = await db.select({ positions: members.positions }).from(members).where(eq(members.id, memberId));
  const rigs = await db
    .select({ apparatusId: memberApparatus.apparatusId })
    .from(memberApparatus)
    .where(eq(memberApparatus.memberId, memberId));
  return { positions: member?.positions ?? [], apparatusIds: rigs.map((r) => r.apparatusId) };
}

export interface SignUpInput {
  shiftId: number;
  memberId: number;
  seatId: number;
  /** Volunteers only: part of the shift. Leave out for the whole shift. */
  startsAt?: Date | null;
  endsAt?: Date | null;
}

/**
 * Signs a member up for a seat. Locks the shift row so two people can't take
 * the same seat at once. Checks the member's scheduling access and
 * qualifications, and that the seat is free for the time asked.
 */
export async function signUp(db: DB, input: SignUpInput, now = new Date()): Promise<{ signupId: number }> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ shift: shifts, rig: apparatus })
      .from(shifts)
      .innerJoin(apparatus, eq(apparatus.id, shifts.apparatusId))
      .where(eq(shifts.id, input.shiftId))
      .for("update", { of: shifts });
    if (!row) throw new SchedulingError("That shift no longer exists.");
    if (row.shift.endsAt <= now) throw new SchedulingError("That shift has already ended.");
    if (!row.rig.scheduled) throw new SchedulingError(`${row.rig.name} isn't on the SmartSchedule list.`);
    if (!row.rig.inService) throw new SchedulingError(`${row.rig.name} is out of service.`);

    const [member] = await tx.select().from(members).where(eq(members.id, input.memberId));
    if (!member || !member.active) throw new SchedulingError("Member not found.");
    if (!canSignUp(member)) {
      throw new SchedulingError("Your scheduling access is off, so you can view the schedule but not sign up.");
    }

    const [seat] = await tx.select().from(apparatusSeats).where(eq(apparatusSeats.id, input.seatId));
    if (!seat || seat.apparatusId !== row.rig.id) throw new SchedulingError("That position isn't on this apparatus.");

    const quals = await qualificationsOf(tx, member.id);
    const check = checkQualified(quals, seat, row.rig);
    if (!check.ok) throw new SchedulingError(`${check.reason}.`);

    const part = input.startsAt != null || input.endsAt != null;
    let startsAt: Date | null = null;
    let endsAt: Date | null = null;
    if (part) {
      if (!isVolunteer(member.platoon)) {
        throw new SchedulingError("Only volunteers can sign up for part of a shift.");
      }
      startsAt = input.startsAt ?? row.shift.startsAt;
      endsAt = input.endsAt ?? row.shift.endsAt;
      if (startsAt < row.shift.startsAt || endsAt > row.shift.endsAt || startsAt >= endsAt) {
        throw new SchedulingError("Pick a start and end time inside the shift, with the end after the start.");
      }
      // Whole shift asked as a "part": store it as the whole shift.
      if (startsAt.getTime() === row.shift.startsAt.getTime() && endsAt.getTime() === row.shift.endsAt.getTime()) {
        startsAt = null;
        endsAt = null;
      }
    }

    const [existing] = await tx
      .select({ id: signups.id })
      .from(signups)
      .where(
        and(eq(signups.shiftId, input.shiftId), eq(signups.memberId, input.memberId), isNull(signups.cancelledAt)),
      );
    if (existing) throw new SchedulingError("You're already signed up for this shift.");

    const holders = await tx
      .select({ seatId: signups.seatId, startsAt: signups.startsAt, endsAt: signups.endsAt })
      .from(signups)
      .where(and(eq(signups.shiftId, input.shiftId), eq(signups.seatId, seat.id), isNull(signups.cancelledAt)));
    const want = coverage({ seatId: seat.id, startsAt, endsAt }, row.shift);
    if (!seatFreeFor(want, holders.map((h) => coverage(h, row.shift)))) {
      const label = seatLabel(seat.position, row.rig.kind);
      throw new SchedulingError(
        holders.length && startsAt === null
          ? `The ${label} seat on ${row.rig.name} is taken for this shift.`
          : `The ${label} seat on ${row.rig.name} is taken for part of that time.`,
      );
    }

    const [created] = await tx
      .insert(signups)
      .values({ shiftId: input.shiftId, memberId: input.memberId, seatId: seat.id, startsAt, endsAt })
      .returning({ id: signups.id });
    return { signupId: created.id };
  });
}

async function shiftStaffing(tx: Pick<DB, "select">, shiftId: number, apparatusId: number): Promise<Staffing> {
  const [seats, fills] = await Promise.all([
    tx.select().from(apparatusSeats).where(eq(apparatusSeats.apparatusId, apparatusId)),
    tx
      .select({ seatId: signups.seatId, startsAt: signups.startsAt, endsAt: signups.endsAt })
      .from(signups)
      .where(and(eq(signups.shiftId, shiftId), isNull(signups.cancelledAt))),
  ]);
  return staffingFor(seats, fills);
}

export interface CancelResult {
  signupId: number;
  shiftId: number;
  memberId: number;
  /** Required seats still filled after the cancellation. */
  staffedAfter: number;
  /** Required seats on the apparatus (minimum staffing). */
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

    const before = await shiftStaffing(tx, su.shiftId, row.rig.id);
    await tx.update(signups).set({ cancelledAt: now }).where(eq(signups.id, su.id));
    const after = await shiftStaffing(tx, su.shiftId, row.rig.id);
    return {
      signupId: su.id,
      shiftId: su.shiftId,
      memberId: su.memberId,
      staffedAfter: after.requiredFilled,
      minStaffing: after.requiredTotal,
      droppedBelowMinimum: !before.short && after.short,
    };
  });
}

// ---------------------------------------------------------------------------
// Riding positions
// ---------------------------------------------------------------------------

/**
 * Replaces an apparatus's seats with `plan`, keeping seat ids in order so
 * signups stay with their seat. Refuses to remove or change a seat that
 * someone is signed up for on a shift that hasn't ended.
 */
export async function saveSeats(db: DB, apparatusId: number, plan: SeatPlan[], now = new Date()): Promise<void> {
  if (plan.length === 0) throw new SchedulingError("An apparatus needs at least one riding position.");
  await db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(apparatusSeats)
      .where(eq(apparatusSeats.apparatusId, apparatusId))
      .orderBy(asc(apparatusSeats.sort), asc(apparatusSeats.id));

    const changed = existing.filter((seat, i) => i >= plan.length || plan[i].position !== seat.position);
    if (changed.length) {
      const busy = await tx
        .select({ seatId: signups.seatId, name: members.name })
        .from(signups)
        .innerJoin(shifts, eq(shifts.id, signups.shiftId))
        .innerJoin(members, eq(members.id, signups.memberId))
        .where(
          and(
            inArray(signups.seatId, changed.map((s) => s.id)),
            isNull(signups.cancelledAt),
            gt(shifts.endsAt, now),
          ),
        )
        .limit(1);
      if (busy.length) {
        throw new SchedulingError(
          `${busy[0].name} is signed up for a position you're removing or changing. Their signup needs to be cancelled first.`,
        );
      }
    }

    for (let i = 0; i < plan.length; i++) {
      const seat = existing[i];
      if (seat) {
        await tx
          .update(apparatusSeats)
          .set({ position: plan[i].position, required: plan[i].required, sort: i + 1 })
          .where(eq(apparatusSeats.id, seat.id));
      } else {
        await tx
          .insert(apparatusSeats)
          .values({ apparatusId, position: plan[i].position, required: plan[i].required, sort: i + 1 });
      }
    }
    if (existing.length > plan.length) {
      await tx.delete(apparatusSeats).where(inArray(apparatusSeats.id, existing.slice(plan.length).map((s) => s.id)));
    }
    await tx
      .update(apparatus)
      .set({ minStaffing: plan.filter((p) => p.required).length, maxStaffing: plan.length })
      .where(eq(apparatus.id, apparatusId));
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
