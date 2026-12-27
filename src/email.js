const nodemailer = require("nodemailer");
const { config } = require("./env");

let transporter = null;

function parseSender(value) {
  const raw = String(value || "").trim();
  const angle = raw.match(/^(.*)<([^<>]+)>$/);
  if (angle) {
    const name = angle[1].trim().replace(/^"(.*)"$/, "$1").trim();
    return name ? { name, email: angle[2].trim() } : { email: angle[2].trim() };
  }
  return { email: raw };
}

function isValidAddress(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
}

function configError(message) {
  const err = new Error(message);
  err.code = "EMAIL_NOT_CONFIGURED";
  err.statusCode = 503;
  return err;
}

function resolveSender() {
  if (!config.smtpEnabled) {
    throw configError(
      "خدمة إرسال الإيميلات مش متظبطة على السيرفر: لازم SMTP_HOST و SMTP_PORT و EMAIL_FROM، ولو السيرفر بيطلب تسجيل دخول ضيف SMTP_USER و SMTP_PASS"
    );
  }
  const sender = parseSender(config.emailFrom);
  if (!isValidAddress(sender.email)) {
    throw configError("EMAIL_FROM مش إيميل صحيح، اكتبه بالشكل Morikaa <name@example.com>");
  }
  return sender;
}

function getTransporter() {
  if (transporter) return transporter;
  const port = Number(config.smtpPort);
  const options = {
    host: config.smtpHost,
    port,
    secure: config.smtpSecure,
    requireTLS: !config.smtpSecure && port === 587,
    tls: { minVersion: "TLSv1.2" },
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: 8000,
  };
  if (config.smtpUser && config.smtpPass) {
    options.auth = { user: config.smtpUser, pass: config.smtpPass };
  }
  transporter = nodemailer.createTransport(options);
  return transporter;
}

async function sendEmail({ to, subject, html, text }) {
  const sender = resolveSender();
  if (!isValidAddress(to)) {
    const err = new Error("عنوان المستلم غير صحيح");
    err.code = "EMAIL_RECIPIENT_INVALID";
    err.statusCode = 400;
    throw err;
  }
  const from = sender.name
    ? { name: sender.name, address: sender.email }
    : { address: sender.email };
  try {
    const info = await getTransporter().sendMail({ from, to, subject, html, text });
    return {
      messageId: info && info.messageId ? String(info.messageId) : null,
      accepted: info && Array.isArray(info.accepted) ? info.accepted : [],
    };
  } catch (cause) {
    const reason = (cause && (cause.code || cause.responseCode || cause.command)) || "unknown";
    const err = new Error(`تعذر إرسال الإيميل عبر SMTP (${reason})`);
    err.code = "EMAIL_SEND_FAILED";
    err.smtpCode = reason;
    err.cause = cause;
    throw err;
  }
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resetCodeEmail({ code, minutes, name }) {
  const safeName = escapeHtml(name || "");
  const safeCode = escapeHtml(code);
  const subject = `كود استعادة كلمة المرور — Morikaa (${code})`;
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#FBF3E4;font-family:'Cairo',Tahoma,Arial,sans-serif;color:#2a1a1d;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e6d5b8;border-radius:12px;padding:28px;text-align:center;">
    <h1 style="margin:0 0 4px;color:#6B1F2A;font-size:24px;">Morikaa</h1>
    <p style="margin:0 0 20px;color:#7a5c62;font-size:13px;">أكل بيتي بطعم تحفة</p>
    <p style="margin:0 0 8px;font-size:15px;">أهلاً بيك${safeName ? ` <bdi>${safeName}</bdi>` : ""}</p>
    <p style="margin:0 0 16px;font-size:15px;">ده كود استعادة كلمة المرور بتاعك:</p>
    <div style="display:inline-block;background:#FBF3E4;border:1px solid #e6d5b8;border-radius:12px;padding:14px 24px;font-size:32px;font-weight:700;letter-spacing:10px;color:#6B1F2A;direction:ltr;">${safeCode}</div>
    <p style="margin:18px 0 0;font-size:13px;color:#7a5c62;">الكود صالح ${escapeHtml(minutes)} دقايق، وبيتستخدم مرة واحدة بس.</p>
    <p style="margin:8px 0 0;font-size:13px;color:#7a5c62;">لو مش إنت اللي طلبت الكود، تجاهل الرسالة وكلمة المرور هتفضل زي ما هي.</p>
  </div>
</body>
</html>`;
  const text = [
    `كود استعادة كلمة المرور بتاع Morikaa: ${code}`,
    `الكود صالح ${minutes} دقايق وبيتستخدم مرة واحدة.`,
    "لو مش إنت اللي طلبت الكود، تجاهل الرسالة.",
  ].join("\n");
  return { subject, html, text };
}

module.exports = { sendEmail, resetCodeEmail, parseSender, isValidAddress };
