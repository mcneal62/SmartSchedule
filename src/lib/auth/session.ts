import { io } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db";
import type { Member } from "@/db/schema";
import { createSession, endSession, memberForSession } from "./login";
import { canManageMembers, canManageSchedule } from "./permissions";

export const SESSION_COOKIE = "ss_session";
/** Remembers the email between "send me a code" and "enter the code" (no secret in it). */
export const LOGIN_EMAIL_COOKIE = "ss_login_email";

/**
 * The signed-in member, or null. Reads the session cookie on every request
 * (deduplicated within one render), so signing out or deactivating a member
 * takes effect immediately.
 */
export const currentMember = cache(async (): Promise<Member | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  await io(); // the session check depends on the current time, so never prerender it
  return memberForSession(getDb(), token, new Date());
});

/** For pages: the signed-in member, or a redirect to the sign-in page. */
export async function requireMember(returnTo = "/"): Promise<Member> {
  const me = await currentMember();
  if (!me) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  return me;
}

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

/** For server actions: the signed-in member, or an AuthError to show in the form. */
export async function memberOrThrow(): Promise<Member> {
  const me = await currentMember();
  if (!me) throw new AuthError("You've been signed out. Please sign in again.");
  return me;
}

export async function scheduleManagerOrThrow(): Promise<Member> {
  const me = await memberOrThrow();
  if (!canManageSchedule(me)) throw new AuthError("Only officers, admins and SmartSchedule admins can do that.");
  return me;
}

export async function memberManagerOrThrow(): Promise<Member> {
  const me = await memberOrThrow();
  if (!canManageMembers(me)) throw new AuthError("Only officers and admins can do that.");
  return me;
}

/** Signs this browser in as the member. Call only from a server action or route handler. */
export async function startSession(memberId: number): Promise<void> {
  const userAgent = (await headers()).get("user-agent");
  const { token, expiresAt } = await createSession(getDb(), memberId, new Date(), userAgent);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
  jar.delete(LOGIN_EMAIL_COOKIE);
}

/** Signs this browser out and deletes its session from the database. */
export async function endCurrentSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await endSession(getDb(), token);
  jar.delete(SESSION_COOKIE);
}
