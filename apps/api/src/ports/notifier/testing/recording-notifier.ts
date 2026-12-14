import type { EmailMessage, Notifier } from '../notifier.port.ts';

/** A `Notifier` that keeps every message it is handed, in order, and sends nothing. */
export class RecordingNotifier implements Notifier {
  readonly emails: EmailMessage[] = [];

  sendEmail(message: EmailMessage): Promise<void> {
    this.emails.push(message);
    return Promise.resolve();
  }
}
