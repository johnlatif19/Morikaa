const express = require("express");
const prisma = require("./db");
const { authRequired, adminRequired } = require("./auth");

const router = express.Router();

function toInt(v) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
}

function generateCode() {
  const n = Math.floor(1000 + Math.random() * 9000);
  return `M-${n}`;
}

async function computeOrderTotals({ items, couponCode, fulfillment, settings, user }) {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: "Cart is empty" };
  }
  const itemIds = items.map((i) => String(i.itemId));
  const dbItems = await prisma.item.findMany({
    where: { id: { in: itemIds }, visible: true },
    include: { category: true },
  });
  const map = new Map(dbItems.map((i) => [i.id, i]));
  const now = new Date();
  const activeOffers = await prisma.offer.findMany({
    where: { active: true, startsAt: { lte: now }, endsAt: { gte: now } },
  });

  const lineItems = [];
  let subtotal = 0;

  for (const raw of items) {
    const id = String(raw.itemId);
    const qty = toInt(raw.quantity);
    if (qty <= 0) return { error: "Invalid quantity" };
    const dbItem = map.get(id);
    if (!dbItem) return { error: "Item not available" };
    if (dbItem.soldOut) return { error: `Item sold out: ${dbItem.name}` };
    if (dbItem.priceToday || dbItem.price === null) {
      return { error: `Item not orderable: ${dbItem.name}` };
    }
    let unitPrice = dbItem.price;
    for (const offer of activeOffers) {
      if (offer.targetType === "item" && offer.targetId === dbItem.id) {
        if (offer.type === "percent") {
          unitPrice = Math.max(0, Math.round(unitPrice * (1 - offer.value / 100)));
        } else if (offer.type === "fixed") {
          unitPrice = Math.max(0, unitPrice - offer.value);
        }
      }
    }
    const lineTotal = unitPrice * qty;
    subtotal += lineTotal;
    lineItems.push({
      itemId: dbItem.id,
      name: dbItem.name,
      unitPrice,
      quantity: qty,
      lineTotal,
    });
  }

  for (const offer of activeOffers) {
    if (offer.targetType === "category" && offer.targetId) {
      for (const li of lineItems) {
        const dbItem = map.get(li.itemId);
        if (dbItem && dbItem.categoryId === offer.targetId) {
          if (offer.type === "percent") {
            li.unitPrice = Math.max(0, Math.round(li.unitPrice * (1 - offer.value / 100)));
          } else if (offer.type === "fixed") {
            li.unitPrice = Math.max(0, li.unitPrice - offer.value);
          }
          li.lineTotal = li.unitPrice * li.quantity;
        }
      }
      subtotal = lineItems.reduce((s, l) => s + l.lineTotal, 0);
    }
  }

  let discount = 0;
  let coupon = null;
  if (couponCode) {
    const code = String(couponCode).toUpperCase().trim();
    coupon = await prisma.coupon.findUnique({ where: { code } });
    if (!coupon) return { error: "Invalid coupon" };
    if (!coupon.active) return { error: "Coupon inactive" };
    if (coupon.expiresAt && coupon.expiresAt < now) return { error: "Coupon expired" };
    if (coupon.maxUses && coupon.usedCount >= coupon.maxUses) {
      return { error: "Coupon exhausted" };
    }
    if (subtotal < coupon.minOrder) return { error: "Order below coupon minimum" };
    if (coupon.type === "percent") {
      discount = Math.round(subtotal * (coupon.value / 100));
    } else {
      discount = Math.min(coupon.value, subtotal);
    }
  }

  for (const offer of activeOffers) {
    if (offer.targetType === "order") {
      let extra = 0;
      if (offer.type === "percent") {
        extra = Math.round(subtotal * (offer.value / 100));
      } else {
        extra = Math.min(offer.value, subtotal);
      }
      discount = Math.max(discount, extra);
    }
  }

  let deliveryFee = 0;
  if (fulfillment === "delivery") {
    if (settings.deliveryMode === "fixed") {
      deliveryFee = settings.deliveryFee || 0;
    } else if (settings.deliveryMode === "area" && settings.deliveryAreas) {
      try {
        const areas = JSON.parse(settings.deliveryAreas);
        const areaName = raw?.address ? null : null;
        deliveryFee = settings.deliveryFee || 0;
      } catch {
        deliveryFee = settings.deliveryFee || 0;
      }
    }
  }

  const total = Math.max(0, subtotal - discount) + deliveryFee;

  if (subtotal < (settings.minOrder || 0)) {
    return { error: `Minimum order is ${settings.minOrder} EGP` };
  }

  return {
    lineItems,
    subtotal,
    discount,
    deliveryFee,
    total,
    coupon,
  };
}

