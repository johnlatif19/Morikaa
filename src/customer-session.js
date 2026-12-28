const jwt = require("jsonwebtoken");
const prisma = require("./db");
const { config } = require("./env");
const { wrap } = require("./http");

const CUSTOMER_COOKIE = "customer_token";
const CUSTOMER_ROLE = "customer";
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function signCustomerToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      scope: CUSTOMER_ROLE,
      tv: Number(user.tokenVersion || 0),
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpires }
  );
}

function customerCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: SESSION_MAX_AGE_MS,
    path: "/",
  };
}

function setCustomerCookie(res, token) {
  res.cookie(CUSTOMER_COOKIE, token, customerCookieOptions());
}

function clearCustomerCookie(res) {
  res.clearCookie(CUSTOMER_COOKIE, { path: "/" });
}

function verifyCustomerToken(token) {
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    if (!payload || !payload.sub || payload.scope !== CUSTOMER_ROLE) return null;
    return payload;
  } catch {
    return null;
  }
}

async function readCustomerSession(req) {
  const token = req.cookies ? req.cookies[CUSTOMER_COOKIE] : null;
  if (!token) return null;
  const payload = verifyCustomerToken(token);
  if (!payload) return null;
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      address: true,
      role: true,
      tokenVersion: true,
    },
  });
  if (!user) return null;
  if (user.role !== CUSTOMER_ROLE) return null;
  if (Number(payload.tv || 0) !== Number(user.tokenVersion || 0)) return null;
  return { payload, customer: user };
}

function publicCustomer(customer) {
  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    email: customer.email || null,
    address: customer.address || null,
  };
}

const customerRequired = wrap(async (req, res, next) => {
  const session = await readCustomerSession(req);
  if (!session) {
    return res.status(401).json({ error: "لازم تسجل دخول الأول", code: "customer_login_required" });
  }
  req.customer = session.customer;
  return next();
});

module.exports = {
  CUSTOMER_COOKIE,
  CUSTOMER_ROLE,
  signCustomerToken,
  setCustomerCookie,
  clearCustomerCookie,
  verifyCustomerToken,
  readCustomerSession,
  customerRequired,
  publicCustomer,
};
