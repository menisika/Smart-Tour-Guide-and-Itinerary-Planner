import { describe, expect, it } from 'vitest';

import {
  ChannelNotConfiguredError,
  type EmailMessage,
  NotifierError,
  NotifierTimeoutError,
} from './notifier.port.ts';
import { type MailTransport, SmtpNotifier } from './smtp-notifier.adapter.ts';

const message: EmailMessage = {
  to: 'administrators@promenade.test',
  subject: 'Run 7 of the base is held',
  text: 'Nothing of it was applied.\n',
  reference: '<notification-7@promenade.invalid>',
};

class StubTransport implements MailTransport {
  readonly sent: Parameters<MailTransport['sendMail']>[0][] = [];
  failure: Error | null = null;

  sendMail(mail: Parameters<MailTransport['sendMail']>[0]): Promise<unknown> {
    this.sent.push(mail);
    return this.failure === null ? Promise.resolve({}) : Promise.reject(this.failure);
  }
}

describe('the e-mail channel over SMTP', () => {
  it('sends the message from the configured sender, its reference as its identifier', async () => {
    const transport = new StubTransport();
    const urls: string[] = [];
    const notifier = new SmtpNotifier(
      { url: 'smtp://mail:1025', from: 'Promenade <notifications@promenade.test>' },
      (url) => {
        urls.push(url);
        return transport;
      },
    );

    await notifier.sendEmail(message);
    await notifier.sendEmail({ ...message, reference: '<notification-8@promenade.invalid>' });

    expect(transport.sent).toEqual([
      {
        from: 'Promenade <notifications@promenade.test>',
        to: 'administrators@promenade.test',
        subject: 'Run 7 of the base is held',
        text: 'Nothing of it was applied.\n',
        messageId: '<notification-7@promenade.invalid>',
      },
      expect.objectContaining({ messageId: '<notification-8@promenade.invalid>' }),
    ]);
    // The transport is made at the first message, once.
    expect(urls).toEqual(['smtp://mail:1025']);
  });

  it('opens nothing until the first message', () => {
    let made = 0;
    new SmtpNotifier({ url: 'smtp://mail:1025', from: 'a@b.test' }, () => {
      made += 1;
      return new StubTransport();
    });

    expect(made).toBe(0);
  });

  it('refuses every message while no server is configured, and makes no transport', async () => {
    let made = 0;
    const notifier = new SmtpNotifier({ url: null, from: 'a@b.test' }, () => {
      made += 1;
      return new StubTransport();
    });

    await expect(notifier.sendEmail(message)).rejects.toBeInstanceOf(ChannelNotConfiguredError);
    await expect(notifier.sendEmail(message)).rejects.toThrow(/SMTP_URL/);
    expect(made).toBe(0);
  });

  it('says a refusal and a server that never answered apart', async () => {
    const transport = new StubTransport();
    const notifier = new SmtpNotifier(
      { url: 'smtp://mail:1025', from: 'a@b.test' },
      () => transport,
    );

    transport.failure = Object.assign(new Error('550 mailbox unavailable'), { code: 'EENVELOPE' });
    const refused = notifier.sendEmail(message);
    await expect(refused).rejects.toBeInstanceOf(NotifierError);
    await expect(refused).rejects.not.toBeInstanceOf(NotifierTimeoutError);
    await expect(refused).rejects.toThrow(/550 mailbox unavailable/);

    transport.failure = Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' });
    await expect(notifier.sendEmail(message)).rejects.toBeInstanceOf(NotifierTimeoutError);
  });

  it('builds a real nodemailer transport from the address, with time limits, connecting to nothing', async () => {
    // Nothing listens on port 1 of the loopback: the connection is refused at once.
    const notifier = new SmtpNotifier({ url: 'smtp://127.0.0.1:1', from: 'a@b.test' });

    await expect(notifier.sendEmail(message)).rejects.toBeInstanceOf(NotifierError);
  });
});
