"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, gt, isNull } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { apparatus, department, memberApparatus, members, shifts, signups, type SchedulingAccess } from "@/db/schema";
import { assignableRoles, canAssignRole, canSetSchedulingAccess, type Actor } from "@/lib/auth/permissions";
import { AuthError, memberManagerOrThrow, memberOrThrow, scheduleManagerOrThrow } from "@/lib/auth/session";
import { normalizeEmail } from "@/lib/auth/tokens";
import { isRotationKey } from "@/lib/rotations";
import { appUrl, defaultDispatchDeps } from "@/lib/notifications";
import {
  cancelSignup,
  generateShifts,
  getDepartment,
  notifyCancellation,
  notifySignupConfirmed,
  saveSeats,
  SchedulingError,
  signUp,
} from "@/lib/scheduling";
import { isQualificationKey, isValidMemberNumber, planAmbulanceSeats, planFireSeats } from "@/lib/positions";

export type ActionState = { ok: boolean; message: string } | null;

function fail(err: unknown): ActionState {
  if (err instanceof SchedulingError || err instanceof AuthError) return { ok: false, message: err.message };
  if (err instanceof z.ZodError) return { ok: false, message: err.issues.map((i) => i.message).join(", ") };
  console.error(err);
  return { ok: false, message: "Something went wrong. Please try again." };
}

/** Postgres unique violation (for example, a duplicate member email). */
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

const optionalTime = z
  .string()
  .optional()
  .transform((v) => (v ? new Date(v) : null))
  .refine((d) => d === null || !Number.isNaN(d.getTime()), "Pick a valid time");

const signUpInput = z.object({
  shiftId: z.coerce.number().int().positive(),
  seatId: z.coerce.number({ message: "Choose a position" }).int().positive("Choose a position"),
  startsAt: optionalTime,
  endsAt: optionalTime,
});

export async function signUpForShift(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const me = await memberOrThrow();
    const input = signUpInput.parse({
      shiftId: formData.get("shiftId"),
      seatId: formData.get("seatId"),
      startsAt: formData.get("startsAt") || undefined,
      endsAt: formData.get("endsAt") || undefined,
    });
    const db = getDb();
    const { signupId } = await signUp(db, { ...input, memberId: me.id });
    after(() => notifySignupConfirmed(db, defaultDispatchDeps(), signupId, appUrl()));
    revalidatePath("/schedule");
    return { ok: true, message: "You're signed up." };
  } catch (err) {
    return fail(err);
  }
}

export async function cancelShiftSignup(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const me = await memberOrThrow();
    const signupId = z.coerce.number().int().positive().parse(formData.get("signupId"));
    const db = getDb();
    const result = await cancelSignup(db, { signupId, memberId: me.id });
    after(() => notifyCancellation(db, defaultDispatchDeps(), result, appUrl()));
    revalidatePath("/schedule");
    return { ok: true, message: "Signup cancelled." };
  } catch (err) {
    return fail(err);
  }
}

const memberInput = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z
    .string()
    .transform(normalizeEmail)
    .pipe(z.union([z.literal(""), z.email("Email looks invalid")]))
    .transform((v) => v || null),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s().-]/g, ""))
    .transform((v) => (v && /^\d{10}$/.test(v) ? `+1${v}` : v))
    .refine((v) => v === "" || /^\+[1-9]\d{7,14}$/.test(v), "Phone must look like +15551234567")
    .transform((v) => v || null),
  platoon: z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => v || null),
  memberNumber: z
    .string()
    .trim()
    .refine((v) => v === "" || isValidMemberNumber(v), "ID number must be up to 8 digits")
    .transform((v) => v || null),
  rank: z
    .string()
    .trim()
    .max(16, "Keep the rank short, like Lt or FF/EMT")
    .transform((v) => v || null),
  role: z.enum(["member", "officer", "admin"]),
  schedulingAccess: z.enum(["disabled", "enabled", "admin"]),
  positions: z.array(z.string()).transform((v) => [...new Set(v.filter(isQualificationKey))]),
  apparatusIds: z.array(z.coerce.number().int().positive()),
  emailOptIn: z.boolean(),
  smsOptIn: z.boolean(),
});

