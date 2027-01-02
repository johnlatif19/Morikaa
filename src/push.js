const express = require("express");
const webpush = require("web-push");
const prisma = require("./db");
const { config } = require("./env");
const { customerRequired } = require("./customer-session");
const { wrap } = require("./http");

const router = express.Router();

const MAX_ENDPOINT_LENGTH = 500;
const MAX_USER_AGENT_LENGTH = 200;
const PUSH_TTL_SECONDS = 60 * 60;
const PUSH_TIMEOUT_MS = 5000;
const STATUS_LABELS = {
  placed: "تم استلام الطلب",
  preparing: "بيتحضر",
  ready: "جاهز للاستلام",
  out_for_delivery: "خارج للتوصيل",
  delivered: "تم التسليم",
  cancelled: "ملغي",
};

if (config.pushEnabled) {
  webpush.setVapidDetails(config.pushSubject, config.pushPublicKey, config.pushPrivateKey);
}

function statusLabel(status) {
  return STATUS_LABELS[status] || status;
}

function orderPayload(order, body, tag) {
  return {
    title: `طلب ${order.code}`,
    body,
    url: `/track/${encodeURIComponent(order.code)}`,
    tag: tag || `order-${order.id}`,
  };
}

function statusBody(order) {
  return `حالة الطلب اتحدثت: ${statusLabel(order.status)}`;
}

function paymentBody(order) {
  const status = String((order && order.paymentStatus) || "unpaid");
  if (status === "confirmed") return "تم تأكيد الدفع، شكراً ليك";
  if (status === "rejected") {
    const reason = String(order.paymentRejectReason || "").trim();
    return reason ? `الدفع اترفض: ${reason}` : "الدفع اترفض، راجع الطلب أو كلم المطبخ";
  }
  return "";
}

function readSubscription(body) {
  const subscription = (body && body.subscription) || null;
  const endpoint = String((subscription && subscription.endpoint) || "").trim();
  const keys = (subscription && subscription.keys) || {};
  const p256dh = String(keys.p256dh || "").trim();
  const auth = String(keys.auth || "").trim();
  if (!endpoint.startsWith("https://")) return null;
  if (endpoint.length > MAX_ENDPOINT_LENGTH) return null;
  if (!p256dh || !auth) return null;
  return { endpoint, p256dh, auth };
}

async function sendToSubscriptions(subscriptions, payload) {
  const results = await Promise.allSettled(
    subscriptions.map((subscription) =>
      webpush
        .sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          payload,
          { TTL: PUSH_TTL_SECONDS, timeout: PUSH_TIMEOUT_MS }
        )
        .catch(async (err) => {
          if (err && (err.statusCode === 404 || err.statusCode === 410)) {
            await prisma.pushSubscription.deleteMany({
              where: { endpoint: subscription.endpoint },
            });
            return;
          }
          throw err;
        })
    )
  );
  results.forEach((result) => {
    if (result.status === "rejected") {
      const reason =
        (result.reason && (result.reason.message || result.reason.code)) || "unknown";
      console.error(`[push] send failed: ${reason}`);
    }
  });
}

async function sendToCustomer(order, payload, label) {
  try {
    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId: order.userId },
    });
    if (subscriptions.length === 0) return { skipped: true };
    await sendToSubscriptions(subscriptions, JSON.stringify(payload));
    return { sent: subscriptions.length };
  } catch (err) {
    console.error(
      `[push] ${label} notification failed for ${order.code}: ${
        (err && (err.message || err.code)) || "unknown"
      }`
    );
    return { failed: true };
  }
}

// Best effort: a missing subscription, a dead endpoint or a push outage
// must never break the order update itself.
async function notifyOrderStatus(order) {
  if (!config.pushEnabled) return { skipped: true };
  if (!order || !order.userId) return { skipped: true };
  return sendToCustomer(order, orderPayload(order, statusBody(order)), "status");
}

// Payment confirm / reject. Its own tag so it does not replace the stage update.
async function notifyPaymentStatus(order) {
  if (!config.pushEnabled) return { skipped: true };
  if (!order || !order.userId) return { skipped: true };
  const body = paymentBody(order);
  if (!body) return { skipped: true };
  return sendToCustomer(
    order,
    orderPayload(order, body, `order-${order.id}-payment`),
    "payment"
  );
}

router.get("/public/push-key", (req, res) => {
  if (!config.pushEnabled) {
    return res.status(404).json({ error: "إشعارات الطلب مش مفعّلة" });
  }
  return res.json({ publicKey: config.pushPublicKey });
});

router.post(
  "/customer/push/subscribe",
  customerRequired,
  wrap(async (req, res) => {
    if (!config.pushEnabled) {
      return res.status(404).json({ error: "إشعارات الطلب مش مفعّلة" });
    }
    const subscription = readSubscription(req.body);
    if (!subscription) {
      return res.status(400).json({ error: "بيانات الإشعارات غير صحيحة" });
    }
    const userAgent = String(req.headers["user-agent"] || "").slice(0, MAX_USER_AGENT_LENGTH);
    await prisma.pushSubscription.upsert({
      where: { endpoint: subscription.endpoint },
      create: {
        userId: req.customer.id,
        endpoint: subscription.endpoint,
        p256dh: subscription.p256dh,
        auth: subscription.auth,
        userAgent: userAgent || null,
      },
      update: {
        userId: req.customer.id,
        p256dh: subscription.p256dh,
        auth: subscription.auth,
        userAgent: userAgent || null,
      },
    });
    return res.json({ ok: true });
  })
);

router.post(
  "/customer/push/unsubscribe",
  customerRequired,
  wrap(async (req, res) => {
    const endpoint = String((req.body && req.body.endpoint) || "").trim();
    if (!endpoint) {
      return res.status(400).json({ error: "بيانات الإشعارات غير صحيحة" });
    }
    await prisma.pushSubscription.deleteMany({
      where: { endpoint, userId: req.customer.id },
    });
    return res.json({ ok: true });
  })
);

module.exports = { router, notifyOrderStatus, notifyPaymentStatus, statusLabel };
