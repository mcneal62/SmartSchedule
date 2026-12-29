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
    expect(items.map((i) => i.label)).toEqual(["Dashboard", "SmartSchedule", "Members", "Apparatus", "Shift Setup"]);
    expect(items.every((i) => !i.external)).toBe(true);
  });

  it("adds SmartSchedule Admin for scheduling admins, under SmartSchedule", () => {
    const items = menuFor({ client: "scheduling", portalUrl: null, scheduleAdmin: true });
    expect(items.map((i) => i.label).slice(0, 3)).toEqual(["Dashboard", "SmartSchedule", "SmartSchedule Admin"]);
    const hub = menuFor({ client: "smarthub", portalUrl: null, scheduleAdmin: true });
    expect(hub.map((i) => i.label)).toContain("SmartSchedule Admin");
  });

  it("shows members with scheduling access off only the dashboard and schedule", () => {
    expect(menuFor({ client: "scheduling", portalUrl: null, viewOnly: true }).map((i) => i.label)).toEqual([
      "Dashboard",
      "SmartSchedule",
    ]);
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
    expect(items[0]).toMatchObject({ href: "/", external: false });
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
    const [dashboard, schedule] = menuFor({ client: "scheduling", portalUrl: null });
    expect(isActive(dashboard, "/")).toBe(true);
    expect(isActive(dashboard, "/schedule")).toBe(false);
    expect(isActive(schedule, "/schedule")).toBe(true);
    expect(isActive(schedule, "/schedule/anything")).toBe(true);
    expect(isActive(schedule, "/members")).toBe(false);
  });
});
