"use client";

import { useActionState } from "react";
import type { ActionState } from "@/app/actions";

/** A red Delete link that asks before it deletes. */
export function DeleteButton({
  action,
  name,
  value,
  confirmText,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  name: string;
  value: number;
  confirmText: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm(confirmText)) e.preventDefault();
      }}
      className="inline-flex flex-col items-center"
    >
      <input type="hidden" name={name} value={value} />
      <button type="submit" disabled={pending} className="text-brand hover:underline disabled:opacity-60">
        Delete
      </button>
      {state && !state.ok && (
        <span role="status" className="mt-1 max-w-[14rem] text-center text-[11px] text-red-700">
          {state.message}
        </span>
      )}
    </form>
  );
}
