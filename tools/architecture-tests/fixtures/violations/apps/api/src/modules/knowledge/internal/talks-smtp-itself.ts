// Breaks the rule: a module talking to the SMTP library past the Notifier port.
export { createTransport } from 'nodemailer';
