const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { OTP_EXPIRY_MINUTES } = require('../config/constants');
const { getStudioTimeZone } = require('./booking');

const MAILJET_SEND_URL = 'https://api.mailjet.com/v3.1/send';

const generateOtp = () => crypto.randomInt(100000, 1000000).toString();

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const sendViaMailjet = async ({ to, subject, text, html, sandboxMode = false }) => {
  const apiKey = process.env.MAILJET_API_KEY || process.env['MAILJET-API-KEY'];
  const secretKey = process.env.MAILJET_SECRET_KEY || process.env['MAILJET-SECRET-KEY'];
  const fromEmail = process.env.MAILJET_FROM_EMAIL;
  const fromName = process.env.MAILJET_FROM_NAME || 'The Band Booth';

  if (!fromEmail) {
    throw new Error('MAILJET_FROM_EMAIL is required');
  }

  const credentials = Buffer.from(`${apiKey}:${secretKey}`).toString('base64');
  const payload = {
    SandboxMode: sandboxMode,
    Messages: [
      {
        From: {
          Email: fromEmail,
          Name: fromName,
        },
        To: [{ Email: to }],
        Subject: subject,
        TextPart: text,
        HTMLPart: html,
      },
    ],
  };

  const response = await fetch(MAILJET_SEND_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json();
  const messageResult = data?.Messages?.[0];

  if (!response.ok || messageResult?.Status !== 'success') {
    const errDetail =
      messageResult?.Errors?.map((e) => e.ErrorMessage).join('; ') ||
      data?.ErrorMessage ||
      `Mailjet API error (${response.status})`;
    throw new Error(errDetail);
  }

  return data;
};

const sendEmail = async ({ to, subject, text, html }) => {
  const mailjetKey = process.env.MAILJET_API_KEY || process.env['MAILJET-API-KEY'];
  const mailjetSecret = process.env.MAILJET_SECRET_KEY || process.env['MAILJET-SECRET-KEY'];
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, NODE_ENV } = process.env;

  if (mailjetKey && mailjetSecret) {
    return sendViaMailjet({ to, subject, text, html });
  }

  if (SMTP_HOST && SMTP_USER && SMTP_PASS) {
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT) || 587,
      secure: Number(SMTP_PORT) === 465,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    });

    return transporter.sendMail({
      from: SMTP_FROM || SMTP_USER,
      to,
      subject,
      text,
      html,
    });
  }

  if (NODE_ENV !== 'production') {
    console.log(`[DEV EMAIL] To: ${to} | Subject: ${subject}\n${text}`);
    return { devLogged: true };
  }

  throw new Error('Email provider configuration is missing');
};

const sendOtpEmail = async ({ to, otp }) => {
  const subject = 'Your Band Booth Verification OTP';
  const text = `Your verification OTP is ${otp}. It is valid for ${OTP_EXPIRY_MINUTES} minutes.`;
  const html = `<p>Your verification OTP is <strong>${otp}</strong>.</p><p>It is valid for ${OTP_EXPIRY_MINUTES} minutes.</p>`;

  return sendEmail({ to, subject, text, html });
};

const sendForgotPasswordOtpEmail = async ({ to, otp }) => {
  const subject = 'Reset Your Band Booth Password — OTP';
  const text = `Your password reset OTP is ${otp}. It is valid for ${OTP_EXPIRY_MINUTES} minutes. If you did not request this, please ignore this email.`;
  const html = `
    <div style="font-family: Arial, sans-serif; color: #18181b; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e4e4e7; border-radius: 10px;">
      <h2 style="margin: 0 0 12px; color: #18181b;">Password Reset Request</h2>
      <p style="margin: 0 0 16px; color: #3f3f46; line-height: 1.5;">
        Use the verification code below to reset your Band Booth account password. This code is valid for <strong>${OTP_EXPIRY_MINUTES} minutes</strong>.
      </p>
      <div style="background: #f4f4f5; border-radius: 8px; padding: 14px 20px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #18181b; margin: 16px 0;">
        ${escapeHtml(otp)}
      </div>
      <p style="margin: 16px 0 0; font-size: 13px; color: #71717a;">
        If you did not request a password reset, you can safely ignore this email.
      </p>
    </div>
  `;

  return sendEmail({ to, subject, text, html });
};

