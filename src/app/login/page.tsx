import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { currentMember } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/tokens";
import { requestSignIn } from "./actions";

export const metadata: Metadata = { title: "Sign in · SmartSchedule" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-4">
      <h1 className="text-2xl font-bold">Sign in</h1>
      <p className="text-sm text-stone-600">
        Enter the email address your department has on file. We&apos;ll email you a sign-in link and a 6-digit code.
      </p>
      <Suspense fallback={null}>
        <LoginForm searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LoginForm({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const next = safeNextPath((await searchParams).next);
  if (await currentMember()) redirect(next);
  return (
    <ActionForm
      action={requestSignIn}
      submitLabel="Email me a sign-in link"
      pendingLabel="Sending…"
      buttonClassName="btn-primary w-full py-3"
      className="card space-y-3"
    >
      <input type="hidden" name="next" value={next} />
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
          spellCheck={false}
          required
          autoFocus
        />
      </div>
    </ActionForm>
  );
}
