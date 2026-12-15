/**
 * The `Notifier` port (ADR-0020, point 2): the channels a notification is
 * delivered through. Only the notifications module uses it — every other
 * module writes an intent to its outbox (`.dependency-cruiser.cjs`, rule
 * `api-notifier-only-in-notifications`) —, so a notification is never sent
 * for a change that was rolled back, and never lost when a channel is down.
 *
 * Of the three channels of ADR-0020 one is here:
 *
 * - **e-mail**, through one SMTP adapter (`smtp-notifier.adapter.ts`).
 *   Locally it is the mail catcher of the compose environment. A provider is
 *   the same adapter pointed at the provider's SMTP relay, with the
 *   credentials in the address (`SMTP_URL`): no provider's SDK is needed.
 * - **push** joins with its first sender: the adapter of Firebase Cloud
 *   Messaging in S2.0-11, and the device's token in S2.0-15.
 * - **the page itself** is no channel to send through: the app and the
 *   Invitation page read the current state from the API (`NTF-4`).
 */

/** One e-mail: to whom, its subject and its plain text. */
export interface EmailMessage {
  /** One address. */
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  /**
   * What tells two sendings of one notification apart from two
   * notifications: the message's identifier, so that a receiver can drop a
   * repeat — a delivery the channel took but whose answer was lost.
   */
  readonly reference: string;
}

export interface Notifier {
  /** Hands the message to the e-mail channel; rejects with a {@link NotifierError} when it was not taken. */
  sendEmail(message: EmailMessage): Promise<void>;
}
export const NOTIFIER = Symbol('Notifier');

/** The channel did not take the message: it is down, refused it, or is not configured. */
export class NotifierError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'NotifierError';
  }
}

/** The channel did not answer in time. */
export class NotifierTimeoutError extends NotifierError {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'NotifierTimeoutError';
  }
}

/** The configuration names no server for the channel: nothing can be sent until it does. */
export class ChannelNotConfiguredError extends NotifierError {
  constructor(channel: string, variable: string) {
    super(`The ${channel} channel is not configured: ${variable} is not set.`);
    this.name = 'ChannelNotConfiguredError';
  }
}
