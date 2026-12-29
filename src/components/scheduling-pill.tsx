import type { SchedulingAccess } from "@/db/schema";

const STYLE: Record<SchedulingAccess, { label: string; className: string }> = {
  disabled: { label: "Disabled", className: "pill-neutral" },
  enabled: { label: "Enabled", className: "bg-status-green text-white" },
  admin: { label: "Admin", className: "pill-dark" },
};

/** A member's SmartSchedule access: Disabled, Enabled or Admin. */
export function SchedulingPill({ access }: { access: SchedulingAccess }) {
  const s = STYLE[access];
  return <span className={`pill ${s.className}`}>{s.label}</span>;
}
