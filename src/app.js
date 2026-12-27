const express = require("express");
const cookieParser = require("cookie-parser");
const path = require("path");
const prisma = require("./db");
const auth = require("./auth");
const menu = require("./menu");
const orders = require("./orders");
const {
  securityHeaders,
  corsConfig,
  apiLimiter,
  orderLimiter,
  csrfProtection,
  issueCsrfCookie,
  sanitizeMiddleware,
} = require("./security");

function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(securityHeaders());
  app.use(corsConfig());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use(cookieParser(process.env.COOKIE_SECRET || "cookie-secret"));
  app.use(sanitizeMiddleware);
  app.use(issueCsrfCookie);
  app.use("/api", apiLimiter);
  app.use("/api", csrfProtection);

  app.use("/api/auth", auth.router);
  app.use("/api", menu.router);
  app.use("/api", orderLimiter, orders.router);

  app.get("/api/health", (req, res) => {
    res.json({ ok: true });
  });

  app.use(express.static(path.join(__dirname, "..", "public"), {
    maxAge: process.env.NODE_ENV === "production" ? "1h" : 0,
    etag: true,
  }));

  app.use((err, req, res, next) => {
    if (err && err.message === "Not allowed by CORS") {
      return res.status(403).json({ error: "CORS blocked" });
    }
    return res.status(500).json({ error: "Server error" });
  });

  return app;
}

module.exports = { createApp };