import { menuItems } from "@/lib/menu";
import { PhoneMenu, SideMenu } from "./side-menu";

/** Desktop left menu for the signed-in member. */
export async function AppSideMenu() {
  return <SideMenu items={await menuItems()} />;
}

/** Phone menu button and drawer for the signed-in member. */
export async function AppPhoneMenu() {
  return <PhoneMenu items={await menuItems()} />;
}
