import { describe, expect, it } from "vitest";
import { clientTypeFrom, isActive, menuFor, portalUrlFrom } from "@/lib/navigation";

describe("SmartHub menu", () => {
  it("defaults to a scheduling-only department", () => {
    expect(clientTypeFrom(undefined)).toBe("scheduling");
    expect(clientTypeFrom("")).toBe("scheduling");
    expect(clientTypeFrom("SmartHub")).toBe("smarthub");
  });

  it("shows scheduling-only departments just the SmartSchedule screens", () => {
    const items = menuFor({ client: "scheduling", portalUrl: "https://portal.example.org" });
    expect(items.map((i) => i.label)).toEqual(["SmartSchedule", "Members", "Apparatus"]);
    expect(items.every((i) => !i.external)).toBe(true);
  });

  it("shows SmartHub departments every SmartHub item plus SmartSchedule", () => {
    const items = menuFor({ client: "smarthub", portalUrl: "https://portal.example.org" });
    expect(items.map((i) => i.label)).toEqual([
      "Dashboards",
      "Incidents",
      "SmartSchedule",
      "Members",
      "Subscriptions",
      "Apparatus",
      "Information",
      "Shift Setup",
      "Display Settings",
    ]);
    const incidents = items.find((i) => i.label === "Incidents")!;
    expect(incidents).toMatchObject({ external: true, href: "https://portal.example.org" });
  });

  it("accepts only an https portal address", () => {
    expect(portalUrlFrom("https://portal.example.org/some/page")).toBe("https://portal.example.org");
    expect(portalUrlFrom("http://portal.example.org")).toBeNull();
    expect(portalUrlFrom("javascript:alert(1)")).toBeNull();
    expect(portalUrlFrom("not a url")).toBeNull();
    expect(portalUrlFrom(undefined)).toBeNull();
  });

  it("highlights the page being shown", () => {
    const [schedule] = menuFor({ client: "scheduling", portalUrl: null });
    expect(isActive(schedule, "/schedule")).toBe(true);
    expect(isActive(schedule, "/schedule/anything")).toBe(true);
    expect(isActive(schedule, "/members")).toBe(false);
  });
});
