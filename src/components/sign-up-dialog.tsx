"use client";

import { useActionState, useRef, useState } from "react";
import type { ActionState } from "@/app/actions";
import { CloseIcon } from "./icons";

export interface PositionOption {
  seatId: number;
  label: string;
  required: boolean;
  /** available: can be picked; filled: someone holds it; unqualified: the member lacks a qualification. */
  state: "available" | "filled" | "unqualified";
  detail: string;
}

export interface TimeOption {
  value: string; // ISO time
  label: string;
}

/**
 * Sign up button and the pop-up (a bottom sheet on a phone) where the member
 * picks a position. Volunteers also pick a start and end time.
 */
export function SignUpDialog({
  action,
  shiftId,
  title,
  subtitle,
  options,
  volunteer,
  startOptions,
  endOptions,
  shiftNote,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  shiftId: number;
  title: string;
  subtitle: string;
  options: PositionOption[];
  volunteer: boolean;
  startOptions: TimeOption[];
  endOptions: TimeOption[];
  shiftNote: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const firstOpen = options.find((o) => o.state === "available")?.seatId ?? null;
  const [seatId, setSeatId] = useState<number | null>(firstOpen);
  const [start, setStart] = useState(startOptions[0]?.value ?? "");
  const [end, setEnd] = useState(endOptions[endOptions.length - 1]?.value ?? "");
  const [state, formAction, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await action(prev, formData);
    if (result?.ok) ref.current?.close();
    return result;
  }, null);

  const chosen = options.find((o) => o.seatId === seatId);
  const startLabel = startOptions.find((o) => o.value === start)?.label;
  const endLabel = endOptions.find((o) => o.value === end)?.label;
  const submitLabel = volunteer
    ? `Sign up ${startLabel ?? ""} to ${endLabel ?? ""}`
    : chosen
      ? `Sign up as ${chosen.label}`
      : "Sign up";

  return (
    <>
      <button type="button" className="btn-primary" onClick={() => ref.current?.showModal()}>
        Sign up
      </button>
      <dialog
        ref={ref}
        aria-labelledby={`signup-title-${shiftId}`}
        className="m-0 mt-auto w-full max-w-none rounded-t-xl bg-white p-0 text-foreground shadow-2xl backdrop:bg-black/40 sm:m-auto sm:max-w-[520px] sm:rounded-lg"
      >
        <form action={formAction} className="space-y-4 p-6">
          <input type="hidden" name="shiftId" value={shiftId} />
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id={`signup-title-${shiftId}`} className="font-heading text-xl">
                {title}
              </h2>
              <p className="text-xs text-muted">{subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              className="rounded p-1 text-muted hover:bg-line"
              aria-label="Close"
            >
              <CloseIcon size={20} />
            </button>
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-2 text-xs text-subtle">Choose a position</legend>
            {options.map((o) => {
              const selectable = o.state === "available";
              const selected = selectable && o.seatId === seatId;
              return (
                <label
                  key={o.seatId}
                  className={`flex items-center gap-3 rounded border px-4 py-3 ${
                    selected
                      ? "border-brand bg-brand-tint"
                      : selectable
                        ? "cursor-pointer border-line-strong hover:border-brand"
                        : "border-transparent bg-line text-muted"
                  }`}
                >
                  {selectable && (
                    <input
                      type="radio"
                      name="seatId"
                      value={o.seatId}
                      checked={selected}
                      onChange={() => setSeatId(o.seatId)}
                      className="size-5 accent-brand"
                    />
                  )}
                  <span className="flex flex-col">
                    <span className={`text-sm font-bold ${selectable ? "" : "text-muted"}`}>{o.label}</span>
                    <span className="text-xs text-muted">{o.detail}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          {volunteer && (
            <div className="space-y-2">
              <p className="text-xs text-subtle">Your time on this shift</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor={`start-${shiftId}`}>
                    Start
                  </label>
                  <select
                    id={`start-${shiftId}`}
                    name="startsAt"
                    className="input"
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                  >
                    {startOptions.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor={`end-${shiftId}`}>
                    End
                  </label>
                  <select
                    id={`end-${shiftId}`}
                    name="endsAt"
                    className="input"
                    value={end}
                    onChange={(e) => setEnd(e.target.value)}
                  >
                    {endOptions.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="text-xs text-muted">{shiftNote}</p>
            </div>
          )}

          <p className="text-xs text-muted">
            You can pick only the positions you&apos;re qualified for. Qualifications are set on Edit member.
          </p>

          {state && !state.ok && (
            <p role="status" className="text-sm text-red-700">
              {state.message}
            </p>
          )}

          <div className="flex justify-end gap-3 border-t border-line pt-4">
            <button type="button" className="btn-outline" onClick={() => ref.current?.close()}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={pending || seatId === null}>
              {pending ? "Signing up…" : submitLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
