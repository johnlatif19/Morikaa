const express = require("express");
const bcrypt = require("bcryptjs");
const validator = require("validator");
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
const MAX_EMAIL_LENGTH = 160;
const MIN_ADDRESS_LENGTH = 5;
const MAX_ADDRESS_LENGTH = 200;
const BAD_LOGIN = "الرقم أو كلمة المرور غلط";
const DUPLICATE_PHONE = "الرقم ده مسجل بالفعل، سجل دخول";
const DUPLICATE_EMAIL = "البريد الإلكتروني ده مسجل بالفعل، سجل دخول";

const dummyHash = bcrypt.hashSync("morikaa-customer-dummy-password", 10);

function cleanName(value) {
  const name = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length < 2 || name.length > MAX_NAME_LENGTH) return null;
  return name;
}

function cleanEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  if (email.length > MAX_EMAIL_LENGTH) return null;
  if (!validator.isEmail(email)) return null;
  return email;
}

function cleanAddress(value) {
  const address = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (address.length < MIN_ADDRESS_LENGTH || address.length > MAX_ADDRESS_LENGTH) return null;
  return address;
}

function uniqueTarget(error) {
  const target = error && error.meta ? error.meta.target : "";
  return String(Array.isArray(target) ? target.join(",") : target);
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
    const email = cleanEmail(body.email);
    if (!email) {
      return res.status(400).json({ error: "اكتب بريد إلكتروني صحيح" });
    }
    const address = cleanAddress(body.address);
    if (!address) {
      return res.status(400).json({
        error: `اكتب عنوان صحيح من ${MIN_ADDRESS_LENGTH} لـ ${MAX_ADDRESS_LENGTH} حرف`,
      });
    }
    const password = readPassword(body.password);
    if (!password) {
      return res.status(400).json({
        error: `كلمة المرور لازم ${MIN_PASSWORD_LENGTH} حروف على الأقل`,
      });
    }
    const existingPhone = await prisma.user.findUnique({ where: { phone } });
    if (existingPhone) {
      return res.status(409).json({ error: DUPLICATE_PHONE });
    }
    const existingEmail = await prisma.user.findUnique({ where: { email } });
    if (existingEmail) {
      return res.status(409).json({ error: DUPLICATE_EMAIL });
    }
    let user;
    try {
      user = await prisma.user.create({
        data: {
          name,
          phone,
          email,
          address,
          password: await bcrypt.hash(password, 10),
          role: CUSTOMER_ROLE,
        },
      });
    } catch (error) {
      if (error && error.code === "P2002") {
        const target = uniqueTarget(error);
        return res.status(409).json({
          error: target.includes("email") ? DUPLICATE_EMAIL : DUPLICATE_PHONE,
        });
      }
      throw error;
    }
    setCustomerCookie(res, signCustomerToken(user));
    return res.json({ customer: publicCustomer(user) });
  })
);

router.post(
  "/login",
  authLimiter,
  wrap(async (req, res) => {
    const body = req.body || {};
    const email = cleanEmail(body.email);
    const password = String(body.password || "");
    if (!email || !password) {
      return res.status(400).json({ error: "لازم تدخل البريد الإلكتروني وكلمة المرور" });
    }
    const user = await prisma.user.findUnique({ where: { email } });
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