function readMember(formData: FormData) {
  return memberInput.parse({
    name: formData.get("name") ?? "",
    email: formData.get("email") ?? "",
    phone: formData.get("phone") ?? "",
    platoon: formData.get("platoon") ?? "",
    memberNumber: formData.get("memberNumber") ?? "",
    rank: formData.get("rank") ?? "",
    role: formData.get("role") ?? "member",
    schedulingAccess: formData.get("schedulingAccess") ?? "enabled",
    positions: formData.getAll("positions").map(String),
    apparatusIds: formData.getAll("apparatusIds").map(String),
    emailOptIn: formData.get("emailOptIn") === "on",
    smsOptIn: formData.get("smsOptIn") === "on",
  });
}

/** Postgres unique violation message for members: email or ID number. */
function memberConflict(err: unknown): ActionState | null {
  if (!isUniqueViolation(err)) return null;
  const e = err as { constraint_name?: string; cause?: { constraint_name?: string } };
  const name = e.constraint_name ?? e.cause?.constraint_name ?? "";
  return {
    ok: false,
    message: name.includes("number") ? "Another member already has that ID number." : "Another member already uses that email.",
  };
}

export async function addMember(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const me = await memberManagerOrThrow();
    const { apparatusIds, ...data } = readMember(formData);
    if (!canAssignRole(me.role, data.role)) {
      return {
        ok: false,
        message: `You can add members with these roles: ${assignableRoles(me.role).join(", ")}.`,
      };
    }
    if (!canSetSchedulingAccess(me, data.schedulingAccess)) {
      return { ok: false, message: "Only admins can give someone Scheduling Administration." };
    }
    const db = getDb();
    await db.transaction(async (tx) => {
      const [created] = await tx.insert(members).values(data).returning({ id: members.id });
      if (apparatusIds.length) {
        await tx.insert(memberApparatus).values(apparatusIds.map((apparatusId) => ({ memberId: created.id, apparatusId })));
      }
    });
  } catch (err) {
    return memberConflict(err) ?? fail(err);
  }
  revalidatePath("/", "layout");
  redirect("/members");
}

const memberIdInput = z.coerce.number().int().positive();

/** Officers can edit members; only admins can edit officers and admins (their email signs them in). */
async function editableMember(me: Actor & { id: number }, id: number) {
  const [existing] = await getDb().select().from(members).where(eq(members.id, id));
  if (!existing) throw new SchedulingError("Member not found.");
  if (!canAssignRole(me.role, existing.role)) throw new AuthError("Only admins can change officers and admins.");
  return existing;
}

function checkAccessChange(me: Actor, from: SchedulingAccess, to: SchedulingAccess) {
  if (from !== to && !(canSetSchedulingAccess(me, from) && canSetSchedulingAccess(me, to))) {
    throw new AuthError("Only admins can give or remove Scheduling Administration.");
  }
}

export async function updateMember(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const me = await memberManagerOrThrow();
    const existing = await editableMember(me, memberIdInput.parse(formData.get("memberId")));
    const { apparatusIds, ...data } = readMember(formData);
    if (!canAssignRole(me.role, data.role)) {
      return { ok: false, message: `You can give these roles: ${assignableRoles(me.role).join(", ")}.` };
    }
    if (existing.id === me.id && existing.role === "admin" && data.role !== "admin") {
      return { ok: false, message: "You can't remove your own admin role. Another admin can." };
    }
    checkAccessChange(me, existing.schedulingAccess, data.schedulingAccess);
    await getDb().transaction(async (tx) => {
      await tx.update(members).set(data).where(eq(members.id, existing.id));
      await tx.delete(memberApparatus).where(eq(memberApparatus.memberId, existing.id));
      if (apparatusIds.length) {
        await tx.insert(memberApparatus).values(apparatusIds.map((apparatusId) => ({ memberId: existing.id, apparatusId })));
      }
    });
  } catch (err) {
    return memberConflict(err) ?? fail(err);
  }
  revalidatePath("/", "layout");
  redirect("/members");
}

/** Members list Status column: Active / In-Active. In-active members can't sign in. */
export async function toggleMemberActive(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const me = await memberManagerOrThrow();
    const existing = await editableMember(me, memberIdInput.parse(formData.get("memberId")));
    if (existing.id === me.id) return { ok: false, message: "You can't turn yourself off." };
    await getDb().update(members).set({ active: !existing.active }).where(eq(members.id, existing.id));
    revalidatePath("/members");
    return { ok: true, message: existing.active ? `${existing.name} is in-active.` : `${existing.name} is active.` };
  } catch (err) {
    return fail(err);
  }
}

