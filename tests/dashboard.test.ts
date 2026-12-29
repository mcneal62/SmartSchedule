import { describe, expect, it } from "vitest";
import { leftOutNote, summarizeDashboard } from "@/lib/dashboard";
import { staffingFor } from "@/lib/positions";
import type { ShiftView } from "@/lib/scheduling";

const h = (n: number) => new Date(Date.UTC(2026, 11, 28, 12 + n));

function shift(id: number, name: string, startHour: number, opts: { inService?: boolean; filled?: number[]; member?: number } = {}): ShiftView {
  const seats = [
    { id: id * 10 + 1, position: "officer", label: "Officer", required: true },
    { id: id * 10 + 2, position: "driver", label: "Driver", required: true },
    { id: id * 10 + 3, position: "firefighter", label: "Firefighter", required: false },
  ];
  const crew = (opts.filled ?? []).map((i, n) => ({
    signupId: id * 100 + n,
    memberId: opts.member ?? 50 + n,
    seatId: seats[i].id,
    name: "X",
    rank: null,
    memberNumber: null,
    startsAt: null,
    endsAt: null,
  }));
  return {
    id,
    platoon: "A",
    startsAt: h(startHour),
    endsAt: h(startHour + 24),
    apparatus: { id, name, kind: "engine", category: "fire", inService: opts.inService ?? true },
    seats,
    crew,
    staffing: staffingFor(seats, crew),
  };
}

describe("dashboard", () => {
  it("shows the shift on duty now, leaves out out-of-service units, and lists short shifts ahead", () => {
    const shifts = [
      shift(1, "Engine 1", 0, { filled: [0, 1], member: 7 }),
      shift(2, "Medic 2", 0, { inService: false }),
      shift(3, "Engine 1", 24, { filled: [0] }),
      shift(4, "Engine 1", 48, { filled: [0, 1] }),
    ];
    const rigs = [
      { name: "Engine 1", inService: true, scheduled: true },
      { name: "Medic 2", inService: false, scheduled: true },
      { name: "Brush 1", inService: true, scheduled: false },
    ];
    const sum = summarizeDashboard(shifts, rigs, 7, h(2));
    expect(sum.today.map((s) => s.id)).toEqual([1]);
    expect(sum.inService).toBe(2);
    expect(sum.outOfService).toBe(1);
    expect(sum.openSeatsToday).toBe(1);
    expect(sum.myShifts).toBe(1);
    expect(sum.shortAhead.map((s) => s.id)).toEqual([3]);
    expect(leftOutNote(sum.outOfServiceNames, sum.hiddenNames)).toBe(
      "Medic 2 is out of service. Brush 1 is hidden from scheduling.",
    );
  });

  it("uses the next shift when none is running", () => {
    const sum = summarizeDashboard([shift(1, "Engine 1", 5)], [], 1, h(0));
    expect(sum.today.map((s) => s.id)).toEqual([1]);
  });

  it("joins several names in the note", () => {
    expect(leftOutNote([], ["Brush 1", "Utility 1"])).toBe("Brush 1 and Utility 1 are hidden from scheduling.");
    expect(leftOutNote(["A", "B", "C"], [])).toBe("A, B and C are out of service.");
    expect(leftOutNote([], [])).toBe("");
  });
});
