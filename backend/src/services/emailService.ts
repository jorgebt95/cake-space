import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST ?? 'smtp.gmail.com',
  port: Number(process.env.SMTP_PORT ?? 587),
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

export const emailService = {
  async send({ to, subject, body }: { to: string; subject?: string; body: string }) {
    await transporter.sendMail({
      from: process.env.SMTP_FROM,
      to,
      subject: subject ?? 'A message from us',
      text: body,
    });
  },
};
