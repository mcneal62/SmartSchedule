"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { apparatus, members } from "@/db/schema";
import { currentMember, MEMBER_COOKIE } from "@/lib/current-member";
import { appUrl, defaultDispatchDeps } from "@/lib/notifications";
import {
  cancelSignup,
  generateShifts,
  notifyCancellation,
  notifySignupConfirmed,
  SchedulingError,
  signUp,
} from "@/lib/scheduling";

export type ActionState = { ok: boolean; message: string } | null;

function fail(err: unknown): ActionState {
  if (err instanceof SchedulingError) return { ok: false, message: err.message };
  if (err instanceof z.ZodError) return { ok: false, message: err.issues.map((i) => i.message).join(", ") };
  console.error(err);
  return { ok: false, message: "Something went wrong. Please try again." };
}

async function requireOfficer() {
  const me = await currentMember();
  if (!me || me.role === "member") {
    throw new SchedulingError("Only officers and admins can do that.");
  }
  return me;
}

export async function actAsMember(formData: FormData) {
  const id = Number(formData.get("memberId"));
  const jar = await cookies();
  if (Number.isInteger(id) && id > 0) {
    jar.set(MEMBER_COOKIE, String(id), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  } else {
    jar.delete(MEMBER_COOKIE);
  }
  revalidatePath("/", "layout");
}

export async function signUpForShift(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const me = await currentMember();
    if (!me) return { ok: false, message: "Pick who you are at the top of the page first." };
    const shiftId = z.coerce.number().int().positive().parse(formData.get("shiftId"));
    const db = getDb();
    const { signupId } = await signUp(db, { shiftId, memberId: me.id });
    after(() => notifySignupConfirmed(db, defaultDispatchDeps(), signupId, appUrl()));
    revalidatePath("/");
    return { ok: true, message: "You're signed up." };
  } catch (err) {
    return fail(err);
  }
}

export async function cancelShiftSignup(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const me = await currentMember();
    if (!me) return { ok: false, message: "Pick who you are at the top of the page first." };
    const signupId = z.coerce.number().int().positive().parse(formData.get("signupId"));
    const db = getDb();
    const result = await cancelSignup(db, { signupId, memberId: me.id });
    after(() => notifyCancellation(db, defaultDispatchDeps(), result, appUrl()));
    revalidatePath("/");
    return { ok: true, message: "Signup cancelled." };
  } catch (err) {
    return fail(err);
  }
}

const memberInput = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.union([z.literal(""), z.email("Email looks invalid")]).transform((v) => v || null),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s().-]/g, ""))
    .transform((v) => (v && /^\d{10}$/.test(v) ? `+1${v}` : v))
    .refine((v) => v === "" || /^\+[1-9]\d{7,14}$/.test(v), "Phone must look like +15551234567")
    .transform((v) => v || null),
  platoon: z.string().trim().transform((v) => v || null),
  role: z.enum(["member", "officer", "admin"]),
  emailOptIn: z.boolean(),
  smsOptIn: z.boolean(),
});

export async function addMember(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireOfficer();
    const data = memberInput.parse({
      name: formData.get("name") ?? "",
      email: formData.get("email") ?? "",
      phone: formData.get("phone") ?? "",
      platoon: formData.get("platoon") ?? "",
      role: formData.get("role") ?? "member",
      emailOptIn: formData.get("emailOptIn") === "on",
      smsOptIn: formData.get("smsOptIn") === "on",
    });
    await getDb().insert(members).values(data);
    revalidatePath("/", "layout");
    return { ok: true, message: `Added ${data.name}.` };
  } catch (err) {
    return fail(err);
  }
}

const apparatusInput = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    kind: z.string().trim().min(1),
    minStaffing: z.coerce.number().int().min(1).max(12),
    maxStaffing: z.coerce.number().int().min(1).max(12),
  })
  .refine((v) => v.maxStaffing >= v.minStaffing, "Max seats must be at least the minimum");

export async function addApparatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireOfficer();
    const data = apparatusInput.parse(Object.fromEntries(formData));
    await getDb().insert(apparatus).values(data);
    const created = await generateShifts(getDb());
    revalidatePath("/", "layout");
    return { ok: true, message: `Added ${data.name} and created ${created} shifts.` };
  } catch (err) {
    return fail(err);
  }
}

export async function generateUpcomingShifts(): Promise<ActionState> {
  try {
    await requireOfficer();
    const created = await generateShifts(getDb());
    revalidatePath("/");
    return { ok: true, message: created ? `Created ${created} new shifts.` : "Shifts are already up to date." };
  } catch (err) {
    return fail(err);
  }
}