const ACCESS_ORDER: SchedulingAccess[] = ["disabled", "enabled", "admin"];

/** Members list Scheduling column: each click moves Disabled, Enabled, Admin, then back to Disabled. */
export async function cycleSchedulingAccess(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const me = await memberManagerOrThrow();
    const existing = await editableMember(me, memberIdInput.parse(formData.get("memberId")));
    const allowed = ACCESS_ORDER.filter((a) => canSetSchedulingAccess(me, a));
    if (!allowed.includes(existing.schedulingAccess)) {
      throw new AuthError("Only admins can give or remove Scheduling Administration.");
    }
    const next = allowed[(allowed.indexOf(existing.schedulingAccess) + 1) % allowed.length];
    await getDb().update(members).set({ schedulingAccess: next }).where(eq(members.id, existing.id));
    revalidatePath("/members");
    return { ok: true, message: `${existing.name}: scheduling ${next}.` };
  } catch (err) {
    return fail(err);
  }
}

const blankToNull = z
  .string()
  .trim()
  .transform((v) => v || null);
const seatChoice = z.enum(["required", "optional", "none"]);
const editApparatusInput = z.object({
  name: z.string().trim().min(1, "Vehicle name is required"),
  code: z.string().trim().min(1, "Vehicle code is required").max(16),
  kind: z.string().trim().min(1),
  description: blankToNull,
  oosNotes: blankToNull,
  inService: z.enum(["yes", "no"]).transform((v) => v === "yes"),
  scheduled: z.boolean(),
  category: z.enum(["fire", "ambulance"]),
  ridingPositions: z.coerce.number().int(),
  driverRequired: z.boolean(),
  officerRequired: z.boolean(),
  requiredRear: z.coerce.number().int(),
  ambulanceDriver: seatChoice,
  ambulanceAide: seatChoice,
  ambulanceThird: seatChoice,
});

/** Edit apparatus (and Add New Apparatus): SmartHub's fields plus SmartSchedule riding positions. */
export async function saveApparatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await scheduleManagerOrThrow();
    const idRaw = formData.get("apparatusId");
    const input = editApparatusInput.parse({
      name: formData.get("name") ?? "",
      code: formData.get("code") ?? "",
      kind: formData.get("kind") ?? "engine",
      description: formData.get("description") ?? "",
      oosNotes: formData.get("oosNotes") ?? "",
      inService: formData.get("inService") ?? "yes",
      scheduled: formData.get("scheduled") === "on",
      category: formData.get("category") ?? "fire",
      ridingPositions: formData.get("ridingPositions") ?? 4,
      driverRequired: formData.get("driverRequired") === "on",
      officerRequired: formData.get("officerRequired") === "on",
      requiredRear: formData.get("requiredRear") ?? 0,
      ambulanceDriver: formData.get("ambulanceDriver") ?? "required",
      ambulanceAide: formData.get("ambulanceAide") ?? "required",
      ambulanceThird: formData.get("ambulanceThird") ?? "none",
    });
    const plan =
      input.category === "ambulance"
        ? planAmbulanceSeats({ driver: input.ambulanceDriver, aide: input.ambulanceAide, third: input.ambulanceThird })
        : planFireSeats(input);
    if (plan.length === 0) return { ok: false, message: "Choose at least one riding position." };
    const values = {
      name: input.name,
      code: input.code,
      kind: input.kind,
      description: input.description,
      oosNotes: input.oosNotes,
      inService: input.inService,
      scheduled: input.scheduled,
      category: input.category,
    };
    const db = getDb();
    let id: number;
    if (idRaw) {
      id = z.coerce.number().int().positive().parse(idRaw);
      const [updated] = await db.update(apparatus).set(values).where(eq(apparatus.id, id)).returning({ id: apparatus.id });
      if (!updated) return { ok: false, message: "That apparatus no longer exists." };
    } else {
      [{ id }] = await db.insert(apparatus).values(values).returning({ id: apparatus.id });
    }
    await saveSeats(db, id, plan);
    await generateShifts(db);
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/", "layout");
  redirect("/apparatus");
}

