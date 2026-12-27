const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const validator = require("validator");
const prisma = require("./db");
const { authLimiter } = require("./security");

const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const JWT_EXPIRES = process.env.JWT_EXPIRES || "7d";

function signToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, email: user.email },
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

function authRequired(req, res, next) {
  const token = req.cookies?.auth_token;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: "Unauthorized" });
  req.user = payload;
  next();
}

function adminRequired(req, res, next) {
  const token = req.cookies?.auth_token;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: "Unauthorized" });
  if (payload.role !== "owner" && payload.role !== "editor") {
    return res.status(403).json({ error: "Forbidden" });
  }
  req.user = payload;
  next();
}

function ownerRequired(req, res, next) {
  const token = req.cookies?.auth_token;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: "Unauthorized" });
  if (payload.role !== "owner") {
    return res.status(403).json({ error: "Forbidden" });
  }
  req.user = payload;
  next();
}

router.post("/register", authLimiter, async (req, res) => {
  try {
    const { email, password, name, phone } = req.body || {};
    if (!email || !password || !name) {
      return res.status(400).json({ error: "Missing fields" });
    }
    if (!validator.isEmail(String(email))) {
      return res.status(400).json({ error: "Invalid email" });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: "Password too short" });
    }
    const exists = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase() },
    });
    if (exists) return res.status(409).json({ error: "Email exists" });
    const hash = await bcrypt.hash(String(password), 10);
    const user = await prisma.user.create({
      data: {
        email: String(email).toLowerCase(),
        password: hash,
        name: String(name),
        phone: phone ? String(phone) : null,
        role: "customer",
      },
    });
    const token = signToken(user);
    setAuthCookie(res, token);
    return res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  } catch {
    return res.status(500).json({ error: "Server error" });
  }
});

router.post("/login", authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "Missing fields" });
    }
    const user = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase() },
    });
    if (!user) return res.status(401).json({ error: "Invalid credentials" });
    const ok = await bcrypt.compare(String(password), user.password);
    if (!ok) return res.status(401).json({ error: "Invalid credentials" });
    const token = signToken(user);
    setAuthCookie(res, token);
    return res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  } catch {
    return res.status(500).json({ error: "Server error" });
  }
});

router.post("/admin/login", authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "Missing fields" });
    }
    const user = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase() },
    });
    if (!user || (user.role !== "owner" && user.role !== "editor")) {
      return res.status(401).json({ error: "Invalid credentials" });
    }
    const ok = await bcrypt.compare(String(password), user.password);
    if (!ok) return res.status(401).json({ error: "Invalid credentials" });
    const token = signToken(user);
    setAuthCookie(res, token);
    return res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  } catch {
    return res.status(500).json({ error: "Server error" });
  }
});

router.post("/logout", (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get("/me", authRequired, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.sub },
    select: { id: true, email: true, name: true, phone: true, role: true },
  });
  if (!user) return res.status(404).json({ error: "Not found" });
  res.json({ user });
});

router.post("/oauth-provision", authLimiter, async (req, res) => {
  try {
    const { email, name, provider } = req.body || {};
    if (!email) return res.status(400).json({ error: "Missing email" });
    let user = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase() },
    });
    if (!user) {
      user = await prisma.user.create({
        data: {
          email: String(email).toLowerCase(),
          password: await bcrypt.hash(
            `${provider}-${Date.now()}-${Math.random()}`,
            10
          ),
          name: String(name || email.split("@")[0]),
          role: "customer",
        },
      });
    }
    const token = signToken(user);
    setAuthCookie(res, token);
    res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = {
  router,
  authRequired,
  adminRequired,
  ownerRequired,
  signToken,
  setAuthCookie,
  clearAuthCookie,
  verifyToken,
};