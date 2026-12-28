import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { LOGIN_EMAIL_COOKIE } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/tokens";
import { signInWithCode } from "../actions";

export const metadata: Metadata = { title: "Check your email · SmartSchedule" };

export default function CheckEmailPage({ searchParams }: PageProps<"/login/check">) {
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-4">
      <h1 className="text-2xl font-bold">Check your email</h1>
      <Suspense fallback={null}>
        <CodeForm searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CodeForm({ searchParams }: { searchParams: PageProps<"/login/check">["searchParams"] }) {
  const next = safeNextPath((await searchParams).next);
  const email = (await cookies()).get(LOGIN_EMAIL_COOKIE)?.value ?? "";
  const again = next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;

  return (
    <>
      <p className="text-sm text-stone-600">
        If {email ? <strong>{email}</strong> : "that address"} belongs to a member, we sent a sign-in link and a
        6-digit code. Tap the link, or enter the code here. Both work for 15 minutes.
      </p>
      <ActionForm
        action={signInWithCode}
        submitLabel="Sign in"
        pendingLabel="Signing in…"
        buttonClassName="btn-primary w-full py-3"
        className="card space-y-3"
      >
        <input type="hidden" name="next" value={next} />
        {email ? (
          <input type="hidden" name="email" value={email} />
        ) : (
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input
              className="input py-3 text-base"
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              required
            />
          </div>
        )}
        <div>
          <label className="label" htmlFor="code">6-digit code</label>
          <input
            className="input py-3 text-center font-mono text-2xl tracking-[0.4em]"
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            required
            autoFocus
          />
        </div>
      </ActionForm>
      <p className="text-sm text-stone-600">
        No email after a few minutes? Check your spam folder, or{" "}
        <Link href={again} className="font-semibold text-brand underline">
          try again
        </Link>
        .
      </p>
    </>
  );
}