router.post("/public/validate-coupon", async (req, res) => {
  try {
    const { couponCode, items, fulfillment } = req.body || {};
    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    const result = await computeOrderTotals({
      items,
      couponCode,
      fulfillment,
      settings: settings || { minOrder: 0, deliveryFee: 0, deliveryMode: "fixed" },
    });
    if (result.error) return res.status(400).json({ error: result.error });
    res.json({
      subtotal: result.subtotal,
      discount: result.discount,
      deliveryFee: result.deliveryFee,
      total: result.total,
    });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/public/orders", async (req, res) => {
  try {
    const { customerName, customerPhone, address, notes, fulfillment, items, couponCode } = req.body || {};
    if (!customerName || !customerPhone) {
      return res.status(400).json({ error: "Missing customer info" });
    }
    if (!fulfillment || !["pickup", "delivery"].includes(fulfillment)) {
      return res.status(400).json({ error: "Invalid fulfillment" });
    }
    if (fulfillment === "delivery" && !address) {
      return res.status(400).json({ error: "Address required" });
    }
    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    if (settings?.pauseOrders) {
      return res.status(503).json({ error: "Orders paused" });
    }
    const result = await computeOrderTotals({
      items,
      couponCode,
      fulfillment,
      settings: settings || { minOrder: 0, deliveryFee: 0, deliveryMode: "fixed" },
    });
    if (result.error) return res.status(400).json({ error: result.error });

    let code = generateCode();
    let attempts = 0;
    while (attempts < 5) {
      const exists = await prisma.order.findUnique({ where: { code } });
      if (!exists) break;
      code = generateCode();
      attempts++;
    }

    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          code,
          customerName: String(customerName),
          customerPhone: String(customerPhone),
          address: address ? String(address) : null,
          notes: notes ? String(notes) : null,
          fulfillment,
          status: "placed",
          subtotal: result.subtotal,
          discount: result.discount,
          deliveryFee: result.deliveryFee,
          total: result.total,
          couponCode: result.coupon ? result.coupon.code : null,
          items: {
            create: result.lineItems.map((li) => ({
              itemId: li.itemId,
              name: li.name,
              unitPrice: li.unitPrice,
              quantity: li.quantity,
              lineTotal: li.lineTotal,
            })),
          },
        },
        include: { items: true },
      });
      if (result.coupon) {
        await tx.coupon.update({
          where: { id: result.coupon.id },
          data: { usedCount: { increment: 1 } },
        });
        await tx.couponRedemption.create({
          data: { couponId: result.coupon.id, orderId: created.id },
        });
      }
      return created;
    });

    res.json({ order });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/public/track/:code", async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { code: String(req.params.code).toUpperCase() },
      include: { items: true },
    });
    if (!order) return res.status(404).json({ error: "Not found" });
    res.json({ order });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/admin/orders", adminRequired, async (req, res) => {
  try {
    const { status, fulfillment } = req.query || {};
    const where = {};
    if (status) where.status = String(status);
    if (fulfillment) where.fulfillment = String(fulfillment);
    const orders = await prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: { items: true },
      take: 200,
    });
    res.json({ orders });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

const stageOrder = {
  pickup: ["placed", "preparing", "ready", "delivered"],
  delivery: ["placed", "preparing", "out_for_delivery", "delivered"],
};

router.post("/admin/orders/:id/advance", adminRequired, async (req, res) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order) return res.status(404).json({ error: "Not found" });
    const seq = stageOrder[order.fulfillment] || stageOrder.pickup;
    const idx = seq.indexOf(order.status);
    if (idx === -1 || idx >= seq.length - 1) {
      return res.status(400).json({ error: "Already final" });
    }
    const next = seq[idx + 1];
    const data = { status: next };
    const now = new Date();
    if (next === "preparing") data.preparingAt = now;
    if (next === "ready") data.readyAt = now;
    if (next === "out_for_delivery") data.outForDeliveryAt = now;
    if (next === "delivered") data.deliveredAt = now;
    const updated = await prisma.order.update({
      where: { id: order.id },
      data,
    });
    res.json({ order: updated });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/admin/orders/:id/whatsapp", adminRequired, async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });
    if (!order) return res.status(404).json({ error: "Not found" });
    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    const phone = (settings?.whatsappNumber || process.env.WHATSAPP_NUMBER || "201272642615").replace(/\D/g, "");
    const lines = [
      `أهلاً ${order.customerName}،`,
      `طلبك رقم ${order.code} جاهز!`,
      order.fulfillment === "pickup" ? "جاهز للاستلام من المطبخ." : "خارج للتوصيل.",
      `الإجمالي: ${order.total} جنيه`,
    ];
    const msg = encodeURIComponent(lines.join("\n"));
    res.json({ url: `https://wa.me/${phone}?text=${msg}` });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = { router, computeOrderTotals };