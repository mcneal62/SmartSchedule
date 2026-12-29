/**
 * The SmartHub left menu. Departments that use all of APS SmartHub see every
 * SmartHub item plus SmartSchedule; scheduling-only departments see just the
 * SmartSchedule screens. SmartHub-only items open the SmartHub portal.
 */

export type ClientType = "smarthub" | "scheduling";

export type IconKey =
  | "dashboard"
  | "incidents"
  | "schedule"
  | "scheduleAdmin"
  | "members"
  | "subscriptions"
  | "apparatus"
  | "information"
  | "shiftSetup"
  | "displaySettings";

export interface NavItem {
  label: string;
  icon: IconKey;
  /** In-app path, or the SmartHub portal address for SmartHub-only items. */
  href: string | null;
  /** True for SmartHub-only items, which leave SmartSchedule. */
  external: boolean;
}

/** SMARTHUB_CLIENT=smarthub for departments that use all of SmartHub. Anything else is scheduling-only. */
export function clientTypeFrom(value: string | undefined): ClientType {
  return value?.trim().toLowerCase() === "smarthub" ? "smarthub" : "scheduling";
}

/** The portal address for SmartHub-only items, if set and https (or http on localhost). */
export function portalUrlFrom(value: string | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  try {
    const url = new URL(v);
    if (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost")) {
      return url.origin;
    }
  } catch {
    // fall through
  }
  return null;
}

export interface MenuOptions {
  client: ClientType;
  portalUrl: string | null;
}

export function menuFor({ client, portalUrl }: MenuOptions): NavItem[] {
  const app = (label: string, icon: IconKey, href: string): NavItem => ({ label, icon, href, external: false });
  const hub = (label: string, icon: IconKey): NavItem => ({ label, icon, href: portalUrl, external: true });

  if (client === "scheduling") {
    return [app("SmartSchedule", "schedule", "/schedule"), app("Members", "members", "/members"), app("Apparatus", "apparatus", "/apparatus")];
  }
  return [
    hub("Dashboards", "dashboard"),
    hub("Incidents", "incidents"),
    app("SmartSchedule", "schedule", "/schedule"),
    app("Members", "members", "/members"),
    hub("Subscriptions", "subscriptions"),
    app("Apparatus", "apparatus", "/apparatus"),
    hub("Information", "information"),
    hub("Shift Setup", "shiftSetup"),
    hub("Display Settings", "displaySettings"),
  ];
}

/** Whether a menu item is the page being shown. */
export function isActive(item: NavItem, pathname: string): boolean {
  if (item.external || !item.href) return false;
  if (item.href === "/") return pathname === "/";
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
