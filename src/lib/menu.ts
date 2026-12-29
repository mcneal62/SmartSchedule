import { clientTypeFrom, menuFor, portalUrlFrom, type NavItem } from "./navigation";

/** The menu for this deployment, from SMARTHUB_CLIENT and SMARTHUB_PORTAL_URL. */
export async function menuItems(): Promise<NavItem[]> {
  return menuFor({
    client: clientTypeFrom(process.env.SMARTHUB_CLIENT),
    portalUrl: portalUrlFrom(process.env.SMARTHUB_PORTAL_URL),
  });
}
