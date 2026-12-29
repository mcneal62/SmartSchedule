/**
 * Riding positions and qualifications.
 *
 * Each apparatus has seats. A fire apparatus has an officer, a driver and rear
 * (firefighter) seats; an ambulance has a driver, an aide and a third. Each
 * seat is required or optional: required seats set minimum staffing.
 *
 * A member can sign up for a seat only if the apparatus is checked under their
 * Apparatus Qualifications AND the seat's position is checked under their
 * SmartSchedule Positions.
 */

export const SEAT_POSITIONS = ["officer", "driver", "firefighter", "ems_driver", "aide", "third"] as const;
export type SeatPosition = (typeof SEAT_POSITIONS)[number];

export const QUALIFICATIONS = [
  { key: "officer", label: "Officer" },
  { key: "driver_pump", label: "Driver / Pump Operator" },
  { key: "driver_aerial", label: "Driver / Aerial Operator" },
  { key: "firefighter", label: "Firefighter" },
  { key: "ems_driver", label: "Ambulance Driver" },
  { key: "aide", label: "Aide" },
  { key: "third", label: "Third" },
] as const;
export type QualificationKey = (typeof QUALIFICATIONS)[number]["key"];
export const QUALIFICATION_KEYS = QUALIFICATIONS.map((q) => q.key) as QualificationKey[];

export function isQualificationKey(value: string): value is QualificationKey {
  return (QUALIFICATION_KEYS as string[]).includes(value);
}

export function qualificationLabel(key: string): string {
  return QUALIFICATIONS.find((q) => q.key === key)?.label ?? key;
}

/** Aerial apparatus need an aerial operator to drive; other fire apparatus need a pump operator. */
export function isAerial(kind: string): boolean {
  return ["ladder", "truck", "aerial", "tower", "quint"].includes(kind.trim().toLowerCase());
}

/** The qualification a seat needs. */
export function qualificationFor(position: string, kind: string): QualificationKey | null {
  switch (position) {
    case "driver":
      return isAerial(kind) ? "driver_aerial" : "driver_pump";
    case "officer":
    case "firefighter":
    case "ems_driver":
    case "aide":
    case "third":
      return position;
    default:
      return null;
  }
}

/** What a seat is called on the Schedule and in the sign-up pop-up. */
export function seatLabel(position: string, kind: string): string {
  if (position === "ems_driver") return "Driver";
  const q = qualificationFor(position, kind);
  return q ? qualificationLabel(q) : position;
}

export interface QualifiedMember {
  positions: string[];
  apparatusIds: number[];
}

export type QualificationCheck = { ok: true } | { ok: false; reason: string };

