"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import type { ActionState } from "@/app/actions";
import { sendSignInEmail } from "@/lib/auth/email";
import { createSignInRequest, LOGIN_TTL_MS, redeemCode, redeemLinkToken } from "@/lib/auth/login";
import { endCurrentSession, LOGIN_EMAIL_COOKIE, startSession } from "@/lib/auth/session";
import { normalizeEmail, safeNextPath } from "@/lib/auth/tokens";

function checkPage(next: string): string {
  return next === "/" ? "/login/check" : `/login/check?next=${encodeURIComponent(next)}`;
}

/** Step 1: email a sign-in link and code. Shows the same result whether or not the email is a member's. */
export async function requestSignIn(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z.email().safeParse(normalizeEmail(String(formData.get("email") ?? "")));
  if (!parsed.success) return { ok: false, message: "Enter a valid email address." };
  const email = parsed.data;
  const next = safeNextPath(formData.get("next"));

  try {
    const result = await createSignInRequest(getDb(), email);
    if (result.status === "created" && result.member.email) {
      await sendSignInEmail({
        to: result.member.email,
        name: result.member.name,
        token: result.token,
        code: result.code,
        next,
        minutes: LOGIN_TTL_MS / 60_000,
      });
    }
  } catch (err) {
    console.error("Sign-in email failed", err);
    return { ok: false, message: "We couldn't send the sign-in email. Try again in a few minutes, or ask an admin." };
  }

  (await cookies()).set(LOGIN_EMAIL_COOKIE, email, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/login",
    maxAge: LOGIN_TTL_MS / 1000,
  });
  redirect(checkPage(next));
}

/** Step 2a: sign in with the 6-digit code from the email. */
export async function signInWithCode(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const code = String(formData.get("code") ?? "");
  const next = safeNextPath(formData.get("next"));

  const result = await redeemCode(getDb(), email, code);
  if (!result.ok) {
    return {
      ok: false,
      message:
        result.reason === "locked"
          ? "Too many wrong codes. Use the link in the email, or wait an hour and request a new code."
          : "That code isn't right or has expired. Check the newest email, or request a new code.",
    };
  }
  await startSession(result.memberId);
  redirect(next);
}

/**
 * Step 2b: finish signing in from the emailed link. The link opens a page
 * with a button that posts here, so email security scanners that open links
 * automatically can't use up the link.
 */
export async function signInWithLink(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  const next = safeNextPath(formData.get("next"));
  const memberId = await redeemLinkToken(getDb(), token);
  if (!memberId) {
    return { ok: false, message: "This sign-in link has expired or was already used. Request a new one." };
  }
  await startSession(memberId);
  redirect(next);
}

export async function signOut(): Promise<void> {
  await endCurrentSession();
  redirect("/login");
}