async function toggleApparatus(formData: FormData, field: "inService" | "scheduled"): Promise<ActionState> {
  try {
    await scheduleManagerOrThrow();
    const id = z.coerce.number().int().positive().parse(formData.get("apparatusId"));
    const db = getDb();
    const [rig] = await db.select().from(apparatus).where(eq(apparatus.id, id));
    if (!rig) return { ok: false, message: "That apparatus no longer exists." };
    await db.update(apparatus).set({ [field]: !rig[field] }).where(eq(apparatus.id, id));
    if (!rig[field]) await generateShifts(db); // back in service or shown again: create its shifts
    revalidatePath("/", "layout");
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

/** Apparatus list Status column: In Service / Out of Service. */
export async function toggleApparatusService(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return toggleApparatus(formData, "inService");
}

/** Apparatus list SmartSchedule column: Show / Hide. */
export async function toggleApparatusScheduled(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return toggleApparatus(formData, "scheduled");
}

/** Deletes an apparatus and its shifts. Refused while anyone is signed up for a shift that hasn't ended. */
export async function deleteApparatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await scheduleManagerOrThrow();
    const id = z.coerce.number().int().positive().parse(formData.get("apparatusId"));
    const db = getDb();
    const busy = await db
      .select({ id: signups.id })
      .from(signups)
      .innerJoin(shifts, eq(shifts.id, signups.shiftId))
      .where(and(eq(shifts.apparatusId, id), isNull(signups.cancelledAt), gt(shifts.endsAt, new Date())))
      .limit(1);
    if (busy.length) {
      return { ok: false, message: "Members are signed up on this apparatus. Hide it from SmartSchedule instead, or cancel those signups first." };
    }
    await db.delete(apparatus).where(eq(apparatus.id, id));
    revalidatePath("/", "layout");
    return { ok: true, message: "Deleted." };
  } catch (err) {
    return fail(err);
  }
}

/** SmartSchedule Admin: display settings. */
export async function saveDisplaySettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await scheduleManagerOrThrow();
    const db = getDb();
    const dept = await getDepartment(db);
    await db.update(department).set({ showMemberIds: formData.get("showMemberIds") === "on" }).where(eq(department.id, dept.id));
    revalidatePath("/", "layout");
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

const shiftSetupInput = z.object({
  name: z.string().trim().min(1, "Department name is required"),
  timeZone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Pick a valid time zone"),
  rotation: z.string().refine(isRotationKey, "Pick a rotation"),
  anchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date day 1 of the rotation falls on"),
  shiftStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Shift start must look like 07:00"),
  reminderHoursBefore: z.coerce.number().int().min(1).max(168),
});

/**
 * Shift Setup: rotation, start time, time zone and reminders. When the
 * rotation or timing changes, future shifts nobody has signed up for are
 * rebuilt; shifts with signups are kept as they are.
 */
export async function saveShiftSetup(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await scheduleManagerOrThrow();
    const data = shiftSetupInput.parse(Object.fromEntries(formData));
    const db = getDb();
    const dept = await getDepartment(db);
    await db.update(department).set(data).where(eq(department.id, dept.id));
    const timingChanged =
      dept.rotation !== data.rotation ||
      dept.anchorDate !== data.anchorDate ||
      dept.shiftStartTime !== data.shiftStartTime ||
      dept.timeZone !== data.timeZone;
    let kept = 0;
    if (timingChanged) {
      const now = new Date();
      const future = await db.select({ id: shifts.id }).from(shifts).where(gt(shifts.startsAt, now));
      const taken = new Set(
        (
          await db
            .select({ shiftId: signups.shiftId })
            .from(signups)
            .innerJoin(shifts, eq(shifts.id, signups.shiftId))
            .where(and(gt(shifts.startsAt, now), isNull(signups.cancelledAt)))
        ).map((r) => r.shiftId),
      );
      kept = taken.size;
      for (const s of future) {
        if (!taken.has(s.id)) await db.delete(shifts).where(eq(shifts.id, s.id));
      }
      await generateShifts(db);
    }
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: timingChanged
        ? kept
          ? `Saved. Future shifts were rebuilt, except ${kept} that already have signups.`
          : "Saved. Future shifts were rebuilt."
        : "Saved.",
    };
  } catch (err) {
    return fail(err);
  }
}

