"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { apparatus, memberApparatus, members } from "@/db/schema";
import { assignableRoles, canAssignRole, canSetSchedulingAccess } from "@/lib/auth/permissions";
import { AuthError, memberManagerOrThrow, memberOrThrow, scheduleManagerOrThrow } from "@/lib/auth/session";
import { normalizeEmail } from "@/lib/auth/tokens";
import { appUrl, defaultDispatchDeps } from "@/lib/notifications";
import {
  cancelSignup,
  generateShifts,
  notifyCancellation,
  notifySignupConfirmed,
  saveSeats,
  SchedulingError,
  signUp,
} from "@/lib/scheduling";
import {
  isQualificationKey,
  isValidMemberNumber,
  MAX_RIDING_POSITIONS,
  planAmbulanceSeats,
  planFireSeats,
  type AmbulanceSeatChoice,
} from "@/lib/positions";

const AMBULANCE_KINDS = ["medic", "ambulance"];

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
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: data.email ? `Added ${data.name}. They can sign in with ${data.email}.` : `Added ${data.name}. Add an email so they can sign in.`,
    };
  } catch (err) {
    return memberConflict(err) ?? fail(err);
  }
}

const apparatusInput = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    kind: z.string().trim().min(1),
    minStaffing: z.coerce.number().int().min(1).max(MAX_RIDING_POSITIONS),
    maxStaffing: z.coerce.number().int().min(1).max(MAX_RIDING_POSITIONS),
  })
  .refine((v) => v.maxStaffing >= v.minStaffing, "Seats must be at least the minimum");

/** Starting riding positions for a new apparatus; Edit apparatus changes them. */
function defaultSeats(kind: string, min: number, max: number) {
  if (AMBULANCE_KINDS.includes(kind)) {
    const choice = (n: number): AmbulanceSeatChoice => (min >= n ? "required" : max >= n ? "optional" : "none");
    return { category: "ambulance" as const, plan: planAmbulanceSeats({ driver: choice(1), aide: choice(2), third: choice(3) }) };
  }
  return {
    category: "fire" as const,
    plan: planFireSeats({
      ridingPositions: Math.max(max, 2),
      officerRequired: min >= 1,
      driverRequired: min >= 2,
      requiredRear: Math.max(0, min - 2),
    }),
  };
}

export async function addApparatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await scheduleManagerOrThrow();
    const data = apparatusInput.parse(Object.fromEntries(formData));
    const { category, plan } = defaultSeats(data.kind, data.minStaffing, data.maxStaffing);
    const db = getDb();
    const [rig] = await db.insert(apparatus).values({ ...data, category }).returning({ id: apparatus.id });
    await saveSeats(db, rig.id, plan);
    const created = await generateShifts(getDb());
    revalidatePath("/", "layout");
    return { ok: true, message: `Added ${data.name} and created ${created} shifts.` };
  } catch (err) {
    return fail(err);
  }
}

export async function generateUpcomingShifts(): Promise<ActionState> {
  try {
    await scheduleManagerOrThrow();
    const created = await generateShifts(getDb());
    revalidatePath("/schedule");
    return { ok: true, message: created ? `Created ${created} new shifts.` : "Shifts are already up to date." };
  } catch (err) {
    return fail(err);
  }
}
