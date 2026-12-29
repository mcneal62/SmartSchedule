import { canSignUp, isScheduleAdmin } from "./auth/permissions";
import { currentMember } from "./auth/session";
import { clientTypeFrom, menuFor, portalUrlFrom, type NavItem } from "./navigation";

/** The menu for this deployment (SMARTHUB_CLIENT, SMARTHUB_PORTAL_URL) and the signed-in member. */
export async function menuItems(): Promise<NavItem[]> {
  const me = await currentMember();
  return menuFor({
    client: clientTypeFrom(process.env.SMARTHUB_CLIENT),
    portalUrl: portalUrlFrom(process.env.SMARTHUB_PORTAL_URL),
    scheduleAdmin: me ? isScheduleAdmin(me) : false,
    viewOnly: me ? !canSignUp(me) && !isScheduleAdmin(me) : false,
  });
}
