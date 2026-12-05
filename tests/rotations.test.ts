import { describe, expect, it } from "vitest";
import { planShifts, platoonOnDuty, platoonsFor } from "@/lib/rotations";
import { localDateString, zonedToUtc } from "@/lib/time";

describe("platoonOnDuty", () => {
  it("cycles A/B/C on a 24/48", () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
    expect(days.map((d) => platoonOnDuty("24-48", "2026-12-01", d))).toEqual(["A", "B", "C", "A"]);
  });

  it("works for dates before the anchor", () => {
    expect(platoonOnDuty("24-48", "2026-12-01", "2026-11-30")).toBe("C");
    expect(platoonOnDuty("24-48", "2026-12-01", "2026-11-28")).toBe("A");
  });

  it("follows the 48/96 pattern", () => {
    const got = Array.from({ length: 7 }, (_, i) =>
      platoonOnDuty("48-96", "2026-01-01", `2026-01-0${i + 1}`),
    );
    expect(got).toEqual(["A", "A", "B", "B", "C", "C", "A"]);
  });

  it("follows the 9-day Kelly pattern", () => {
    const got = Array.from({ length: 9 }, (_, i) => platoonOnDuty("kelly", "2026-01-01", `2026-01-0${i + 1}`));
    expect(got.join("")).toBe("ABABCBCAC");
  });

  it("lists platoons", () => {
    expect(platoonsFor("24-72")).toEqual(["A", "B", "C", "D"]);
  });
});

describe("time zones", () => {
  it("converts local shift start to UTC across DST", () => {
    // 07:00 New York is 12:00 UTC in winter and 11:00 UTC in summer.
    expect(zonedToUtc("2026-12-05", "07:00", "America/New_York").toISOString()).toBe("2026-12-05T12:00:00.000Z");
    expect(zonedToUtc("2026-07-04", "07:00", "America/New_York").toISOString()).toBe("2026-07-04T11:00:00.000Z");
  });

  it("makes a 23-hour shift on spring-forward day", () => {
    const [s] = planShifts({
      rotation: "24-48",
      anchorDate: "2026-03-07",
      fromDate: "2026-03-07",
      days: 1,
      shiftStartTime: "07:00",
      timeZone: "America/Chicago",
    });
    expect((s.endsAt.getTime() - s.startsAt.getTime()) / 3_600_000).toBe(23);
  });

  it("reads local date in zone", () => {
    expect(localDateString(new Date("2026-12-06T03:00:00Z"), "America/Los_Angeles")).toBe("2026-12-05");
  });
});
