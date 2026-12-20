import nodemailer, { Transporter } from 'nodemailer';
import { env } from '../config/env';

export interface Mail {
  to: string;
  subject: string;
  html: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

class SmtpMailer implements Mailer {
  private t: Transporter;
  constructor() {
    this.t = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
    });
  }
  async send(mail: Mail) {
    await this.t.sendMail({ from: env.smtp.from, ...mail });
  }
}

class ConsoleMailer implements Mailer {
  sent: Mail[] = [];
  async send(mail: Mail) {
    this.sent.push(mail);
    if (!env.isTest) console.log(`[mail] to=${mail.to} subject="${mail.subject}"`);
  }
}

let mailer: Mailer = env.smtp.host ? new SmtpMailer() : new ConsoleMailer();
export const getMailer = () => mailer;
export const setMailer = (m: Mailer) => {
  mailer = m;
};
