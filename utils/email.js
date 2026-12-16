const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { OTP_EXPIRY_MINUTES } = require('../config/constants');

const MAILJET_SEND_URL = 'https://api.mailjet.com/v3.1/send';

const generateOtp = () => crypto.randomInt(100000, 1000000).toString();

const sendViaMailjet = async ({ to, subject, text, html, sandboxMode = false }) => {
  const apiKey = process.env.MAILJET_API_KEY || process.env['MAILJET-API-KEY'];
  const secretKey = process.env.MAILJET_SECRET_KEY || process.env['MAILJET-SECRET-KEY'];
  const fromEmail = process.env.MAILJET_FROM_EMAIL;
  const fromName = process.env.MAILJET_FROM_NAME || 'Band Booth';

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
        To: [
          {
            Email: to,
          },
        ],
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

const sendOtpEmail = async ({ to, otp }) => {
  const mailjetKey = process.env.MAILJET_API_KEY || process.env['MAILJET-API-KEY'];
  const mailjetSecret = process.env.MAILJET_SECRET_KEY || process.env['MAILJET-SECRET-KEY'];
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, NODE_ENV } = process.env;

  const subject = 'Your Band Booth Verification OTP';
  const text = `Your verification OTP is ${otp}. It is valid for ${OTP_EXPIRY_MINUTES} minutes.`;
  const html = `<p>Your verification OTP is <strong>${otp}</strong>.</p><p>It is valid for ${OTP_EXPIRY_MINUTES} minutes.</p>`;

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

    await transporter.sendMail({
      from: SMTP_FROM || SMTP_USER,
      to,
      subject,
      text,
      html,
    });
    return;
  }

  if (NODE_ENV !== 'production') {
    console.log(`[DEV EMAIL] To: ${to} | Subject: ${subject} | OTP: ${otp} (valid for ${OTP_EXPIRY_MINUTES} minutes)`);
    return;
  }

  throw new Error('Email provider configuration is missing');
};

module.exports = {
  generateOtp,
  sendOtpEmail,
  sendViaMailjet,
};
