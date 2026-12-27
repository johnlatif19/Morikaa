const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const validator = require("validator");
const prisma = require("./db");
const { authLimiter } = require("./security");
const { config } = require("./env");
const { wrap } = require("./http");
const { normalizePhone } = require("./phone");

const router = express.Router();

const JWT_SECRET = config.jwtSecret;
const JWT_EXPIRES = config.jwtExpires;

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email,
      tv: Number(user.tokenVersion || 0),
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES }
  );
}

function setAuthCookie(res, token) {
  res.cookie("auth_token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  });
}

function clearAuthCookie(res) {
  res.clearCookie("auth_token", { path: "/" });
}

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

async function readSession(req) {
  const token = req.cookies?.auth_token;
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload || !payload.sub) return null;
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { id: true, email: true, name: true, role: true, tokenVersion: true },
  });
  if (!user) return null;
  if (Number(payload.tv || 0) !== Number(user.tokenVersion || 0)) return null;
  return { payload, user };
}

function roleGuard(roles, forbiddenMessage) {
  return wrap(async (req, res, next) => {
    const session = await readSession(req);
    if (!session) return res.status(401).json({ error: "لازم تسجل دخول الأول" });
    if (!roles.includes(session.user.role)) {
      return res.status(403).json({ error: forbiddenMessage });
    }
    req.user = {
      sub: session.user.id,
      role: session.user.role,
      email: session.user.email,
      name: session.user.name,
    };
    req.sessionUser = session.user;
    return next();
  });
}

const authRequired = roleGuard(["owner", "editor", "customer"], "مالكش صلاحية");

const adminRequired = roleGuard(["owner", "editor"], "مالكش صلاحية");

const ownerRequired = roleGuard(["owner"], "التعديل ده للمالك بس");

router.post(
  "/register",
  authLimiter,
  wrap(async (req, res) => {
    const { email, password, name, phone } = req.body || {};
    if (!email || !password || !name) {
      return res.status(400).json({ error: "لازم تدخل الاسم والبريد وكلمة المرور" });
    }
    if (!validator.isEmail(String(email))) {
      return res.status(400).json({ error: "البريد الإلكتروني غير صحيح" });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: "كلمة المرور لازم 6 حروف على الأقل" });
    }
    let normalizedPhone = null;
    if (phone) {
      normalizedPhone = normalizePhone(phone);
      if (!normalizedPhone) {
        return res.status(400).json({ error: "رقم الهاتف غير صحيح" });
      }
    }
    const exists = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase() },
    });
    if (exists) return res.status(409).json({ error: "البريد ده مسجل بالفعل" });
    const hash = await bcrypt.hash(String(password), 10);
    const user = await prisma.user.create({
      data: {
        email: String(email).toLowerCase(),
        password: hash,
        name: String(name),
        phone: normalizedPhone,
        role: "customer",
      },
    });
    setAuthCookie(res, signToken(user));
    res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  })
);

router.post(
  "/login",
  authLimiter,
  wrap(async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "لازم تدخل البريد وكلمة المرور" });
    }
    const user = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase() },
    });
    if (!user) return res.status(401).json({ error: "البريد أو كلمة المرور غلط" });
    const ok = await bcrypt.compare(String(password), user.password);
    if (!ok) return res.status(401).json({ error: "البريد أو كلمة المرور غلط" });
    setAuthCookie(res, signToken(user));
    res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  })
);

router.post(
  "/admin/login",
  authLimiter,
  wrap(async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "لازم تدخل البريد وكلمة المرور" });
    }
    const user = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase() },
    });
    if (!user || (user.role !== "owner" && user.role !== "editor")) {
      return res.status(401).json({ error: "البريد أو كلمة المرور غلط" });
    }
    const ok = await bcrypt.compare(String(password), user.password);
    if (!ok) return res.status(401).json({ error: "البريد أو كلمة المرور غلط" });
    setAuthCookie(res, signToken(user));
    res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  })
);

router.post(
  "/password",
  authRequired,
  authLimiter,
  wrap(async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "لازم تكتب كلمة المرور الحالية والجديدة" });
    }
    if (String(newPassword).length < 8) {
      return res.status(400).json({ error: "كلمة المرور الجديدة لازم 8 حروف على الأقل" });
    }
    const user = await prisma.user.findUnique({ where: { id: req.user.sub } });
    if (!user) return res.status(404).json({ error: "المستخدم غير موجود" });
    const ok = await bcrypt.compare(String(currentPassword), user.password);
    if (!ok) return res.status(401).json({ error: "كلمة المرور الحالية غلط" });
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        password: await bcrypt.hash(String(newPassword), 10),
        tokenVersion: { increment: 1 },
      },
    });
    setAuthCookie(res, signToken(updated));
    res.json({ ok: true });
  })
);

router.post("/logout", (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get(
  "/me",
  authRequired,
  wrap(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user.sub },
      select: { id: true, email: true, name: true, phone: true, role: true },
    });
    if (!user) return res.status(404).json({ error: "المستخدم غير موجود" });
    res.json({ user });
  })
);

module.exports = {
  router,
  authRequired,
  adminRequired,
  ownerRequired,
  readSession,
  signToken,
  setAuthCookie,
  clearAuthCookie,
  verifyToken,
};
