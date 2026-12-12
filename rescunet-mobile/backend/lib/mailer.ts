import nodemailer, { type Transporter } from 'nodemailer';
import { ConfigError } from './security';

// Gmail SMTP with an App Password. MAILER_DRY_RUN=1 logs emails instead (local tests).
let transport: Transporter | null = null;

function getTransport(): Transporter {
  if (transport) return transport;
  if (process.env.MAILER_DRY_RUN === '1') return (transport = nodemailer.createTransport({ jsonTransport: true }));
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new ConfigError('GMAIL_USER and GMAIL_APP_PASSWORD must be set to send email.');
  transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass: pass.replace(/\s+/g, '') },
  });
  return transport;
}

export async function sendOtpEmail(to: string, code: string, purpose: 'signup' | 'reset' = 'signup'): Promise<void> {
  const from = `"RescuNet Alerts" <${process.env.GMAIL_USER || 'rescunet.alerts@gmail.com'}>`;
  const reset = purpose === 'reset';
  const heading = reset ? 'Reset your Security PIN' : 'Verify your email';
  const intro = reset
    ? 'Someone asked to reset the Security PIN of your RescuNet profile. Enter this code in the app to choose a new PIN.'
    : 'Enter this code in the RescuNet app to finish setting up your owner profile.';
  const info = await getTransport().sendMail({
    from,
    to,
    subject: reset ? `${code} is your RescuNet PIN reset code` : `${code} is your RescuNet verification code`,
    text: `${intro} Your code is ${code}. It expires in 10 minutes. If you did not request it, you can ignore this email; your PIN stays the same.`,
    html: `
      <div style="font-family: sans-serif; text-align: center; padding: 40px; background-color: #f8fafc;">
        <div style="background-color: white; padding: 30px; border-radius: 24px; border: 1px solid #e2e8f0; max-width: 400px; margin: auto;">
          <h1 style="color: #1e293b; font-size: 22px;">${heading}</h1>
          <p style="color: #64748b; font-size: 14px;">${intro}</p>
          <p style="font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #2563eb; margin: 24px 0;">${code}</p>
          <p style="color: #94a3b8; font-size: 12px;">The code expires in 10 minutes. If you did not request it, you can ignore this email.</p>
        </div>
      </div>`,
  });
  if (process.env.MAILER_DRY_RUN === '1') console.log('[mailer dry run]', (info as { message?: unknown }).message);
}
