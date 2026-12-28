import { Resend } from "resend";
import type { EmailMessage, EmailProvider, SendResult } from "../types";

export class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";
  private client: Resend;

  constructor(
    apiKey: string,
    private from: string,
    private replyTo?: string,
  ) {
    this.client = new Resend(apiKey);
  }

  async send(message: EmailMessage): Promise<SendResult> {
    const { data, error } = await this.client.emails.send(
      {
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(this.replyTo ? { replyTo: this.replyTo } : {}),
      },
      message.idempotencyKey ? { idempotencyKey: message.idempotencyKey } : undefined,
    );
    if (error || !data) {
      throw new Error(`Resend: ${error?.message ?? "no response"}`);
    }
    return { id: data.id };
  }
}