const formatStudioDateTime = (dateInput = new Date()) => {
  const tz = getStudioTimeZone();
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: tz,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(dateInput));
};

const buildContactEmailTemplate = ({ id, name, email, phone, message, createdAt }) => {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safePhone = phone ? escapeHtml(phone) : 'Not provided';
  const safeMessageHtml = escapeHtml(message).replace(/\r?\n/g, '<br />');
  const submittedDisplay = escapeHtml(`${formatStudioDateTime(createdAt)} (${getStudioTimeZone()})`);
  const mailtoHref = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(
    `Re: Your enquiry at The Band Booth`
  )}`;

  const subject = `New Contact Enquiry from ${name} — The Band Booth`;
  const text = [
    'New Contact Form Submission — The Band Booth',
    `Enquiry ID: #${id}`,
    `Name: ${name}`,
    `Email: ${email}`,
    `Phone: ${phone || 'Not provided'}`,
    `Submitted: ${formatStudioDateTime(createdAt)} (${getStudioTimeZone()})`,
    '',
    'Message:',
    message,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#231f20;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f6f8;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#231f20 0%,#12252b 100%);padding:28px 32px;border-bottom:4px solid #2A9AEE;">
              <p style="margin:0 0 6px 0;font-size:11px;letter-spacing:1.8px;text-transform:uppercase;color:#38bdf8;font-weight:700;">
                The Band Booth &bull; Admin Notification
              </p>
              <h1 style="margin:0;font-size:22px;line-height:1.3;color:#ffffff;font-weight:700;">
                New Contact Form Enquiry (#${escapeHtml(id)})
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#475569;">
                Someone just submitted the contact form on <strong>The Band Booth</strong>. Here are the details:
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin-bottom:22px;">
                <tr>
                  <td style="padding:14px 18px;border-bottom:1px solid #e2e8f0;width:130px;font-size:12px;text-transform:uppercase;letter-spacing:0.6px;color:#64748b;font-weight:700;">Name</td>
                  <td style="padding:14px 18px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0f172a;font-weight:600;">${safeName}</td>
                </tr>
                <tr>
                  <td style="padding:14px 18px;border-bottom:1px solid #e2e8f0;width:130px;font-size:12px;text-transform:uppercase;letter-spacing:0.6px;color:#64748b;font-weight:700;">Email</td>
                  <td style="padding:14px 18px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0284c7;">
                    <a href="mailto:${safeEmail}" style="color:#0284c7;text-decoration:none;font-weight:600;">${safeEmail}</a>
                  </td>
                </tr>
                <tr>
                  <td style="padding:14px 18px;border-bottom:1px solid #e2e8f0;width:130px;font-size:12px;text-transform:uppercase;letter-spacing:0.6px;color:#64748b;font-weight:700;">Phone</td>
                  <td style="padding:14px 18px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0f172a;">${safePhone}</td>
                </tr>
                <tr>
                  <td style="padding:14px 18px;width:130px;font-size:12px;text-transform:uppercase;letter-spacing:0.6px;color:#64748b;font-weight:700;">Received</td>
                  <td style="padding:14px 18px;font-size:13px;color:#475569;">${submittedDisplay}</td>
                </tr>
              </table>

              <p style="margin:0 0 8px 0;font-size:12px;text-transform:uppercase;letter-spacing:0.8px;color:#64748b;font-weight:700;">
                Message
              </p>
              <div style="background-color:#ffffff;border:1px solid #e2e8f0;border-left:4px solid #2A9AEE;border-radius:8px;padding:16px 18px;font-size:14px;line-height:1.65;color:#1e293b;margin-bottom:24px;">
                ${safeMessageHtml}
              </div>

              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="border-radius:8px;background-color:#2A9AEE;">
                    <a href="${mailtoHref}" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">
                      Reply to ${safeName}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;padding:16px 32px;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8;text-align:center;">
              The Band Booth &bull; 36 Hutton Street, Dandenong VIC 3175
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
};

module.exports = {
  generateOtp,
  sendEmail,
  sendOtpEmail,
  sendForgotPasswordOtpEmail,
  sendViaMailjet,
  buildContactEmailTemplate,
};
