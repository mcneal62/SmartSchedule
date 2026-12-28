import { getDb } from "@/db";
import type { DispatchDeps } from "./dispatcher";
import { emailProviderFromEnv, smsProviderFromEnv } from "./providers";
import { dbNotificationStore } from "./store";

/** Production wiring: providers from environment variables, attempts logged to the database. */
export function defaultDispatchDeps(): DispatchDeps {
  return {
    email: emailProviderFromEnv(),
    sms: smsProviderFromEnv(),
    store: dbNotificationStore(getDb()),
    log: (m) => console.warn(m),
  };
}

export function appUrl(): string | undefined {
  return process.env.APP_URL?.replace(/\/$/, "") || undefined;
}
