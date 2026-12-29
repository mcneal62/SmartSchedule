"use client";

import { useState } from "react";
import {
  MAX_RIDING_POSITIONS,
  planAmbulanceSeats,
  planFireSeats,
  seatLabel,
  type AmbulanceSeatChoice,
} from "@/lib/positions";

function Stepper({
  name,
  value,
  min,
  max,
  onChange,
  label,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
}) {
  return (
    <div className="flex items-stretch overflow-hidden rounded border border-line-strong">
      <button
        type="button"
        className="px-3 text-brand hover:bg-line disabled:opacity-40"
        onClick={() => onChange(value - 1)}
        disabled={value <= min}
        aria-label={`Fewer ${label}`}
      >
        −
      </button>
      <input
        name={name}
        value={value}
        readOnly
        aria-label={label}
        className="w-10 border-x border-line-strong text-center text-sm"
      />
      <button
        type="button"
        className="px-3 text-brand hover:bg-line disabled:opacity-40"
        onClick={() => onChange(value + 1)}
        disabled={value >= max}
        aria-label={`More ${label}`}
      >
        +
      </button>
    </div>
  );
}

const CHOICES: { value: AmbulanceSeatChoice; label: string }[] = [
  { value: "required", label: "Required" },
  { value: "optional", label: "Optional" },
  { value: "none", label: "Not used" },
];

/**
 * SmartSchedule riding positions on Edit apparatus. Sets the positions members
 * sign up for on the Schedule; required positions set minimum staffing.
 */
export function RidingPositions({
  initial,
}: {
  initial: {
    category: "fire" | "ambulance";
    kind: string;
    fire: { ridingPositions: number; driverRequired: boolean; officerRequired: boolean; requiredRear: number };
    ambulance: { driver: AmbulanceSeatChoice; aide: AmbulanceSeatChoice; third: AmbulanceSeatChoice };
  };
}) {
  const [category, setCategory] = useState(initial.category);
  const [riding, setRiding] = useState(initial.fire.ridingPositions);
  const [driverRequired, setDriverRequired] = useState(initial.fire.driverRequired);
  const [officerRequired, setOfficerRequired] = useState(initial.fire.officerRequired);
  const [requiredRear, setRequiredRear] = useState(Math.min(initial.fire.requiredRear, riding - 2));
  const [amb, setAmb] = useState(initial.ambulance);

  const rear = riding - 2;
  const setRear = (r: number) => {
    setRiding(r + 2);
    setRequiredRear((q) => Math.min(q, r));
  };
  const plan =
    category === "ambulance"
      ? planAmbulanceSeats(amb)
      : planFireSeats({ ridingPositions: riding, driverRequired, officerRequired, requiredRear });
  const kind = category === "ambulance" ? "medic" : initial.kind;

  return (
    <section className="space-y-4 border-t border-line pt-5">
      <div className="flex items-center gap-2">
        <h2 className="font-heading text-lg font-medium">SmartSchedule riding positions</h2>
        <span className="pill pill-dark">NEW</span>
      </div>
      <p className="text-xs text-muted">
        Sets the positions members sign up for on the Schedule. Required positions set the minimum staffing.
      </p>
      <div>
        <label className="label" htmlFor="category">
          Apparatus type
        </label>
        <select
          id="category"
          name="category"
          className="input"
          value={category}
          onChange={(e) => setCategory(e.target.value as "fire" | "ambulance")}
        >
          <option value="fire">Fire apparatus (engine, truck, rescue)</option>
          <option value="ambulance">Ambulance (driver, aide, third)</option>
        </select>
      </div>

      {category === "fire" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold">Riding positions</p>
              <p className="text-xs text-muted">Driver + officer + rear riding positions.</p>
            </div>
            <Stepper
              name="ridingPositions"
              value={riding}
              min={2}
              max={MAX_RIDING_POSITIONS}
              onChange={(v) => setRear(v - 2)}
              label="riding positions"
            />
          </div>
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="driverRequired"
                className="size-4 accent-brand"
                checked={driverRequired}
                onChange={(e) => setDriverRequired(e.target.checked)}
              />
              Driver required
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="officerRequired"
                className="size-4 accent-brand"
                checked={officerRequired}
                onChange={(e) => setOfficerRequired(e.target.checked)}
              />
              Officer required
            </label>
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold">Rear riding positions</p>
              <p className="text-xs text-muted">Shown on the Schedule as Firefighter.</p>
            </div>
            <Stepper name="rear" value={rear} min={0} max={MAX_RIDING_POSITIONS - 2} onChange={setRear} label="rear positions" />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold">Required rear positions</p>
              <p className="text-xs text-muted">The rest are optional seats.</p>
            </div>
            <Stepper
              name="requiredRear"
              value={requiredRear}
              min={0}
              max={rear}
              onChange={setRequiredRear}
              label="required rear positions"
            />
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          {(
            [
              ["ambulanceDriver", "driver", "Driver"],
              ["ambulanceAide", "aide", "Aide"],
              ["ambulanceThird", "third", "Third"],
            ] as const
          ).map(([name, key, label]) => (
            <div key={name}>
              <label className="label" htmlFor={name}>
                {label}
              </label>
              <select
                id={name}
                name={name}
                className="input"
                value={amb[key]}
                onChange={(e) => setAmb({ ...amb, [key]: e.target.value as AmbulanceSeatChoice })}
              >
                {CHOICES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}

      <div className="rounded bg-line p-4 text-sm">
        <p className="text-xs text-muted">Positions on the Schedule</p>
        <p className="mt-1">
          {plan.length
            ? plan.map((p) => `${seatLabel(p.position, kind)} (${p.required ? "required" : "optional"})`).join(" · ")
            : "No positions"}
        </p>
        <p className="mt-1 font-bold">Minimum staffing: {plan.filter((p) => p.required).length}</p>
      </div>
    </section>
  );
}
