const express = require("express");
const bcrypt = require("bcryptjs");
const prisma = require("./db");
const { authLimiter } = require("./security");
const { wrap } = require("./http");
const { normalizePhone } = require("./phone");
const {
  CUSTOMER_ROLE,
  signCustomerToken,
  setCustomerCookie,
  clearCustomerCookie,
  readCustomerSession,
  publicCustomer,
} = require("./customer-session");

const router = express.Router();

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const MAX_NAME_LENGTH = 80;
const BAD_LOGIN = "الرقم أو كلمة المرور غلط";

const dummyHash = bcrypt.hashSync("morikaa-customer-dummy-password", 10);

function cleanName(value) {
  const name = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length < 2 || name.length > MAX_NAME_LENGTH) return null;
  return name;
}

function readPassword(value) {
  const password = String(value || "");
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) return null;
  return password;
}

router.post(
  "/register",
  authLimiter,
  wrap(async (req, res) => {
    const body = req.body || {};
    const name = cleanName(body.name);
    if (!name) {
      return res.status(400).json({ error: "اكتب اسم صحيح" });
    }
    const phone = normalizePhone(body.phone);
    if (!phone) {
      return res.status(400).json({ error: "اكتب رقم موبايل مصري صحيح" });
    }
    const password = readPassword(body.password);
    if (!password) {
      return res.status(400).json({
        error: `كلمة المرور لازم ${MIN_PASSWORD_LENGTH} حروف على الأقل`,
      });
    }
    const existing = await prisma.user.findUnique({ where: { phone } });
    if (existing) {
      return res.status(409).json({ error: "الرقم ده مسجل بالفعل، سجل دخول" });
    }
    const user = await prisma.user.create({
      data: {
        name,
        phone,
        password: await bcrypt.hash(password, 10),
        role: CUSTOMER_ROLE,
      },
    });
    setCustomerCookie(res, signCustomerToken(user));
    return res.json({ customer: publicCustomer(user) });
  })
);

router.post(
  "/login",
  authLimiter,
  wrap(async (req, res) => {
    const body = req.body || {};
    const phone = normalizePhone(body.phone);
    const password = String(body.password || "");
    if (!phone || !password) {
      return res.status(400).json({ error: "لازم تدخل رقم الموبايل وكلمة المرور" });
    }
    const user = await prisma.user.findUnique({ where: { phone } });
    if (!user || user.role !== CUSTOMER_ROLE) {
      await bcrypt.compare(password, dummyHash);
      return res.status(401).json({ error: BAD_LOGIN });
    }
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) {
      return res.status(401).json({ error: BAD_LOGIN });
    }
    setCustomerCookie(res, signCustomerToken(user));
    return res.json({ customer: publicCustomer(user) });
  })
);

router.post("/logout", (req, res) => {
  clearCustomerCookie(res);
  res.json({ ok: true });
});

router.get(
  "/me",
  wrap(async (req, res) => {
    const session = await readCustomerSession(req);
    res.json({ customer: session ? publicCustomer(session.customer) : null });
  })
);

module.exports = { router, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH };
