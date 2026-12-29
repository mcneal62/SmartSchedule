import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { safeNextPath } from "@/lib/auth/tokens";
import { signInWithLink } from "../actions";

// The token is in this page's address, so never send it to other sites as a referrer.
export const metadata: Metadata = { title: "Finish signing in · SmartSchedule", referrer: "no-referrer" };

export default function VerifyPage({ searchParams }: PageProps<"/login/verify">) {
  return (
    <div className="space-y-3">
      <h1 className="text-sm text-foreground">Finish signing in</h1>
      <Suspense fallback={null}>
        <VerifyForm searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function VerifyForm({ searchParams }: { searchParams: PageProps<"/login/verify">["searchParams"] }) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const next = safeNextPath(params.next);

  if (!token) {
    return (
      <p className="text-xs leading-5 text-subtle">
        This link is incomplete.{" "}
        <Link href="/login" className="text-brand hover:underline">
          Request a new sign-in email
        </Link>
        .
      </p>
    );
  }

  return (
    <ActionForm
      action={signInWithLink}
      submitLabel="Sign in to SmartSchedule"
      pendingLabel="Signing in…"
      buttonClassName="btn-primary mx-auto block px-6 py-2.5"
      className="space-y-3 text-center"
    >
      <p className="text-xs text-subtle">Tap the button to finish signing in on this device.</p>
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="next" value={next} />
    </ActionForm>
  );
}
