import twilio from "twilio";
import type { SendResult, SmsMessage, SmsProvider } from "../types";

/**
 * Sends SMS through Twilio. Prefer a Messaging Service SID (MG...) with your
 * registered 10DLC number in its sender pool; a plain From number also works.
 * Twilio handles STOP/HELP replies automatically for Messaging Services.
 */
export class TwilioSmsProvider implements SmsProvider {
  readonly name = "twilio";
  private client: ReturnType<typeof twilio>;

  constructor(
    accountSid: string,
    authToken: string,
    private sender: { messagingServiceSid: string } | { from: string },
  ) {
    this.client = twilio(accountSid, authToken);
  }

  async send(message: SmsMessage): Promise<SendResult> {
    const msg = await this.client.messages.create({
      to: message.to,
      body: message.body,
      ...this.sender,
    });
    return { id: msg.sid };
  }
}
