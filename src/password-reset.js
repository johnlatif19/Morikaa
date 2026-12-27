const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const validator = require("validator");
const prisma = require("./db");
const { config } = require("./env");
const { wrap } = require("./http");
const { resetRequestLimiter, resetConfirmLimiter } = require("./security");
const { sendEmail, resetCodeEmail } = require("./email");
const auth = require("./auth");

const router = express.Router();

const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000;
const HOURLY_REQUEST_LIMIT = 5;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const GENERIC_SENT = "لو البريد ده مسجل عندنا، هيوصلك كود من ٦ أرقام على الإيميل خلال دقيقة.";
const GENERIC_CODE_ERROR = "الكود غلط أو انتهت صلاحيته، اطلب كود جديد";
const LOCKED_CODE_ERROR = "محاولات كتير على الكود ده، اطلب كود جديد";
const NOT_CONFIGURED =
  "خدمة إرسال الكود مش متظبطة على السيرفر: لازم SMTP_HOST و SMTP_PORT و EMAIL_FROM، ولو السيرفر بيطلب تسجيل دخول ضيف SMTP_USER و SMTP_PASS";

const dummyHash = bcrypt.hashSync("morikaa-dummy-code", 10);

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function generateCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

router.post(
  "/reset/request",
  resetRequestLimiter,
  wrap(async (req, res) => {
    const email = normalizeEmail((req.body || {}).email);
    if (!validator.isEmail(email)) {
      return res.status(400).json({ error: "البريد الإلكتروني غير صحيح" });
    }
    if (!config.smtpEnabled) {
      console.error("[reset] SMTP_HOST, SMTP_PORT or EMAIL_FROM is missing");
      return res.status(503).json({ error: NOT_CONFIGURED });
    }
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      await sleep(150);
      return res.json({ ok: true, message: GENERIC_SENT });
    }
    const now = Date.now();
    const recent = await prisma.passwordReset.findFirst({
      where: { userId: user.id, createdAt: { gte: new Date(now - RESEND_COOLDOWN_MS) } },
      orderBy: { createdAt: "desc" },
    });
    if (recent) return res.json({ ok: true, message: GENERIC_SENT });
    const hourly = await prisma.passwordReset.count({
      where: { userId: user.id, createdAt: { gte: new Date(now - 60 * 60 * 1000) } },
    });
    if (hourly >= HOURLY_REQUEST_LIMIT) {
      console.warn("[reset] hourly request limit reached for a user");
      return res.json({ ok: true, message: GENERIC_SENT });
    }

    const code = generateCode();
    const codeHash = await bcrypt.hash(code, 10);
    const expiresAt = new Date(now + CODE_TTL_MINUTES * 60 * 1000);
    const record = await prisma.$transaction(async (tx) => {
      await tx.passwordReset.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date(now) },
      });
      return tx.passwordReset.create({
        data: {
          userId: user.id,
          codeHash,
          expiresAt,
          ip: String(req.ip || "").slice(0, 60) || null,
        },
      });
    });

    const mail = resetCodeEmail({ code, minutes: CODE_TTL_MINUTES, name: user.name });
    try {
      await sendEmail({ to: user.email, subject: mail.subject, html: mail.html, text: mail.text });
    } catch (err) {
      console.error("[reset] send failed", err.code || "", err.message);
      await prisma.passwordReset.delete({ where: { id: record.id } }).catch(() => {});
      const notReady = err.code === "EMAIL_NOT_CONFIGURED";
      return res.status(503).json({
        error: notReady ? NOT_CONFIGURED : "مقدرناش نبعت الكود دلوقتي، جرب تاني بعد شوية",
      });
    }
    return res.json({ ok: true, message: GENERIC_SENT });
  })
);

router.post(
  "/reset/confirm",
  resetConfirmLimiter,
  wrap(async (req, res) => {
    const body = req.body || {};
    const email = normalizeEmail(body.email);
    const code = String(body.code || "").trim();
    const password = String(body.password || "");
    if (!validator.isEmail(email)) {
      return res.status(400).json({ error: "البريد الإلكتروني غير صحيح" });
    }
    if (!/^[0-9]{6}$/.test(code)) {
      return res.status(400).json({ error: GENERIC_CODE_ERROR });
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: "كلمة المرور الجديدة لازم ٨ حروف على الأقل" });
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: "كلمة المرور طويلة أوي، خليها أقل من ١٢٨ حرف" });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      await bcrypt.compare(code, dummyHash);
      return res.status(400).json({ error: GENERIC_CODE_ERROR });
    }

    const record = await prisma.passwordReset.findFirst({
      where: { userId: user.id, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!record) {
      await bcrypt.compare(code, dummyHash);
      return res.status(400).json({ error: GENERIC_CODE_ERROR });
    }
    if (record.attempts >= MAX_ATTEMPTS) {
      return res.status(429).json({ error: LOCKED_CODE_ERROR });
    }

    const matches = await bcrypt.compare(code, record.codeHash);
    if (!matches) {
      const attempts = record.attempts + 1;
      const locked = attempts >= MAX_ATTEMPTS;
      await prisma.passwordReset.update({
        where: { id: record.id },
        data: locked ? { attempts, usedAt: new Date() } : { attempts },
      });
      if (locked) {
        console.warn("[reset] code locked out after too many attempts");
        return res.status(429).json({ error: LOCKED_CODE_ERROR });
      }
      return res.status(400).json({ error: GENERIC_CODE_ERROR });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const updated = await prisma.$transaction(async (tx) => {
      const fresh = await tx.user.update({
        where: { id: user.id },
        data: { password: passwordHash, tokenVersion: { increment: 1 } },
      });
      await tx.passwordReset.update({ where: { id: record.id }, data: { usedAt: new Date() } });
      await tx.passwordReset.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      return fresh;
    });

    const current = auth.verifyToken(req.cookies?.auth_token);
    if (current && current.sub === user.id) {
      auth.setAuthCookie(res, auth.signToken(updated));
    }

    return res.json({ ok: true, message: "تم تغيير كلمة المرور، تقدر تدخل بيها دلوقتي" });
  })
);

module.exports = { router, CODE_TTL_MINUTES, MAX_ATTEMPTS };
