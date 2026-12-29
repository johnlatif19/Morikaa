const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("./db");
const { authLimiter } = require("./security");
const { config } = require("./env");
const { wrap } = require("./http");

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
    secure: true,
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

const authRequired = roleGuard(["owner", "editor"], "مالكش صلاحية");
const adminRequired = roleGuard(["owner", "editor"], "مالكش صلاحية");
const ownerRequired = roleGuard(["owner"], "التعديل ده للمالك بس");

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

router.post(
  "/oauth-provision",
  authLimiter,
  wrap(async (req, res) => {
    const accessToken = String((req.body || {}).access_token || "").trim();
    if (!accessToken) {
      return res.status(400).json({ error: "توكن غير صالح" });
    }

    const supabaseUrl = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
    const supabaseAnonKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
    if (!supabaseUrl || !supabaseAnonKey) {
      return res.status(503).json({ error: "خدمة OAuth غير مفعّلة" });
    }

    let userData = null;
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
        method: "GET",
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!response.ok) {
        return res.status(401).json({ error: "توكن غير صالح" });
      }
      userData = await response.json();
    } catch {
      return res.status(503).json({ error: "تعذر التحقق من التوكن" });
    }

    if (!userData || !userData.email) {
      return res.status(401).json({ error: "توكن غير صالح" });
    }

    const email = String(userData.email).trim().toLowerCase();
    const provider = String(
      (userData.app_metadata && userData.app_metadata.provider) || "google"
    );
    const name = String(
      (userData.user_metadata &&
        (userData.user_metadata.full_name || userData.user_metadata.name)) ||
        email.split("@")[0]
    ).slice(0, 80);

    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      const randomPassword = await bcrypt.hash(
        `oauth-${provider}-${Date.now()}-${Math.random()}`,
        10
      );
      user = await prisma.user.create({
        data: {
          email,
          name,
          password: randomPassword,
          role: "customer",
        },
      });
    }

    if (user.role !== "customer") {
      return res.status(403).json({ error: "هذا البريد غير مسموح له بالدخول هنا" });
    }

    const jwtToken = jwt.sign(
      {
        sub: user.id,
        scope: "customer",
        tv: Number(user.tokenVersion || 0),
      },
      config.jwtSecret,
      { expiresIn: config.jwtExpires }
    );

    res.cookie("customer_token", jwtToken, {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });

    res.json({
      customer: {
        id: user.id,
        name: user.name,
        phone: user.phone || null,
        email: user.email || null,
        address: user.address || null,
      },
    });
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