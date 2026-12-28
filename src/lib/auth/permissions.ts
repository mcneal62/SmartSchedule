import type { MemberRole } from "@/db/schema";

/**
 * Who can do what. Members sign up for shifts and cancel their own signups.
 * Officers and admins also manage apparatus, shifts and members. Only admins
 * can give someone the officer or admin role.
 */
export function canManageSchedule(role: MemberRole): boolean {
  return role === "officer" || role === "admin";
}

export function canManageMembers(role: MemberRole): boolean {
  return role === "officer" || role === "admin";
}

export function canAssignRole(actor: MemberRole, target: MemberRole): boolean {
  if (actor === "admin") return true;
  if (actor === "officer") return target === "member";
  return false;
}

export function assignableRoles(actor: MemberRole): MemberRole[] {
  return (["member", "officer", "admin"] as const).filter((r) => canAssignRole(actor, r));
}
