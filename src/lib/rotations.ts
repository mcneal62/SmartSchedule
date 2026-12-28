import { addDays, daysBetween, zonedToUtc } from "./time";

/**
 * Common fire department platoon rotations. Each entry lists which platoon
 * works on each day of the cycle; every working day is one 24-hour shift.
 */
export const ROTATIONS = {
  "24-48": {
    label: "24 on / 48 off (3 platoons)",
    cycle: ["A", "B", "C"],
  },
  "48-96": {
    label: "48 on / 96 off (3 platoons)",
    cycle: ["A", "A", "B", "B", "C", "C"],
  },
  kelly: {
    label: "Kelly schedule (9-day, 3 platoons)",
    cycle: ["A", "B", "A", "B", "C", "B", "C", "A", "C"],
  },
  "24-72": {
    label: "24 on / 72 off (4 platoons)",
    cycle: ["A", "B", "C", "D"],
  },
} as const satisfies Record<string, { label: string; cycle: readonly string[] }>;

export type RotationKey = keyof typeof ROTATIONS;

export function isRotationKey(value: string): value is RotationKey {
  return Object.prototype.hasOwnProperty.call(ROTATIONS, value);
}

export function platoonsFor(rotation: RotationKey): string[] {
  return [...new Set(ROTATIONS[rotation].cycle)];
}

/**
 * Which platoon is on duty for the shift that starts on `date`.
 * `anchorDate` is any date on which day 1 of the cycle falls.
 */
export function platoonOnDuty(rotation: RotationKey, anchorDate: string, date: string): string {
  const cycle = ROTATIONS[rotation].cycle;
  const n = cycle.length;
  const offset = ((daysBetween(anchorDate, date) % n) + n) % n;
  return cycle[offset];
}

export interface PlannedShift {
  date: string;
  platoon: string;
  startsAt: Date;
  endsAt: Date;
}

/** Plans one 24-hour shift per day for `days` days starting at `fromDate`. */
export function planShifts(opts: {
  rotation: RotationKey;
  anchorDate: string;
  fromDate: string;
  days: number;
  shiftStartTime: string; // "HH:MM" local
  timeZone: string;
}): PlannedShift[] {
  const out: PlannedShift[] = [];
  for (let i = 0; i < opts.days; i++) {
    const date = addDays(opts.fromDate, i);
    out.push({
      date,
      platoon: platoonOnDuty(opts.rotation, opts.anchorDate, date),
      startsAt: zonedToUtc(date, opts.shiftStartTime, opts.timeZone),
      endsAt: zonedToUtc(addDays(date, 1), opts.shiftStartTime, opts.timeZone),
    });
  }
  return out;
}
