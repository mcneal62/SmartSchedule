import { render } from "./templates";
import {
  ProviderNotConfiguredError,
  type Channel,
  type EmailProvider,
  type NotificationKind,
  type Recipient,
  type ShiftContext,
  type SmsProvider,
} from "./types";

export type AttemptStatus = "sent" | "failed" | "skipped";

/** Where attempts are recorded. `claim` returns null when the key was already used. */
export interface NotificationStore {
  claim(input: {
    dedupeKey: string;
    memberId: number;
    shiftId: number;
    kind: NotificationKind;
    channel: Channel;
  }): Promise<number | null>;
  complete(
    id: number,
    result: { status: AttemptStatus; providerMessageId?: string; error?: string },
  ): Promise<void>;
}

export interface DispatchDeps {
  email: EmailProvider;
  sms: SmsProvider;
  store: NotificationStore;
  log?: (msg: string) => void;
}

export interface DispatchOutcome {
  channel: Channel;
  status: AttemptStatus | "duplicate";
  error?: string;
}

const E164 = /^\+[1-9]\d{7,14}$/;

/** Channels a member can be reached on, given their contact details and opt-ins. */
export function channelsFor(r: Recipient): Channel[] {
  const out: Channel[] = [];
  if (r.emailOptIn && r.email) out.push("email");
  if (r.smsOptIn && r.phone && E164.test(r.phone)) out.push("sms");
  return out;
}

/**
 * Sends one notification to one member on every channel they opted into.
 * `eventKey` identifies the event (e.g. "signup:42") so retries never double-send.
 * Never throws for provider errors: failures are recorded and returned.
 */
export async function notify(
  deps: DispatchDeps,
  kind: NotificationKind,
  recipient: Recipient,
  ctx: ShiftContext,
  eventKey: string,
): Promise<DispatchOutcome[]> {
  const log = deps.log ?? (() => {});
  const content = render(kind, recipient.name, ctx);
  const outcomes: DispatchOutcome[] = [];

  for (const channel of channelsFor(recipient)) {
    const dedupeKey = `${kind}:${eventKey}:member-${recipient.id}:${channel}`;
    const id = await deps.store.claim({
      dedupeKey,
      memberId: recipient.id,
      shiftId: ctx.shiftId,
      kind,
      channel,
    });
    if (id === null) {
      outcomes.push({ channel, status: "duplicate" });
      continue;
    }

    try {
      const result =
        channel === "email"
          ? await deps.email.send({
              to: recipient.email!,
              subject: content.subject,
              text: content.text,
              html: content.html,
              idempotencyKey: dedupeKey,
            })
          : await deps.sms.send({ to: recipient.phone!, body: content.sms });
      await deps.store.complete(id, { status: "sent", providerMessageId: result.id });
      outcomes.push({ channel, status: "sent" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const status: AttemptStatus = err instanceof ProviderNotConfiguredError ? "skipped" : "failed";
      log(`[notify] ${kind} ${channel} to member ${recipient.id} ${status}: ${message}`);
      await deps.store.complete(id, { status, error: message });
      outcomes.push({ channel, status, error: message });
    }
  }
  return outcomes;
}
