import { describe, expect, it } from "vitest";
import { channelsFor, notify, type NotificationStore } from "@/lib/notifications/dispatcher";
import { emailProviderFromEnv, smsProviderFromEnv } from "@/lib/notifications/providers";
import { render } from "@/lib/notifications/templates";
import type { EmailMessage, Recipient, ShiftContext, SmsMessage } from "@/lib/notifications/types";

const ctx: ShiftContext = {
  shiftId: 7,
  apparatusName: "Engine 1",
  platoon: "B",
  startsAt: new Date("2026-12-05T12:00:00Z"),
  endsAt: new Date("2026-12-06T12:00:00Z"),
  timeZone: "America/New_York",
  departmentName: "Demo FD",
  url: "https://example.org",
};

const jordan: Recipient = {
  id: 3,
  name: "Jordan Lee",
  email: "jordan@example.org",
  phone: "+15551234567",
  emailOptIn: true,
  smsOptIn: true,
};

function memoryStore() {
  const rows = new Map<string, { id: number; status: string; error?: string; providerMessageId?: string }>();
  let next = 1;
  const store: NotificationStore = {
    async claim({ dedupeKey }) {
      if (rows.has(dedupeKey)) return null;
      const id = next++;
      rows.set(dedupeKey, { id, status: "pending" });
      return id;
    },
    async complete(id, result) {
      for (const r of rows.values()) if (r.id === id) Object.assign(r, result);
    },
  };
  return { store, rows };
}

function fakes() {
  const emails: EmailMessage[] = [];
  const texts: SmsMessage[] = [];
  return {
    emails,
    texts,
    email: { name: "fake", send: async (m: EmailMessage) => (emails.push(m), { id: `em_${emails.length}` }) },
    sms: { name: "fake", send: async (m: SmsMessage) => (texts.push(m), { id: `SM${texts.length}` }) },
  };
}

describe("templates", () => {
  it("renders shift details in local time", () => {
    const r = render("shift_reminder", "Jordan Lee", ctx);
    expect(r.subject).toBe("Reminder: Engine 1 Sat, Dec 5, 7:00 AM");
    expect(r.sms).toContain("Engine 1, B shift, Sat, Dec 5, 7:00 AM");
    expect(r.html).toContain("Hi Jordan,");
  });

  it("escapes names in HTML", () => {
    const r = render("signup_confirmed", "<script>", ctx);
    expect(r.html).not.toContain("<script>");
  });

  it("includes staffing in understaffed alerts", () => {
    const r = render("understaffed_alert", "Alex", { ...ctx, staffed: 2, minStaffing: 3, cancelledBy: "Sam" });
    expect(r.text).toContain("Sam cancelled.");
    expect(r.sms).toContain("2 of 3 minimum");
  });

  it("keeps SMS short enough for a couple of segments", () => {
    for (const kind of ["signup_confirmed", "signup_cancelled", "shift_reminder", "understaffed_alert"] as const) {
      expect(render(kind, "Jordan", { ...ctx, staffed: 1, minStaffing: 3 }).sms.length).toBeLessThan(300);
    }
  });
});

describe("channelsFor", () => {
  it("respects opt-ins and requires valid contact details", () => {
    expect(channelsFor(jordan)).toEqual(["email", "sms"]);
    expect(channelsFor({ ...jordan, smsOptIn: false })).toEqual(["email"]);
    expect(channelsFor({ ...jordan, email: null, phone: "555-1234" })).toEqual([]);
  });
});

describe("notify", () => {
  it("sends on each channel and records results", async () => {
    const f = fakes();
    const { store, rows } = memoryStore();
    const out = await notify({ ...f, store }, "signup_confirmed", jordan, ctx, "signup-1");
    expect(out.map((o) => o.status)).toEqual(["sent", "sent"]);
    expect(f.emails[0].to).toBe("jordan@example.org");
    expect(f.emails[0].idempotencyKey).toBe("signup_confirmed:signup-1:member-3:email");
    expect(f.texts[0].to).toBe("+15551234567");
    expect([...rows.values()].map((r) => r.status)).toEqual(["sent", "sent"]);
  });

  it("never sends the same event twice", async () => {
    const f = fakes();
    const { store } = memoryStore();
    await notify({ ...f, store }, "shift_reminder", jordan, ctx, "shift-7");
    const again = await notify({ ...f, store }, "shift_reminder", jordan, ctx, "shift-7");
    expect(again.map((o) => o.status)).toEqual(["duplicate", "duplicate"]);
    expect(f.emails).toHaveLength(1);
    expect(f.texts).toHaveLength(1);
  });

  it("records an unconfigured provider as skipped and a provider error as failed", async () => {
    const { store, rows } = memoryStore();
    const out = await notify(
      {
        email: { name: "bad", send: async () => Promise.reject(new Error("domain not verified")) },
        sms: smsProviderFromEnv({}),
        store,
      },
      "signup_cancelled",
      jordan,
      ctx,
      "signup-9",
    );
    expect(out).toEqual([
      { channel: "email", status: "failed", error: "domain not verified" },
      { channel: "sms", status: "skipped", error: "sms provider is not configured" },
    ]);
    expect([...rows.values()].map((r) => r.status)).toEqual(["failed", "skipped"]);
  });
});

describe("providers from env", () => {
  it("uses Resend only when key and sender are set", () => {
    expect(emailProviderFromEnv({}).name).toBe("none");
    expect(emailProviderFromEnv({ RESEND_API_KEY: "re_x" }).name).toBe("none");
    expect(emailProviderFromEnv({ RESEND_API_KEY: "re_x", EMAIL_FROM: "a@b.org" }).name).toBe("resend");
  });

  it("keeps SMS off until SMS_ENABLED=true and a sender exists", () => {
    const creds = { TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32), TWILIO_AUTH_TOKEN: "x" };
    expect(smsProviderFromEnv({ ...creds, TWILIO_MESSAGING_SERVICE_SID: "MG1" }).name).toBe("none");
    expect(smsProviderFromEnv({ ...creds, SMS_ENABLED: "true" }).name).toBe("none");
    expect(smsProviderFromEnv({ ...creds, SMS_ENABLED: "true", TWILIO_MESSAGING_SERVICE_SID: "MG1" }).name).toBe(
      "twilio",
    );
    expect(smsProviderFromEnv({ ...creds, SMS_ENABLED: "true", TWILIO_FROM_NUMBER: "+15550001111" }).name).toBe(
      "twilio",
    );
  });
});
