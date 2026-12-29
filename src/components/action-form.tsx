"use client";

import { useActionState } from "react";
import type { ActionState } from "@/app/actions";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/** A form bound to a server action that shows the action's result message. */
export function ActionForm({
  action,
  children,
  submitLabel,
  pendingLabel = "Saving…",
  className = "",
  buttonClassName = "btn-primary",
  showSuccess = true,
  after,
}: {
  action: Action;
  children?: React.ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  buttonClassName?: string;
  showSuccess?: boolean;
  /** Shown next to the submit button, such as a Cancel link. */
  after?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className={className}>
      {children}
      {after ? (
        <div className="flex flex-wrap items-center">
          <button type="submit" disabled={pending} className={buttonClassName}>
            {pending ? pendingLabel : submitLabel}
          </button>
          {after}
        </div>
      ) : (
        <button type="submit" disabled={pending} className={buttonClassName}>
          {pending ? pendingLabel : submitLabel}
        </button>
      )}
      {state && (!state.ok || showSuccess) && (
        <p role="status" className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
