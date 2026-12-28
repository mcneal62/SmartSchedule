import {
  ProviderNotConfiguredError,
  type EmailProvider,
  type SmsProvider,
} from "../types";
import { ResendEmailProvider } from "./resend";
import { TwilioSmsProvider } from "./twilio";

class UnconfiguredEmail implements EmailProvider {
  readonly name = "none";
  async send(): Promise<never> {
    throw new ProviderNotConfiguredError("email");
  }
}

class UnconfiguredSms implements SmsProvider {
  readonly name = "none";
  async send(): Promise<never> {
    throw new ProviderNotConfiguredError("sms");
  }
}

type Env = Record<string, string | undefined>;

/** Email via Resend when RESEND_API_KEY and EMAIL_FROM are set. */
export function emailProviderFromEnv(env: Env = process.env): EmailProvider {
  if (env.RESEND_API_KEY && env.EMAIL_FROM) {
    return new ResendEmailProvider(env.RESEND_API_KEY, env.EMAIL_FROM, env.EMAIL_REPLY_TO);
  }
  return new UnconfiguredEmail();
}

/**
 * SMS via Twilio when the account SID, auth token and a sender are set.
 * SMS_ENABLED must also be "true", so nothing goes out before 10DLC
 * registration is approved even if credentials are already in place.
 */
export function smsProviderFromEnv(env: Env = process.env): SmsProvider {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_MESSAGING_SERVICE_SID, TWILIO_FROM_NUMBER } = env;
  if (env.SMS_ENABLED !== "true" || !TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN) {
    return new UnconfiguredSms();
  }
  if (TWILIO_MESSAGING_SERVICE_SID) {
    return new TwilioSmsProvider(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, {
      messagingServiceSid: TWILIO_MESSAGING_SERVICE_SID,
    });
  }
  if (TWILIO_FROM_NUMBER) {
    return new TwilioSmsProvider(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, { from: TWILIO_FROM_NUMBER });
  }
  return new UnconfiguredSms();
}
