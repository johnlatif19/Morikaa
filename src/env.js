const REQUIRED = ["DATABASE_URL", "JWT_SECRET", "COOKIE_SECRET"];
const CLOUDINARY_KEYS = [
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
];
const SMTP_KEYS = ["SMTP_HOST", "SMTP_PORT", "EMAIL_FROM"];
const SMTP_AUTH_KEYS = ["SMTP_USER", "SMTP_PASS"];
// New-order notifications. All optional: a missing key just turns that channel off.
const NOTIFY_KEYS = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "EMAIL_NOTFICATION"];
// Web push to the customer's device. Both VAPID keys turn it on.
const PUSH_KEYS = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"];
const DEFAULT_PUSH_SUBJECT = "mailto:noreply@morikaa.vercel.app";

function fail(message) {
  const err = new Error(message);
  err.code = "ENV_INVALID";
  throw err;
}

function present(key) {
  return Boolean(String(process.env[key] || "").trim());
}

function readConfig() {
  const missing = REQUIRED.filter((key) => !present(key));
  if (missing.length > 0) {
    fail(`Missing required environment variables: ${missing.join(", ")}`);
  }
  if (String(process.env.JWT_SECRET).length < 32) {
    fail("JWT_SECRET must be at least 32 characters long");
  }
  if (String(process.env.COOKIE_SECRET).length < 16) {
    fail("COOKIE_SECRET must be at least 16 characters long");
  }
  const cloudinaryKeys = CLOUDINARY_KEYS.filter(present);
  if (cloudinaryKeys.length > 0 && cloudinaryKeys.length < CLOUDINARY_KEYS.length) {
    fail(`Set all of ${CLOUDINARY_KEYS.join(", ")} or none of them`);
  }
  const smtpKeys = SMTP_KEYS.filter(present);
  if (smtpKeys.length > 0 && smtpKeys.length < SMTP_KEYS.length) {
    fail(`Set all of ${SMTP_KEYS.join(", ")} or none of them`);
  }
  const smtpAuthKeys = SMTP_AUTH_KEYS.filter(present);
  if (smtpAuthKeys.length > 0 && smtpAuthKeys.length < SMTP_AUTH_KEYS.length) {
    fail("Set both SMTP_USER and SMTP_PASS or neither of them");
  }
  const smtpEnabled = smtpKeys.length === SMTP_KEYS.length;
  let smtpPort = 0;
  let smtpSecure = false;
  if (smtpEnabled) {
    smtpPort = Number(process.env.SMTP_PORT);
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
      fail("SMTP_PORT must be a whole number between 1 and 65535");
    }
    const secureRaw = String(process.env.SMTP_SECURE || "").trim().toLowerCase();
    if (secureRaw && secureRaw !== "true" && secureRaw !== "false") {
      fail("SMTP_SECURE must be true or false");
    }
    smtpSecure = secureRaw ? secureRaw === "true" : smtpPort === 465;
  }
  const notifyKeys = NOTIFY_KEYS.filter(present);
  if (notifyKeys.length > 0 && notifyKeys.length < NOTIFY_KEYS.length) {
    console.warn(
      `[env] Optional notification variables partly set (${notifyKeys.join(", ")}). Missing ones are skipped.`
    );
  }
  const pushKeys = PUSH_KEYS.filter(present);
  const pushEnabled = pushKeys.length === PUSH_KEYS.length;
  if (pushKeys.length > 0 && !pushEnabled) {
    console.warn(
      `[env] Web push needs both ${PUSH_KEYS.join(" and ")}. Push stays off.`
    );
  }
  return {
    jwtSecret: String(process.env.JWT_SECRET),
    cookieSecret: String(process.env.COOKIE_SECRET),
    jwtExpires: process.env.JWT_EXPIRES || "7d",
    cloudinaryEnabled: cloudinaryKeys.length === CLOUDINARY_KEYS.length,
    smtpEnabled,
    smtpHost: String(process.env.SMTP_HOST || "").trim(),
    smtpPort,
    smtpSecure,
    smtpUser: String(process.env.SMTP_USER || "").trim(),
    smtpPass: String(process.env.SMTP_PASS || ""),
    emailFrom: String(process.env.EMAIL_FROM || "").trim(),
    telegramBotToken: String(process.env.TELEGRAM_BOT_TOKEN || "").trim(),
    telegramChatId: String(process.env.TELEGRAM_CHAT_ID || "").trim(),
    emailNotification: String(process.env.EMAIL_NOTFICATION || "").trim(),
    pushEnabled,
    pushPublicKey: String(process.env.VAPID_PUBLIC_KEY || "").trim(),
    pushPrivateKey: String(process.env.VAPID_PRIVATE_KEY || "").trim(),
    pushSubject: String(process.env.VAPID_SUBJECT || "").trim() || DEFAULT_PUSH_SUBJECT,
    optionalKeys: NOTIFY_KEYS.slice(),
    allowedOrigins: String(process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  };
}

const config = readConfig();

module.exports = { config, readConfig };
