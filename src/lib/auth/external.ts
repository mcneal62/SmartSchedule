import { and, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { memberIdentities, members } from "@/db/schema";
import { findActiveMemberByEmail } from "./login";

/**
 * What any single sign-on service (OpenID Connect or SAML) tells us after a
 * successful sign-in there. A provider adapter turns its response into this.
 */
export interface ExternalIdentity {
  /** Short name for the service, e.g. "apssmarthub". */
  provider: string;
  /** The service's stable, unique id for the person (OIDC `sub`, SAML NameID). */
  subject: string;
  email?: string | null;
  /** True only if the service vouches that the person controls this email. */
  emailVerified?: boolean;
}

/**
 * The seam for adding outside sign-in later. A provider's callback route
 * verifies the response, calls this, then calls `startSession(memberId)`;
 * everything after that (sessions, roles, sign-out) is shared with email
 * sign-in.
 *
 * Matches an existing link first. Otherwise, if the service verified the
 * email, links the active member with that email. It never creates members:
 * the department's roster stays under admin control. Returns null when there's
 * no match, so the caller can show "ask an admin to add you".
 */
export async function memberForExternalIdentity(db: DB, identity: ExternalIdentity): Promise<number | null> {
  const provider = identity.provider.trim();
  const subject = identity.subject.trim();
  if (!provider || !subject) return null;

  const [linked] = await db
    .select({ memberId: memberIdentities.memberId, active: members.active })
    .from(memberIdentities)
    .innerJoin(members, eq(memberIdentities.memberId, members.id))
    .where(and(eq(memberIdentities.provider, provider), eq(memberIdentities.subject, subject)));
  if (linked) return linked.active ? linked.memberId : null;

  if (!identity.email || identity.emailVerified !== true) return null;
  const member = await findActiveMemberByEmail(db, identity.email);
  if (!member) return null;

  // A member links to one account per provider; don't silently replace an existing link.
  const inserted = await db
    .insert(memberIdentities)
    .values({ memberId: member.id, provider, subject })
    .onConflictDoNothing()
    .returning({ id: memberIdentities.id });
  return inserted.length ? member.id : null;
}
