"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { isActive, type IconKey, type NavItem } from "@/lib/navigation";
import {
  ActivityIcon,
  BellIcon,
  CalendarCheckIcon,
  CalendarCogIcon,
  CalendarGridIcon,
  CloseIcon,
  FileTextIcon,
  FlameIcon,
  MenuIcon,
  SettingsIcon,
  TruckIcon,
  UserIcon,
} from "./icons";

const ICONS: Record<IconKey, (p: { size?: number }) => React.ReactElement> = {
  dashboard: ActivityIcon,
  incidents: FlameIcon,
  schedule: CalendarCheckIcon,
  scheduleAdmin: CalendarCogIcon,
  members: UserIcon,
  subscriptions: BellIcon,
  apparatus: TruckIcon,
  information: FileTextIcon,
  shiftSetup: CalendarGridIcon,
  displaySettings: SettingsIcon,
};

function MenuEntry({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = ICONS[item.icon];
  // Long single-word labels such as "SmartSchedule" use a slightly smaller size so they fit.
  const small = item.label.length > 12 && !item.label.includes(" ");
  const body = (
    <>
      <Icon />
      <span className={`text-center leading-5 ${small ? "text-[13px] tracking-[-0.02em]" : "text-sm"}`}>{item.label}</span>
      {active && <span className="absolute inset-y-0 left-0 w-[3px] bg-brand" aria-hidden="true" />}
    </>
  );
  const base =
    "relative flex w-full flex-col items-center gap-1 border-b border-line px-1 py-3 transition-colors";
  if (item.external) {
    if (!item.href) {
      return (
        <span className={`${base} cursor-default text-subtle/50`} title="Opens in APS SmartHub (portal address not set)">
          {body}
        </span>
      );
    }
    return (
      <a href={item.href} className={`${base} text-subtle hover:bg-brand-tint hover:text-brand`} title="Opens APS SmartHub">
        {body}
      </a>
    );
  }
  return (
    <Link
      href={item.href!}
      aria-current={active ? "page" : undefined}
      className={`${base} ${active ? "bg-brand-tint text-brand" : "text-subtle hover:bg-brand-tint hover:text-brand"}`}
    >
      {body}
    </Link>
  );
}

function MenuList({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main menu"
      className="flex flex-col"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a")) onNavigate?.();
      }}
    >
      {items.map((item) => (
        <MenuEntry key={item.label} item={item} active={isActive(item, pathname)} />
      ))}
    </nav>
  );
}

/** The SmartHub left menu on desktop. */
export function SideMenu({ items }: { items: NavItem[] }) {
  return (
    <aside className="hidden w-[100px] shrink-0 self-stretch bg-white shadow-menu md:block">
      <MenuList items={items} />
    </aside>
  );
}

/** On a phone: a menu button in the top bar that slides the same menu out from the left. */
export function PhoneMenu({ items }: { items: NavItem[] }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="-ml-1 rounded p-1 text-subtle hover:bg-line"
        aria-label="Open menu"
        aria-expanded={open}
      >
        <MenuIcon />
      </button>
      {open && (
        <div className="fixed inset-0 z-40 flex" role="dialog" aria-modal="true" aria-label="Main menu">
          <div className="w-[120px] overflow-y-auto bg-white shadow-menu">
            <div className="flex justify-end border-b border-line p-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-subtle hover:bg-line"
                aria-label="Close menu"
              >
                <CloseIcon size={20} />
              </button>
            </div>
            <MenuList items={items} onNavigate={() => setOpen(false)} />
          </div>
          <button type="button" className="flex-1 bg-black/30" onClick={() => setOpen(false)} aria-label="Close menu" />
        </div>
      )}
    </div>
  );
}
