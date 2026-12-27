const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const { config } = require("./env");

function securityHeaders() {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        imgSrc: ["'self'", "data:", "https://res.cloudinary.com"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    crossOriginResourcePolicy: { policy: "cross-origin" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  });
}

function corsConfig() {
  const allowed = config.allowedOrigins;
  return cors((req, callback) => {
    const origin = req.headers.origin;
    if (!origin) return callback(null, { origin: false });
    let sameOrigin = false;
    try {
      sameOrigin = new URL(origin).host === req.headers.host;
    } catch {
      sameOrigin = false;
    }
    if (allowed.includes(origin) || sameOrigin) {
      return callback(null, { origin: true, credentials: true });
    }
    return callback(new Error("Not allowed by CORS"));
  });
}

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "طلبات كتير، جرب بعد شوية" },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "محاولات كتير، جرب بعد شوية" },
});

const orderLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "طلبات كتير في وقت قصير، جرب بعد شوية" },
});

const couponLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "محاولات كتير على الكوبونات، جرب بعد شوية" },
});

const resetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "طلبات كود كتير، جرب بعد ربع ساعة" },
});

const resetConfirmLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "محاولات كتير، جرب بعد ربع ساعة" },
});

function generateCsrfToken() {
  return crypto.randomBytes(32).toString("hex");
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) return false;
  return crypto.timingSafeEqual(bufferA, bufferB);
}

function csrfProtection(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const cookieToken = req.cookies?.csrf_token;
  const headerToken = req.headers["x-csrf-token"];
  if (!cookieToken || !headerToken || !safeEqual(cookieToken, headerToken)) {
    return res.status(403).json({ error: "جلسة غير صالحة، حدّث الصفحة وجرب تاني" });
  }
  return next();
}

function issueCsrfCookie(req, res, next) {
  if (!req.cookies?.csrf_token) {
    const token = generateCsrfToken();
    res.cookie("csrf_token", token, {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });
  }
  next();
}

function sanitizeString(value) {
  if (typeof value !== "string") return value;
  return value
    .replace(/[<>]/g, "")
    .replace(/javascript:/gi, "")
    .replace(/on\w+=/gi, "")
    .trim();
}

function sanitizeBody(obj) {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeBody);
  if (typeof obj === "object") {
    const out = {};
    for (const key of Object.keys(obj)) out[key] = sanitizeBody(obj[key]);
    return out;
  }
  if (typeof obj === "string") return sanitizeString(obj);
  return obj;
}

function sanitizeMiddleware(req, res, next) {
  if (req.body) req.body = sanitizeBody(req.body);
  if (req.query) req.query = sanitizeBody(req.query);
  if (req.params) req.params = sanitizeBody(req.params);
  next();
}

module.exports = {
  securityHeaders,
  corsConfig,
  apiLimiter,
  authLimiter,
  orderLimiter,
  couponLimiter,
  resetRequestLimiter,
  resetConfirmLimiter,
  csrfProtection,
  issueCsrfCookie,
  sanitizeMiddleware,
  sanitizeString,
  safeEqual,
};