export function checkQualified(
  member: QualifiedMember,
  seat: { position: string },
  rig: { id: number; name: string; kind: string },
): QualificationCheck {
  if (!member.apparatusIds.includes(rig.id)) {
    return { ok: false, reason: `Needs the ${rig.name} apparatus qualification` };
  }
  const need = qualificationFor(seat.position, rig.kind);
  if (!need || !member.positions.includes(need)) {
    return { ok: false, reason: `Needs the ${need ? qualificationLabel(need) : seat.position} qualification` };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Setting up seats (Edit apparatus)
// ---------------------------------------------------------------------------

export interface SeatPlan {
  position: SeatPosition;
  required: boolean;
}

export interface FireSeatInput {
  /** Driver + officer + rear riding positions. */
  ridingPositions: number;
  driverRequired: boolean;
  officerRequired: boolean;
  /** How many of the rear seats are required; the rest are optional. */
  requiredRear: number;
}

export const MAX_RIDING_POSITIONS = 10;

/** Fire apparatus: officer, driver, then rear seats shown as Firefighter. */
export function planFireSeats(input: FireSeatInput): SeatPlan[] {
  const riding = Math.min(Math.max(Math.trunc(input.ridingPositions), 2), MAX_RIDING_POSITIONS);
  const rear = riding - 2;
  const requiredRear = Math.min(Math.max(Math.trunc(input.requiredRear), 0), rear);
  return [
    { position: "officer", required: input.officerRequired },
    { position: "driver", required: input.driverRequired },
    ...Array.from({ length: rear }, (_, i) => ({ position: "firefighter" as const, required: i < requiredRear })),
  ];
}

export type AmbulanceSeatChoice = "required" | "optional" | "none";

/** Ambulance: Driver, Aide and Third, each required, optional or not used. */
export function planAmbulanceSeats(input: {
  driver: AmbulanceSeatChoice;
  aide: AmbulanceSeatChoice;
  third: AmbulanceSeatChoice;
}): SeatPlan[] {
  const out: SeatPlan[] = [];
  const add = (position: SeatPosition, choice: AmbulanceSeatChoice) => {
    if (choice !== "none") out.push({ position, required: choice === "required" });
  };
  add("ems_driver", input.driver);
  add("aide", input.aide);
  add("third", input.third);
  return out;
}

/** Reads back the form values that would produce these seats. */
export function describeSeats(seats: { position: string; required: boolean }[]) {
  const rear = seats.filter((s) => s.position === "firefighter");
  const choice = (p: string): AmbulanceSeatChoice => {
    const s = seats.find((x) => x.position === p);
    return !s ? "none" : s.required ? "required" : "optional";
  };
  return {
    fire: {
      ridingPositions: Math.max(2, rear.length + 2),
      driverRequired: seats.find((s) => s.position === "driver")?.required ?? true,
      officerRequired: seats.find((s) => s.position === "officer")?.required ?? true,
      requiredRear: rear.filter((s) => s.required).length,
    },
    ambulance: { driver: choice("ems_driver"), aide: choice("aide"), third: choice("third") },
  };
}

// ---------------------------------------------------------------------------
// Staffing
// ---------------------------------------------------------------------------

export interface TimeRange {
  startsAt: Date;
  endsAt: Date;
}

export function overlaps(a: TimeRange, b: TimeRange): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

export interface SeatFill {
  seatId: number | null;
  /** Null for the whole shift. */
  startsAt: Date | null;
  endsAt: Date | null;
}

/** The time a signup covers: its own part, or the whole shift. */
export function coverage(fill: SeatFill, shift: TimeRange): TimeRange {
  return { startsAt: fill.startsAt ?? shift.startsAt, endsAt: fill.endsAt ?? shift.endsAt };
}

export interface Staffing {
  /** Required seats with someone in them (a part-shift volunteer counts). */
  requiredFilled: number;
  requiredTotal: number;
  /** Seats with someone in them. */
  filled: number;
  total: number;
  short: boolean;
  /** Seats still needed to meet minimum staffing, and optional seats still open. */
  openRequired: number;
  openOptional: number;
}

/**
 * Staffing for one shift. A seat counts as filled when anyone holds it for any
 * part of the shift: a volunteer covering part of a shift counts toward
 * minimum staffing (Marc, Dec 28).
 */
export function staffingFor(seats: { id: number; required: boolean }[], fills: SeatFill[]): Staffing {
  const taken = new Set(fills.map((f) => f.seatId).filter((id): id is number => id !== null));
  const required = seats.filter((s) => s.required);
  const requiredFilled = required.filter((s) => taken.has(s.id)).length;
  const filled = seats.filter((s) => taken.has(s.id)).length;
  return {
    requiredFilled,
    requiredTotal: required.length,
    filled,
    total: seats.length,
    short: requiredFilled < required.length,
    openRequired: required.length - requiredFilled,
    openOptional: seats.length - required.length - (filled - requiredFilled),
  };
}

/**
 * Whether a seat is free for the asked time. Members sign up for the whole
 * shift; volunteers can take any part of it that no one else holds.
 */
export function seatFreeFor(want: TimeRange, holders: TimeRange[]): boolean {
  return holders.every((h) => !overlaps(want, h));
}

/** Volunteers (platoon V) can sign up for part of a shift. */
export function isVolunteer(platoon: string | null | undefined): boolean {
  return platoon?.trim().toUpperCase() === "V";
}

/** Member ID numbers are up to 8 digits. */
export function isValidMemberNumber(value: string): boolean {
  return /^\d{1,8}$/.test(value);
}
