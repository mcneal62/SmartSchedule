import { describe, expect, it } from "vitest";
import { renderSignInEmail, sendSignInEmail, signInLinkBase, signInUrl } from "@/lib/auth/email";
import {
  assignableRoles,
  assignableSchedulingAccess,
  canAssignRole,
  canManageMembers,
  canManageSchedule,
  canSetSchedulingAccess,
  canSignUp,
} from "@/lib/auth/permissions";

const actor = (role: "member" | "officer" | "admin", schedulingAccess: "disabled" | "enabled" | "admin" = "enabled") => ({
  role,
  schedulingAccess,
});
import {
  hashCode,
  hashToken,
  newCode,
  newToken,
  normalizeCode,
  normalizeEmail,
  safeEqualHex,
  safeNextPath,
} from "@/lib/auth/tokens";
import type { EmailMessage, EmailProvider } from "@/lib/notifications/types";

describe("tokens", () => {
  it("makes long, unique, URL-safe tokens", () => {
    const a = newToken();
    const b = newToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("hashes tokens and codes without storing them", () => {
    const t = newToken();
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashCode("123456", "aa")).not.toBe(hashCode("123456", "bb"));
  });

  it("makes 6-digit codes, keeping leading zeros", () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it("compares digests safely", () => {
    const h = hashToken("x");
    expect(safeEqualHex(h, hashToken("x"))).toBe(true);
    expect(safeEqualHex(h, hashToken("y"))).toBe(false);
    expect(safeEqualHex("", "")).toBe(false);
    expect(safeEqualHex(h, "abcd")).toBe(false);
  });

  it("normalizes emails and codes", () => {
    expect(normalizeEmail("  Jordan.Lee@Example.ORG ")).toBe("jordan.lee@example.org");
    expect(normalizeCode("123 456")).toBe("123456");
    expect(normalizeCode("12-34-56")).toBe("123456");
  });

  it("only allows return paths on this site", () => {
    expect(safeNextPath("/members")).toBe("/members");
    expect(safeNextPath("/apparatus?x=1")).toBe("/apparatus?x=1");
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath(["/members"])).toBe("/");
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
    expect(safeNextPath("/ok\nSet-Cookie:x")).toBe("/");
    expect(safeNextPath("/login/check")).toBe("/");
  });
});

describe("permissions", () => {
  it("lets officers and admins manage, not members", () => {
    expect(canManageSchedule(actor("member"))).toBe(false);
    expect(canManageSchedule(actor("officer"))).toBe(true);
    expect(canManageSchedule(actor("admin"))).toBe(true);
    expect(canManageMembers(actor("member"))).toBe(false);
    expect(canManageMembers(actor("officer"))).toBe(true);
  });

  it("lets only admins hand out officer and admin roles", () => {
    expect(canAssignRole("admin", "admin")).toBe(true);
    expect(canAssignRole("admin", "officer")).toBe(true);
    expect(canAssignRole("officer", "member")).toBe(true);
    expect(canAssignRole("officer", "officer")).toBe(false);
    expect(canAssignRole("officer", "admin")).toBe(false);
    expect(canAssignRole("member", "member")).toBe(false);
    expect(assignableRoles("officer")).toEqual(["member"]);
    expect(assignableRoles("admin")).toEqual(["member", "officer", "admin"]);
  });

  it("gives Scheduling Administration the schedule and apparatus but not members", () => {
    const schedulingAdmin = actor("member", "admin");
    expect(canManageSchedule(schedulingAdmin)).toBe(true);
    expect(canManageMembers(schedulingAdmin)).toBe(false);
    expect(canSignUp(schedulingAdmin)).toBe(true);
  });

  it("leaves members with scheduling access off able only to view", () => {
    const off = actor("member", "disabled");
    expect(canSignUp(off)).toBe(false);
    expect(canManageSchedule(off)).toBe(false);
  });

  it("lets officers turn scheduling off or on, and only admins grant Scheduling Administration", () => {
    expect(assignableSchedulingAccess(actor("officer"))).toEqual(["disabled", "enabled"]);
    expect(assignableSchedulingAccess(actor("admin"))).toEqual(["disabled", "enabled", "admin"]);
    expect(canSetSchedulingAccess(actor("member", "admin"), "enabled")).toBe(false);
  });
});

describe("sign-in email", () => {
  it("builds links only from APP_URL, or localhost in development", () => {
    expect(signInLinkBase({ APP_URL: "https://schedule.example.org/" })).toBe("https://schedule.example.org");
    expect(signInLinkBase({ NODE_ENV: "development" })).toBe("http://localhost:3000");
    expect(signInLinkBase({ NODE_ENV: "production" })).toBeUndefined();
    expect(signInUrl("https://s.example.org", "tok", "/members")).toBe(
      "https://s.example.org/login/verify?token=tok&next=%2Fmembers",
    );
    expect(signInUrl("https://s.example.org", "tok", "/")).toBe("https://s.example.org/login/verify?token=tok");
  });

  it("includes the link and the code, escaped", () => {
    const e = renderSignInEmail({ name: "Jo <b>Lee</b>", code: "012345", url: "https://s.example.org/x?a=1&b=2", minutes: 15 });
    expect(e.subject).toBe("Sign in to SmartSchedule");
    expect(e.subject).not.toContain("012");
    expect(e.text).toContain("012 345");
    expect(e.text).toContain("https://s.example.org/x?a=1&b=2");
    expect(e.html).toContain("012 345");
    expect(e.html).toContain("&amp;b=2");
    expect(e.html).not.toContain("<b>");
  });

  it("works with a code alone when there's no link", () => {
    const e = renderSignInEmail({ name: "Sam", code: "999000", minutes: 15 });
    expect(e.text).toContain("Enter this code");
    expect(e.html).not.toContain("<a ");
  });

  const input = { to: "sam@example.org", name: "Sam Patel", token: "tok", code: "123456", next: "/", minutes: 15 };

  it("sends through the email provider when it's configured", async () => {
    const sent: EmailMessage[] = [];
    const provider: EmailProvider = { name: "fake", send: async (m) => (sent.push(m), { id: "1" }) };
    await sendSignInEmail(input, provider, { APP_URL: "https://s.example.org", NODE_ENV: "production" });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("sam@example.org");
    expect(sent[0].text).toContain("https://s.example.org/login/verify?token=tok");
    expect(sent[0].idempotencyKey).toMatch(/^signin-/);
  });

  it("prints the code in development when email isn't set up", async () => {
    const lines: string[] = [];
    const none: EmailProvider = { name: "none", send: async () => { throw new Error("not configured"); } };
    await sendSignInEmail(input, none, { NODE_ENV: "development" }, (l) => lines.push(l));
    expect(lines[0]).toContain("123456");
    expect(lines[0]).toContain("http://localhost:3000/login/verify?token=tok");
  });

  it("fails loudly in production when email isn't set up", async () => {
    const none: EmailProvider = { name: "none", send: async () => { throw new Error("not configured"); } };
    await expect(sendSignInEmail(input, none, { NODE_ENV: "production" }, () => {})).rejects.toThrow("not configured");
  });
});
