"use client";

import { useActionState } from "react";
import type { ActionState } from "@/app/actions";

/** A status pill that changes the setting when clicked (SmartHub's "click to toggle" columns). */
export function TogglePill({
  action,
  name,
  value,
  label,
  className,
  title,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  name: string;
  value: number;
  label: string;
  className: string;
  title: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="inline-flex flex-col items-center">
      <input type="hidden" name={name} value={value} />
      <button type="submit" disabled={pending} title={title} className={`pill ${className} hover:opacity-80 disabled:opacity-60`}>
        {label}
      </button>
      {state && !state.ok && (
        <span role="status" className="mt-1 max-w-[12rem] text-center text-[11px] text-red-700">
          {state.message}
        </span>
      )}
    </form>
  );
}
