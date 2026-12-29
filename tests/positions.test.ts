import { describe, expect, it } from "vitest";
import {
  checkQualified,
  describeSeats,
  isValidMemberNumber,
  isVolunteer,
  planAmbulanceSeats,
  planFireSeats,
  seatFreeFor,
  seatLabel,
  staffingFor,
} from "@/lib/positions";

const t = (h: number) => new Date(Date.UTC(2026, 11, 29, 12 + h));

describe("riding positions", () => {
  it("builds fire seats: officer, driver, then rear firefighters", () => {
    const seats = planFireSeats({ ridingPositions: 4, driverRequired: true, officerRequired: true, requiredRear: 1 });
    expect(seats).toEqual([
      { position: "officer", required: true },
      { position: "driver", required: true },
      { position: "firefighter", required: true },
      { position: "firefighter", required: false },
    ]);
    expect(seats.filter((s) => s.required)).toHaveLength(3); // minimum staffing 3, as in Figma
  });

  it("keeps fire seat numbers in range", () => {
    expect(planFireSeats({ ridingPositions: 1, driverRequired: true, officerRequired: false, requiredRear: 5 })).toHaveLength(2);
    const big = planFireSeats({ ridingPositions: 99, driverRequired: true, officerRequired: true, requiredRear: 99 });
    expect(big).toHaveLength(10);
    expect(big.every((s) => s.required)).toBe(true);
  });

  it("builds ambulance seats from Driver, Aide and Third", () => {
    expect(planAmbulanceSeats({ driver: "required", aide: "required", third: "none" })).toEqual([
      { position: "ems_driver", required: true },
      { position: "aide", required: true },
    ]);
    expect(planAmbulanceSeats({ driver: "required", aide: "optional", third: "optional" })).toHaveLength(3);
  });

  it("reads seats back into the Edit apparatus form", () => {
    const seats = planFireSeats({ ridingPositions: 5, driverRequired: true, officerRequired: false, requiredRear: 2 });
    expect(describeSeats(seats).fire).toEqual({
      ridingPositions: 5,
      driverRequired: true,
      officerRequired: false,
      requiredRear: 2,
    });
    expect(describeSeats(planAmbulanceSeats({ driver: "required", aide: "optional", third: "none" })).ambulance).toEqual({
      driver: "required",
      aide: "optional",
      third: "none",
    });
  });

  it("names the driver seat by apparatus type", () => {
    expect(seatLabel("driver", "engine")).toBe("Driver / Pump Operator");
    expect(seatLabel("driver", "Ladder")).toBe("Driver / Aerial Operator");
    expect(seatLabel("ems_driver", "medic")).toBe("Driver");
    expect(seatLabel("firefighter", "engine")).toBe("Firefighter");
  });
});

describe("qualifications", () => {
  const engine = { id: 1, name: "Engine 1", kind: "engine" };
  it("needs both the apparatus and the position", () => {
    expect(checkQualified({ positions: ["officer"], apparatusIds: [1] }, { position: "officer" }, engine)).toEqual({ ok: true });
    expect(checkQualified({ positions: ["officer"], apparatusIds: [2] }, { position: "officer" }, engine)).toMatchObject({
      ok: false,
      reason: "Needs the Engine 1 apparatus qualification",
    });
    expect(checkQualified({ positions: ["firefighter"], apparatusIds: [1] }, { position: "driver" }, engine)).toMatchObject({
      ok: false,
      reason: "Needs the Driver / Pump Operator qualification",
    });
  });
});

describe("staffing", () => {
  const seats = [
    { id: 1, required: true },
    { id: 2, required: true },
    { id: 3, required: false },
  ];
  it("counts required seats with anyone in them, including a part-shift volunteer", () => {
    expect(staffingFor(seats, [])).toMatchObject({ requiredFilled: 0, requiredTotal: 2, short: true, openRequired: 2, openOptional: 1 });
    const s = staffingFor(seats, [
      { seatId: 1, startsAt: null, endsAt: null },
      { seatId: 2, startsAt: t(12), endsAt: t(24) },
    ]);
    expect(s).toMatchObject({ requiredFilled: 2, short: false, filled: 2, openOptional: 1 });
  });

  it("finds whether a seat is free for the time asked", () => {
    expect(seatFreeFor({ startsAt: t(0), endsAt: t(12) }, [{ startsAt: t(12), endsAt: t(24) }])).toBe(true);
    expect(seatFreeFor({ startsAt: t(0), endsAt: t(13) }, [{ startsAt: t(12), endsAt: t(24) }])).toBe(false);
  });
});

describe("member details", () => {
  it("accepts ID numbers of up to 8 digits", () => {
    expect(isValidMemberNumber("10421042")).toBe(true);
    expect(isValidMemberNumber("1215")).toBe(true);
    expect(isValidMemberNumber("123456789")).toBe(false);
    expect(isValidMemberNumber("12a4")).toBe(false);
  });

  it("treats platoon V as a volunteer", () => {
    expect(isVolunteer("V")).toBe(true);
    expect(isVolunteer("v")).toBe(true);
    expect(isVolunteer("A")).toBe(false);
    expect(isVolunteer(null)).toBe(false);
  });
});
