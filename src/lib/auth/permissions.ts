import type { MemberRole, SchedulingAccess } from "@/db/schema";

/**
 * Who can do what.
 *
 * Role (member, officer, admin) is about managing members: officers and admins
 * add and edit members; only admins give someone the officer or admin role.
 *
 * SmartSchedule access is separate (Marc, Dec 28):
 * - Disabled: can only view the daily schedule.
 * - Enabled: signs up for shifts and cancels their own signups.
 * - Admin (Scheduling Administration): also manages the schedule and
 *   apparatus, but not members.
 * Officers and admins manage the schedule and apparatus too.
 */
export interface Actor {
  role: MemberRole;
  schedulingAccess: SchedulingAccess;
}

export function canSignUp(actor: Actor): boolean {
  return actor.schedulingAccess !== "disabled";
}

export function canManageSchedule(actor: Actor): boolean {
  return actor.role === "officer" || actor.role === "admin" || actor.schedulingAccess === "admin";
}

/** SmartSchedule Admin page and menu item. */
export const isScheduleAdmin = canManageSchedule;

export function canManageMembers(actor: Actor): boolean {
  return actor.role === "officer" || actor.role === "admin";
}

export function canAssignRole(actor: MemberRole, target: MemberRole): boolean {
  if (actor === "admin") return true;
  if (actor === "officer") return target === "member";
  return false;
}

export function assignableRoles(actor: MemberRole): MemberRole[] {
  return (["member", "officer", "admin"] as const).filter((r) => canAssignRole(actor, r));
}

/** Officers can turn scheduling off or on; only admins can grant Scheduling Administration. */
export function canSetSchedulingAccess(actor: Actor, target: SchedulingAccess): boolean {
  if (!canManageMembers(actor)) return false;
  return target !== "admin" || actor.role === "admin";
}

export function assignableSchedulingAccess(actor: Actor): SchedulingAccess[] {
  return (["disabled", "enabled", "admin"] as const).filter((a) => canSetSchedulingAccess(actor, a));
}
