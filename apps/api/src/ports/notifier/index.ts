/** What the notifications module uses to deliver: the port, never the SMTP library. */
export { NotifierModule } from './notifier.module.ts';
export {
  ChannelNotConfiguredError,
  NOTIFIER,
  NotifierError,
  NotifierTimeoutError,
  type EmailMessage,
  type Notifier,
} from './notifier.port.ts';
