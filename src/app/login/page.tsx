import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { OutlinedField } from "@/components/outlined-field";
import { currentMember } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/tokens";
import { requestSignIn } from "./actions";

export const metadata: Metadata = { title: "Sign in · SmartSchedule" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="space-y-3">
      <h1 className="text-sm text-foreground">Login</h1>
      <Suspense fallback={null}>
        <LoginForm searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LoginForm({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const next = safeNextPath((await searchParams).next);
  if (await currentMember()) redirect(next);
  const check = next === "/" ? "/login/check" : `/login/check?next=${encodeURIComponent(next)}`;
  return (
    <>
      <ActionForm
        action={requestSignIn}
        submitLabel="Email me a code"
        pendingLabel="Sending…"
        buttonClassName="btn-primary mx-auto block px-6 py-2.5"
        className="space-y-3 text-center"
      >
        <input type="hidden" name="next" value={next} />
        <OutlinedField
          label="Email"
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
        <p className="text-xs text-muted">We&apos;ll email you a sign-in link and a 6-digit code.</p>
      </ActionForm>
      <p className="text-center text-xs">
        <Link href={check} className="text-brand hover:underline">
          Have a code? Enter it here
        </Link>
      </p>
    </>
  );
}
