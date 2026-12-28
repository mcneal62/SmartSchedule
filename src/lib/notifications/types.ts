export type Channel = "email" | "sms";
export type NotificationKind =
  | "signup_confirmed"
  | "signup_cancelled"
  | "shift_reminder"
  | "understaffed_alert";

export interface Recipient {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  emailOptIn: boolean;
  smsOptIn: boolean;
}

/** What a message is about; templates turn this into email and SMS text. */
export interface ShiftContext {
  shiftId: number;
  apparatusName: string;
  platoon: string;
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
  departmentName: string;
  /** Present for understaffed alerts. */
  staffed?: number;
  minStaffing?: number;
  /** Member whose cancellation triggered an understaffed alert. */
  cancelledBy?: string;
  /** Link back to the schedule, when APP_URL is configured. */
  url?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
}

export interface SmsMessage {
  to: string;
  body: string;
}

export interface SendResult {
  id: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<SendResult>;
}

export interface SmsProvider {
  readonly name: string;
  send(message: SmsMessage): Promise<SendResult>;
}

/** Thrown by a provider that is not configured, so the attempt is logged as skipped. */
export class ProviderNotConfiguredError extends Error {
  constructor(channel: Channel) {
    super(`${channel} provider is not configured`);
    this.name = "ProviderNotConfiguredError";
  }
}
