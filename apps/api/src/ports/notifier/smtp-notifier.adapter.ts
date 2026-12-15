import { createTransport } from 'nodemailer';

import {
  ChannelNotConfiguredError,
  type EmailMessage,
  type Notifier,
  NotifierError,
  NotifierTimeoutError,
} from './notifier.port.ts';

/** What the SMTP adapter is configured with. */
export interface SmtpSettings {
  /**
   * The server: `smtp://mail:1025` locally — the mail catcher —, or a
   * provider's relay with its credentials, `smtps://<user>:<key>@<host>:465`.
   * `null` when none is configured: every sending is then refused.
   */
  readonly url: string | null;
  /** The sender, `Name <address>`. A provider takes only an address of a domain verified with it. */
  readonly from: string;
}

/** How long a sending may take, by phase, in milliseconds: an outbox entry that fails waits for the next tick. */
export const SMTP_TIMEOUTS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
} as const;

/** What the adapter asks of a transport: nodemailer's, or a test's. */
export interface MailTransport {
  sendMail(mail: {
    readonly from: string;
    readonly to: string;
    readonly subject: string;
    readonly text: string;
    readonly messageId: string;
  }): Promise<unknown>;
}

/** Whether nodemailer gave up waiting: for the connection, the greeting or the socket (`ETIMEDOUT`). */
function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error as Error & { code?: unknown }).code === 'ETIMEDOUT';
}

/**
 * The e-mail channel of the `Notifier` port over SMTP (ADR-0020, point 2):
 * one adapter for every environment. Locally the mail catcher receives
 * everything and nothing leaves the machine; in the cloud the same adapter
 * is pointed at a transactional provider's SMTP relay — Resend (3 000
 * messages a month free) or Brevo (300 a day free) — once the owner buys the
 * domain a provider sends from. It opens no connection until the first
 * message, and one per message: notifications are few.
 */
export class SmtpNotifier implements Notifier {
  private transport: MailTransport | null = null;

  constructor(
    private readonly settings: SmtpSettings,
    private readonly transportOf: (url: string) => MailTransport = (url) =>
      createTransport({ url, ...SMTP_TIMEOUTS }),
  ) {}

  async sendEmail(message: EmailMessage): Promise<void> {
    const { url, from } = this.settings;
    if (url === null) throw new ChannelNotConfiguredError('e-mail', 'SMTP_URL');
    this.transport ??= this.transportOf(url);
    try {
      await this.transport.sendMail({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        messageId: message.reference,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw isTimeout(error)
        ? new NotifierTimeoutError(`The SMTP server did not answer in time: ${reason}`, {
            cause: error,
          })
        : new NotifierError(`The SMTP server did not take the message: ${reason}`, {
            cause: error,
          });
    }
  }
}
