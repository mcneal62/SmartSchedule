import { formatShiftTime } from "../time";
import type { NotificationKind, ShiftContext } from "./types";

export interface Rendered {
  subject: string;
  text: string;
  html: string;
  sms: string;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrapHtml(heading: string, lines: string[], url?: string): string {
  const body = lines.map((l) => `<p style="margin:0 0 12px">${escapeHtml(l)}</p>`).join("");
  const button = url
    ? `<p style="margin:20px 0"><a href="${escapeHtml(url)}" style="background:#dc2626;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600">Open schedule</a></p>`
    : "";
  return `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#111;max-width:520px;margin:0 auto;padding:24px">
<h2 style="color:#dc2626;margin:0 0 16px">${escapeHtml(heading)}</h2>${body}${button}
<p style="color:#666;font-size:12px;margin-top:24px">You get these because notifications are on in your SmartSchedule profile.</p>
</body></html>`;
}

export function render(kind: NotificationKind, recipientName: string, ctx: ShiftContext): Rendered {
  const when = formatShiftTime(ctx.startsAt, ctx.timeZone);
  const shift = `${ctx.apparatusName}, ${ctx.platoon} shift, ${when}`;
  const link = ctx.url ? ` ${ctx.url}` : "";
  const first = recipientName.split(" ")[0];

  switch (kind) {
    case "signup_confirmed": {
      const lines = [`Hi ${first},`, `You're signed up for ${shift}.`];
      return {
        subject: `Signed up: ${ctx.apparatusName} ${when}`,
        text: [...lines, ctx.url ?? ""].join("\n\n").trim(),
        html: wrapHtml("Shift signup confirmed", lines, ctx.url),
        sms: `${ctx.departmentName}: You're signed up for ${shift}.${link}`,
      };
    }
    case "signup_cancelled": {
      const lines = [`Hi ${first},`, `Your signup for ${shift} has been cancelled.`];
      return {
        subject: `Cancelled: ${ctx.apparatusName} ${when}`,
        text: [...lines, ctx.url ?? ""].join("\n\n").trim(),
        html: wrapHtml("Shift signup cancelled", lines, ctx.url),
        sms: `${ctx.departmentName}: Your signup for ${shift} was cancelled.${link}`,
      };
    }
    case "shift_reminder": {
      const lines = [`Hi ${first},`, `Reminder: you're working ${shift}.`];
      return {
        subject: `Reminder: ${ctx.apparatusName} ${when}`,
        text: [...lines, ctx.url ?? ""].join("\n\n").trim(),
        html: wrapHtml("Upcoming shift", lines, ctx.url),
        sms: `${ctx.departmentName} reminder: you're on ${shift}.${link}`,
      };
    }
    case "understaffed_alert": {
      const staffing = `${ctx.staffed ?? 0} of ${ctx.minStaffing ?? "?"} minimum`;
      const who = ctx.cancelledBy ? `${ctx.cancelledBy} cancelled. ` : "";
      const lines = [`Hi ${first},`, `${who}${shift} is below minimum staffing (${staffing}).`];
      return {
        subject: `Below minimum: ${ctx.apparatusName} ${when}`,
        text: [...lines, ctx.url ?? ""].join("\n\n").trim(),
        html: wrapHtml("Apparatus below minimum staffing", lines, ctx.url),
        sms: `${ctx.departmentName}: ${ctx.apparatusName} ${when} is below minimum (${staffing}).${link}`,
      };
    }
  }
}
