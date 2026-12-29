import type { ShiftView } from "./scheduling";

export interface DashboardSummary {
  /** The shift on duty now (or the next one), one entry per in-service apparatus. */
  today: ShiftView[];
  inService: number;
  outOfService: number;
  /** Open seats on today's shift, required and optional. */
  openSeatsToday: number;
  /** The member's shifts in the coming week, today's included. */
  myShifts: number;
  /** Later shifts still short of minimum staffing. */
  shortAhead: ShiftView[];
  outOfServiceNames: string[];
  hiddenNames: string[];
}

/**
 * Numbers for the dashboard from the next week's shifts and the apparatus
 * list. Hidden and out-of-service apparatus are left out of the schedule box.
 */
export function summarizeDashboard(
  shifts: ShiftView[],
  rigs: { name: string; inService: boolean; scheduled: boolean }[],
  memberId: number,
  now: Date,
): DashboardSummary {
  const running = shifts.filter((s) => s.startsAt <= now && s.endsAt > now);
  const firstStart = shifts.length ? Math.min(...shifts.map((s) => s.startsAt.getTime())) : null;
  const current = running.length ? running : shifts.filter((s) => s.startsAt.getTime() === firstStart);
  const today = current.filter((s) => s.apparatus.inService);
  const todayIds = new Set(current.map((s) => s.id));

  return {
    today,
    inService: rigs.filter((r) => r.inService).length,
    outOfService: rigs.filter((r) => !r.inService).length,
    openSeatsToday: today.reduce((n, s) => n + s.staffing.openRequired + s.staffing.openOptional, 0),
    myShifts: shifts.filter((s) => s.crew.some((c) => c.memberId === memberId)).length,
    shortAhead: shifts.filter((s) => !todayIds.has(s.id) && s.apparatus.inService && s.staffing.short),
    outOfServiceNames: rigs.filter((r) => !r.inService && r.scheduled).map((r) => r.name),
    hiddenNames: rigs.filter((r) => !r.scheduled).map((r) => r.name),
  };
}

/** "Medic 2 is out of service. Brush 1 and Utility 1 are hidden from scheduling." */
export function leftOutNote(outOfService: string[], hidden: string[]): string {
  const list = (names: string[]) =>
    names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const parts: string[] = [];
  if (outOfService.length) parts.push(`${list(outOfService)} ${outOfService.length === 1 ? "is" : "are"} out of service.`);
  if (hidden.length) parts.push(`${list(hidden)} ${hidden.length === 1 ? "is" : "are"} hidden from scheduling.`);
  return parts.join(" ");
}
