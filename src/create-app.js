const express = require("express");
const cookieParser = require("cookie-parser");
const path = require("path");
const { config } = require("./env");
const auth = require("./auth");
const passwordReset = require("./password-reset");
const menu = require("./menu");
const orders = require("./orders");
const report = require("./report");
const customer = require("./customer");
const push = require("./push");
const { wrap } = require("./http");
const {
  securityHeaders,
  corsConfig,
  apiLimiter,
  couponLimiter,
  csrfProtection,
  issueCsrfCookie,
} = require("./security");

const PUBLIC_DIR = path.join(__dirname, "..", "public");

const PAGES = {
  "/": "index.html",
  "/login": "login.html",
  "/register": "register.html",
  "/login-admin": "login-admin.html",
  "/dashboard-admin": "dashboard-admin.html",
  "/orders": "orders.html",
  "/track": "track.html",
  "/track/:code": "track.html",
  "/pay": "pay.html",
  "/404": "404.html",
};

function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(securityHeaders());
  app.use(corsConfig());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use(cookieParser(config.cookieSecret));
  app.use(issueCsrfCookie);
  app.use("/api", apiLimiter);
  app.use("/api", csrfProtection);
  app.use("/api/public/validate-coupon", couponLimiter);

  app.use("/api/auth", passwordReset.router);
  app.use("/api/auth", auth.router);
  app.use("/api/customer", customer.router);
  app.use("/api", push.router);
  app.use("/api", menu.router);
  app.use("/api", orders.router);
  app.use("/api", report.router);

  app.get(
    "/api/auth/status",
    wrap(async (req, res) => {
      const session = await auth.readSession(req);
      return res.json({
        loggedIn: Boolean(session),
        role: session ? session.user.role : null,
      });
    })
  );

  app.use("/api", (req, res) => {
    res.status(404).json({ error: "المسار غير موجود" });
  });

  for (const [route, file] of Object.entries(PAGES)) {
    app.get(route, (req, res) => res.sendFile(path.join(PUBLIC_DIR, file)));
  }

  app.use(
    express.static(PUBLIC_DIR, {
      maxAge: process.env.NODE_ENV === "production" ? "1h" : 0,
      etag: true,
    })
  );

  app.use((req, res) => {
    res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html"));
  });

  app.use((err, req, res, next) => {
    if (err && err.message === "Not allowed by CORS") {
      return res.status(403).json({ error: "مصدر الطلب غير مسموح" });
    }
    if (err && err.type === "entity.parse.failed") {
      return res.status(400).json({ error: "بيانات الطلب غير صحيحة" });
    }
    if (err && err.type === "entity.too.large") {
      return res.status(413).json({ error: "حجم البيانات كبير أوي" });
    }
    console.error("[app]", err);
    if (err && err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    return res.status(500).json({ error: "حصل خطأ غير متوقع، جرب تاني" });
  });

  return app;
}

module.exports = { createApp };
