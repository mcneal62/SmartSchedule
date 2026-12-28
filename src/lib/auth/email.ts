import { emailProviderFromEnv } from "@/lib/notifications/providers";
import { escapeHtml } from "@/lib/notifications/templates";
import type { EmailProvider } from "@/lib/notifications/types";
import { hashToken } from "./tokens";

type Env = Record<string, string | undefined>;

export interface SignInEmail {
  subject: string;
  text: string;
  html: string;
}

/**
 * The base URL for sign-in links. Links are built only from APP_URL (or
 * localhost in development), never from the request's Host header, so a
 * forged header can't make us email a link to someone else's site.
 */
export function signInLinkBase(env: Env = process.env): string | undefined {
  const fromEnv = env.APP_URL?.replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  return env.NODE_ENV === "production" ? undefined : "http://localhost:3000";
}

export function signInUrl(base: string, token: string, next: string): string {
  const url = new URL("/login/verify", base);
  url.searchParams.set("token", token);
  if (next !== "/") url.searchParams.set("next", next);
  return url.toString();
}

export function renderSignInEmail(opts: { name: string; code: string; url?: string; minutes: number }): SignInEmail {
  const first = opts.name.split(" ")[0] || opts.name;
  const spaced = `${opts.code.slice(0, 3)} ${opts.code.slice(3)}`;
  const text = [
    `Hi ${first},`,
    opts.url ? `Use this link to sign in to SmartSchedule:\n${opts.url}` : null,
    `${opts.url ? "Or enter this" : "Enter this"} code on the sign-in page: ${spaced}`,
    `The ${opts.url ? "link and code work" : "code works"} once, for ${opts.minutes} minutes.`,
    "If you didn't ask to sign in, you can ignore this email.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const button = opts.url
    ? `<p style="margin:20px 0"><a href="${escapeHtml(opts.url)}" style="background:#dc2626;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Sign in to SmartSchedule</a></p>`
    : "";
  const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#111;max-width:520px;margin:0 auto;padding:24px">
<h2 style="color:#dc2626;margin:0 0 16px">Sign in to SmartSchedule</h2>
<p style="margin:0 0 12px">Hi ${escapeHtml(first)},</p>${button}
<p style="margin:0 0 8px">${opts.url ? "Or enter this" : "Enter this"} code on the sign-in page:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:4px;margin:0 0 16px">${escapeHtml(spaced)}</p>
<p style="color:#666;font-size:13px;margin:0 0 8px">The ${opts.url ? "link and code work" : "code works"} once, for ${opts.minutes} minutes.</p>
<p style="color:#666;font-size:13px;margin:0">If you didn't ask to sign in, you can ignore this email.</p>
</body></html>`;

  return { subject: "Sign in to SmartSchedule", text, html };
}

/**
 * Emails a sign-in link and code. Without Resend configured in development,
 * prints them to the server console instead so you can still sign in locally.
 */
export async function sendSignInEmail(
  input: { to: string; name: string; token: string; code: string; next: string; minutes: number },
  provider: EmailProvider = emailProviderFromEnv(),
  env: Env = process.env,
  log: (line: string) => void = console.info,
): Promise<void> {
  const base = signInLinkBase(env);
  const url = base ? signInUrl(base, input.token, input.next) : undefined;
  const email = renderSignInEmail({ name: input.name, code: input.code, url, minutes: input.minutes });

  if (provider.name === "none" && env.NODE_ENV !== "production") {
    log(`[dev] Sign-in for ${input.to}: code ${input.code}${url ? `, link ${url}` : ""}`);
    return;
  }
  await provider.send({
    to: input.to,
    subject: email.subject,
    text: email.text,
    html: email.html,
    idempotencyKey: `signin-${hashToken(input.token).slice(0, 40)}`,
  });
}
