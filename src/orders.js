const crypto = require("crypto");
const express = require("express");
const prisma = require("./db");
const { adminRequired } = require("./auth");
const { customerRequired } = require("./customer-session");
const { orderLimiter } = require("./security");
const { wrap, httpError } = require("./http");
const { imageUpload, uploadImage } = require("./image-upload");
const { notifyNewOrder } = require("./notify");
const { notifyOrderStatus, notifyPaymentStatus } = require("./push");

const router = express.Router();

const MAX_LINE_QUANTITY = 20;
const MAX_LINES = 50;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PAYMENT_STATUSES = ["unpaid", "pending_review", "confirmed", "rejected"];
const PAYMENT_LABELS = {
  unpaid: "لم يتم الدفع",
  pending_review: "بانتظار تأكيد الدفع",
  confirmed: "تم تأكيد الدفع",
  rejected: "الدفع مرفوض",
};

function toInt(value, fallback = 0) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function generateCode() {
  const bytes = crypto.randomBytes(8);
  let body = "";
  for (let i = 0; i < 8; i += 1) {
    body += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `M-${body}`;
}

function parseAreas(settings) {
  if (!settings || !settings.deliveryAreas) return [];
  try {
    const parsed =
      typeof settings.deliveryAreas === "string"
        ? JSON.parse(settings.deliveryAreas)
        : settings.deliveryAreas;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((area) => ({
        name: String(area?.name || "").trim(),
        fee: Math.max(0, toInt(area?.fee, 0)),
      }))
      .filter((area) => area.name.length > 0);
  } catch {
    return [];
  }
}

function findArea(areas, area, address) {
  const wanted = String(area || "").trim();
  if (wanted) {
    const direct = areas.find((entry) => entry.name === wanted);
    if (direct) return direct;
  }
  const text = String(address || "").trim();
  if (text) {
    const mentioned = areas.find((entry) => text.includes(entry.name));
    if (mentioned) return mentioned;
  }
  return null;
}

function paymentStatusOf(order) {
  const status = String((order && order.paymentStatus) || "unpaid");
  return PAYMENT_STATUSES.includes(status) ? status : "unpaid";
}

function paymentStatusLabel(status) {
  return PAYMENT_LABELS[paymentStatusOf({ paymentStatus: status })];
}

function paymentTransfer(settings) {
  if (!settings || settings.paymentEnabled !== true) {
    return { paymentEnabled: false, paymentNumber: null, paymentName: null, paymentNote: null };
  }
  return {
    paymentEnabled: true,
    paymentNumber: settings.paymentNumber || null,
    paymentName: settings.paymentName || null,
    paymentNote: settings.paymentNote || null,
  };
}

function publicOrder(order, settings) {
  const firstName = String(order.customerName || "").trim().split(/\s+/)[0] || "";
  return {
    code: order.code,
    firstName,
    status: order.status,
    fulfillment: order.fulfillment,
    total: order.total,
    placedAt: order.placedAt,
    preparingAt: order.preparingAt,
    readyAt: order.readyAt,
    outForDeliveryAt: order.outForDeliveryAt,
    deliveredAt: order.deliveredAt,
    cancelledAt: order.status === "cancelled" ? order.updatedAt : null,
    paymentStatus: paymentStatusOf(order),
    paymentStatusLabel: paymentStatusLabel(order.paymentStatus),
    paymentProofAt: order.paymentProofAt || null,
    paymentConfirmedAt: order.paymentConfirmedAt || null,
    paymentRejectedAt: order.paymentRejectedAt || null,
    paymentRejectReason: order.paymentRejectReason || null,
    ...paymentTransfer(settings),
    items: (order.items || []).map((line) => ({
      name: line.name,
      quantity: line.quantity,
      lineTotal: line.lineTotal,
    })),
  };
}

function statusLabel(status) {
  return (
    {
      placed: "تم استلام الطلب",
      preparing: "بيتحضر",
      ready: "جاهز للاستلام",
      out_for_delivery: "خارج للتوصيل",
      delivered: "تم التسليم",
      cancelled: "ملغي",
    }[status] || status
  );
}

async function computeOrderTotals({ items, couponCode, fulfillment, settings, area, address, userId }) {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: "السلة فاضية" };
  }
  if (items.length > MAX_LINES) {
    return { error: "عدد الأصناف في الطلب كبير أوي" };
  }
  const activeSettings = settings || {
    minOrder: 0,
    deliveryFee: 0,
    deliveryMode: "fixed",
    pickupEnabled: true,
    deliveryEnabled: true,
  };
  if (fulfillment === "pickup" && activeSettings.pickupEnabled === false) {
    return { error: "الاستلام من المطبخ متوقف حالياً" };
  }
  if (fulfillment === "delivery" && activeSettings.deliveryEnabled === false) {
    return { error: "التوصيل متوقف حالياً، اختار استلام" };
  }

  const itemIds = items.map((entry) => String(entry.itemId));
  const dbItems = await prisma.item.findMany({
    where: { id: { in: itemIds }, visible: true },
    include: { category: true },
  });
  const itemMap = new Map(dbItems.map((item) => [item.id, item]));
  const now = new Date();
  const activeOffers = await prisma.offer.findMany({
    where: { active: true, startsAt: { lte: now }, endsAt: { gte: now } },
  });

  const lineItems = [];
  for (const entry of items) {
    const id = String(entry.itemId);
    const quantity = toInt(entry.quantity);
    if (quantity <= 0) return { error: "كمية غير صحيحة" };
    if (quantity > MAX_LINE_QUANTITY) {
      return { error: `أقصى كمية للصنف الواحد ${MAX_LINE_QUANTITY}` };
    }
    const dbItem = itemMap.get(id);
    if (!dbItem) return { error: "فيه صنف مش متاح" };
    if (dbItem.soldOut) return { error: `الصنف خلص: ${dbItem.name}` };
    if (dbItem.priceToday || dbItem.price === null) {
      return { error: `الصنف ده بسعر اليوم، كلم المطبخ: ${dbItem.name}` };
    }
    let unitPrice = dbItem.price;
    for (const offer of activeOffers) {
      if (offer.targetType !== "item" || offer.targetId !== dbItem.id) continue;
      if (offer.type === "percent") {
        unitPrice = Math.max(0, Math.round(unitPrice * (1 - offer.value / 100)));
      } else if (offer.type === "fixed") {
        unitPrice = Math.max(0, unitPrice - offer.value);
      }
    }
    lineItems.push({
      itemId: dbItem.id,
      name: dbItem.name,
      unitPrice,
      costPrice: dbItem.costPrice === undefined ? null : dbItem.costPrice,
      quantity,
      lineTotal: unitPrice * quantity,
    });
  }

  for (const offer of activeOffers) {
    if (offer.targetType !== "category" || !offer.targetId) continue;
    for (const line of lineItems) {
      const dbItem = itemMap.get(line.itemId);
      if (!dbItem || dbItem.categoryId !== offer.targetId) continue;
      if (offer.type === "percent") {
        line.unitPrice = Math.max(0, Math.round(line.unitPrice * (1 - offer.value / 100)));
      } else if (offer.type === "fixed") {
        line.unitPrice = Math.max(0, line.unitPrice - offer.value);
      }
      line.lineTotal = line.unitPrice * line.quantity;
    }
  }

  const subtotal = lineItems.reduce((sum, line) => sum + line.lineTotal, 0);

  let discount = 0;
  let coupon = null;
  if (couponCode) {
    const code = String(couponCode).toUpperCase().trim();
    coupon = await prisma.coupon.findUnique({ where: { code } });
    if (!coupon) return { error: "كود الخصم غير صحيح" };
    if (!coupon.active) return { error: "كود الخصم متوقف" };
    if (coupon.expiresAt && coupon.expiresAt < now) return { error: "كود الخصم منتهي" };
    if (coupon.maxUses && coupon.usedCount >= coupon.maxUses) {
      return { error: "كود الخصم خلص" };
    }
    if (userId) {
      const usedBefore = await prisma.couponRedemption.count({
        where: { couponId: coupon.id, order: { userId } },
      });
      if (usedBefore > 0) return { error: "انت استخدمت كود الخصم ده قبل كده" };
    }
    if (subtotal < coupon.minOrder) {
      return { error: `أقل قيمة للطلب بكود الخصم ${coupon.minOrder} جنيه` };
    }
    if (coupon.type === "percent") {
      discount = Math.round(subtotal * (Math.min(100, Math.max(0, coupon.value)) / 100));
    } else {
      discount = Math.min(Math.max(0, coupon.value), subtotal);
    }
  }

  for (const offer of activeOffers) {
    if (offer.targetType !== "order") continue;
    const extra =
      offer.type === "percent"
        ? Math.round(subtotal * (Math.min(100, Math.max(0, offer.value)) / 100))
        : Math.min(Math.max(0, offer.value), subtotal);
    discount = Math.max(discount, extra);
  }
  discount = Math.min(discount, subtotal);

  let deliveryFee = 0;
  if (fulfillment === "delivery") {
    if (activeSettings.deliveryMode === "area") {
      const areas = parseAreas(activeSettings);
      if (areas.length === 0) {
        return { error: "مناطق التوصيل مش متحددة، اختار استلام أو كلم المطبخ" };
      }
      const matched = findArea(areas, area, address);
      if (!matched) {
        return { error: "منطقتك مش ضمن مناطق التوصيل، كلم المطبخ" };
      }
      deliveryFee = matched.fee;
    } else {
      deliveryFee = Math.max(0, toInt(activeSettings.deliveryFee, 0));
    }
  }

  const minimum = Math.max(0, toInt(activeSettings.minOrder, 0));
  if (subtotal < minimum) {
    return { error: `أقل قيمة للطلب ${minimum} جنيه` };
  }

  return {
    lineItems,
    subtotal,
    discount,
    deliveryFee,
    total: Math.max(0, subtotal - discount) + deliveryFee,
    coupon,
  };
}

router.post(
  "/public/validate-coupon",
  customerRequired,
  wrap(async (req, res) => {
    const { couponCode, items, fulfillment, area, address } = req.body || {};
    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    const result = await computeOrderTotals({
      items,
      couponCode,
      fulfillment,
      settings,
      area,
      address,
      userId: req.customer.id,
    });
    if (result.error) return res.status(400).json({ error: result.error });
    res.json({
      subtotal: result.subtotal,
      discount: result.discount,
      deliveryFee: result.deliveryFee,
      total: result.total,
    });
  })
);

async function createOrder({
  userId,
  customerName,
  customerPhone,
  address,
  notes,
  fulfillment,
  result,
}) {
  let code = generateCode();
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const exists = await prisma.order.findUnique({ where: { code } });
    if (!exists) break;
    code = generateCode();
  }

  return prisma.$transaction(async (tx) => {
    if (result.coupon) {
      await tx.$executeRaw`SELECT id FROM "Coupon" WHERE id = ${result.coupon.id} FOR UPDATE`;

      const freshCoupon = await tx.coupon.findUnique({
        where: { id: result.coupon.id },
      });
      if (!freshCoupon) throw httpError(400, "كود الخصم غير صحيح");
      if (!freshCoupon.active) throw httpError(400, "كود الخصم متوقف");
      if (freshCoupon.expiresAt && freshCoupon.expiresAt < new Date()) {
        throw httpError(400, "كود الخصم منتهي");
      }
      if (freshCoupon.maxUses && freshCoupon.usedCount >= freshCoupon.maxUses) {
        throw httpError(409, "كود الخصم خلص");
      }
      if (userId) {
        const usedBefore = await tx.couponRedemption.count({
          where: { couponId: freshCoupon.id, order: { userId } },
        });
        if (usedBefore > 0) {
          throw httpError(400, "انت استخدمت كود الخصم ده قبل كده");
        }
      }
    }

    const created = await tx.order.create({
      data: {
        code,
        userId,
        customerName,
        customerPhone,
        address,
        notes,
        fulfillment,
        status: "placed",
        subtotal: result.subtotal,
        discount: result.discount,
        deliveryFee: result.deliveryFee,
        total: result.total,
        couponCode: result.coupon ? result.coupon.code : null,
        items: {
          create: result.lineItems.map((line) => ({
            itemId: line.itemId,
            name: line.name,
            unitPrice: line.unitPrice,
            costPrice: line.costPrice,
            quantity: line.quantity,
            lineTotal: line.lineTotal,
          })),
        },
      },
      include: { items: true },
    });

    if (result.coupon) {
      if (result.coupon.maxUses) {
        const claimed = await tx.coupon.updateMany({
          where: {
            id: result.coupon.id,
            usedCount: { lt: result.coupon.maxUses },
          },
          data: { usedCount: { increment: 1 } },
        });
        if (claimed.count === 0) throw httpError(409, "كود الخصم خلص");
      } else {
        await tx.coupon.update({
          where: { id: result.coupon.id },
          data: { usedCount: { increment: 1 } },
        });
      }
      await tx.couponRedemption.create({
        data: { couponId: result.coupon.id, orderId: created.id },
      });
    }

    return created;
  });
}

router.post(
  "/customer/orders",
  customerRequired,
  orderLimiter,
  wrap(async (req, res) => {
    const { address, notes, fulfillment, items, couponCode, area } = req.body || {};
    const customer = req.customer;
    if (!fulfillment || !["pickup", "delivery"].includes(fulfillment)) {
      return res.status(400).json({ error: "اختار استلام أو توصيل" });
    }
    const addressText = address ? String(address).trim() : "";
    if (fulfillment === "delivery" && addressText.length < 5) {
      return res.status(400).json({ error: "اكتب عنوان التوصيل بالتفصيل" });
    }
    if (addressText.length > 200) {
      return res.status(400).json({ error: "العنوان طويل أوي" });
    }
    const notesText = notes ? String(notes).trim() : "";
    if (notesText.length > 300) {
      return res.status(400).json({ error: "الملاحظات طويلة أوي" });
    }

    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    if (settings && settings.pauseOrders) {
      return res.status(503).json({ error: "المطبخ واقف عن استلام الطلبات حالياً" });
    }

    const result = await computeOrderTotals({
      items,
      couponCode,
      fulfillment,
      settings,
      area,
      address: addressText,
      userId: customer.id,
    });
    if (result.error) return res.status(400).json({ error: result.error });

    const order = await createOrder({
      userId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      address: fulfillment === "delivery" ? addressText : null,
      notes: notesText || null,
      fulfillment,
      result,
    });

    // Fire and forget: the order is already saved, a failed notification never affects it.
    notifyNewOrder(order);

    res.json({ order });
  })
);

router.get(
  "/customer/orders",
  customerRequired,
  wrap(async (req, res) => {
    const [orders, settings] = await Promise.all([
      prisma.order.findMany({
        where: { userId: req.customer.id },
        orderBy: { createdAt: "desc" },
        select: {
          code: true,
          status: true,
          createdAt: true,
          total: true,
          fulfillment: true,
          paymentStatus: true,
          items: { select: { quantity: true } },
        },
      }),
      prisma.settings.findUnique({ where: { id: "singleton" } }),
    ]);
    const payment = paymentTransfer(settings);
    res.json({
      paymentEnabled: payment.paymentEnabled,
      orders: orders.map((order) => ({
        code: order.code,
        status: order.status,
        statusLabel: statusLabel(order.status),
        createdAt: order.createdAt,
        total: order.total,
        fulfillment: order.fulfillment,
        itemCount: order.items.reduce((sum, line) => sum + line.quantity, 0),
        paymentStatus: paymentStatusOf(order),
        paymentStatusLabel: paymentStatusLabel(order.paymentStatus),
      })),
    });
  })
);

router.get(
  "/customer/orders/:code",
  customerRequired,
  wrap(async (req, res) => {
    const code = String(req.params.code || "").trim().toUpperCase();
    if (!/^M-[A-Z0-9]{4,12}$/.test(code)) {
      return res.status(404).json({ error: "الطلب غير موجود" });
    }
    const order = await prisma.order.findFirst({
      where: { code, userId: req.customer.id },
      include: { items: true },
    });
    if (!order) return res.status(404).json({ error: "الطلب غير موجود" });
    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    res.json({ order: publicOrder(order, settings) });
  })
);

router.post(
  "/customer/orders/:code/payment-proof",
  customerRequired,
  imageUpload,
  wrap(async (req, res) => {
    const code = String(req.params.code || "").trim().toUpperCase();
    if (!/^M-[A-Z0-9]{4,12}$/.test(code)) {
      return res.status(404).json({ error: "الطلب غير موجود" });
    }
    const order = await prisma.order.findFirst({
      where: { code, userId: req.customer.id },
      select: { id: true, status: true, paymentStatus: true },
    });
    if (!order) return res.status(404).json({ error: "الطلب غير موجود" });
    if (order.status === "cancelled") {
      return res.status(400).json({ error: "الطلب ملغي، مينفعش ترفع صورة تحويل" });
    }
    if (paymentStatusOf(order) === "confirmed") {
      return res.status(400).json({ error: "الدفع متأكد بالفعل، مش محتاج ترفع صورة تانية" });
    }
    if (!req.file) {
      return res.status(400).json({ error: "اختار صورة التحويل الأول" });
    }
    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    if (!settings || settings.paymentEnabled !== true) {
      return res.status(400).json({ error: "الدفع بالتحويل مش مفعّل حالياً، كلم المطبخ" });
    }
    const url = await uploadImage(req.file, { folder: "morikaa/payments", maxSize: 1600 });
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentProofUrl: url,
        paymentProofAt: new Date(),
        paymentStatus: "pending_review",
        paymentConfirmedAt: null,
        paymentRejectedAt: null,
        paymentRejectReason: null,
      },
      include: { items: true },
    });
    res.json({ order: publicOrder(updated, settings) });
  })
);

router.get(
  "/admin/orders",
  adminRequired,
  wrap(async (req, res) => {
    const { status, fulfillment, q } = req.query || {};
    const page = Math.max(1, toInt(req.query.page, 1));
    const pageSize = Math.min(100, Math.max(1, toInt(req.query.pageSize, 20)));
    const where = {};
    if (status) where.status = String(status);
    if (fulfillment) where.fulfillment = String(fulfillment);
    const search = String(q || "").trim();
    if (search) {
      where.OR = [
        { code: { contains: search } },
        { customerName: { contains: search } },
        { customerPhone: { contains: search } },
      ];
    }
    const [total, orders] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          items: true,
          user: { select: { id: true, name: true, phone: true, email: true, address: true } },
        },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    res.json({
      orders,
      page,
      pageSize,
      total,
      pages: Math.max(1, Math.ceil(total / pageSize)),
    });
  })
);

const stageOrder = {
  pickup: ["placed", "preparing", "ready", "delivered"],
  delivery: ["placed", "preparing", "out_for_delivery", "delivered"],
};

router.post(
  "/admin/orders/:id/advance",
  adminRequired,
  wrap(async (req, res) => {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order) return res.status(404).json({ error: "الطلب غير موجود" });
    if (order.status === "cancelled") {
      return res.status(400).json({ error: "الطلب ملغي" });
    }
    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    if (settings && settings.paymentEnabled) {
      const payment = paymentStatusOf(order);
      if (payment === "unpaid" || payment === "pending_review") {
        return res.status(400).json({
          error:
            "الطلب ده مستني تأكيد الدفع الأول. راجع صورة التحويل وأكد الدفع من كارت الطلب، وبعدها حرّك الطلب.",
        });
      }
    }
    const sequence = stageOrder[order.fulfillment] || stageOrder.pickup;
    const index = sequence.indexOf(order.status);
    if (index === -1 || index >= sequence.length - 1) {
      return res.status(400).json({ error: "الطلب وصل لآخر مرحلة" });
    }
    const next = sequence[index + 1];
    const data = { status: next };
    const now = new Date();
    if (next === "preparing") data.preparingAt = now;
    if (next === "ready") data.readyAt = now;
    if (next === "out_for_delivery") data.outForDeliveryAt = now;
    if (next === "delivered") data.deliveredAt = now;
    const updated = await prisma.order.update({ where: { id: order.id }, data });
    await notifyOrderStatus(updated);
    res.json({ order: updated });
  })
);

router.post(
  "/admin/orders/:id/payment/confirm",
  adminRequired,
  wrap(async (req, res) => {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order) return res.status(404).json({ error: "الطلب غير موجود" });
    if (paymentStatusOf(order) === "confirmed") {
      return res.json({ order });
    }
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: "confirmed",
        paymentConfirmedAt: new Date(),
        paymentRejectedAt: null,
        paymentRejectReason: null,
      },
    });
    await notifyPaymentStatus(updated);
    res.json({ order: updated });
  })
);

router.post(
  "/admin/orders/:id/payment/reject",
  adminRequired,
  wrap(async (req, res) => {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order) return res.status(404).json({ error: "الطلب غير موجود" });
    if (paymentStatusOf(order) === "confirmed") {
      return res.status(400).json({ error: "الدفع متأكد بالفعل، مينفعش ترفضه" });
    }
    const reason = String((req.body || {}).reason || "").trim().slice(0, 200);
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: "rejected",
        paymentRejectedAt: new Date(),
        paymentRejectReason: reason || null,
        paymentConfirmedAt: null,
      },
    });
    await notifyPaymentStatus(updated);
    res.json({ order: updated });
  })
);

router.post(
  "/admin/orders/:id/cancel",
  adminRequired,
  wrap(async (req, res) => {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order) return res.status(404).json({ error: "الطلب غير موجود" });
    if (order.status === "cancelled") {
      return res.status(400).json({ error: "الطلب ملغي بالفعل" });
    }
    if (order.status === "delivered") {
      return res.status(400).json({ error: "مينفعش تلغي طلب تم تسليمه" });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const cancelled = await tx.order.update({
        where: { id: order.id },
        data: { status: "cancelled" },
      });
      if (order.couponCode) {
        const coupon = await tx.coupon.findUnique({ where: { code: order.couponCode } });
        if (coupon) {
          const redemption = await tx.couponRedemption.findFirst({
            where: { couponId: coupon.id, orderId: order.id },
          });
          if (redemption) {
            await tx.couponRedemption.delete({ where: { id: redemption.id } });
            await tx.coupon.update({
              where: { id: coupon.id },
              data: { usedCount: { decrement: 1 } },
            });
          }
        }
      }
      return cancelled;
    });
    res.json({ order: updated });
  })
);

router.get(
  "/admin/orders/:id/whatsapp",
  adminRequired,
  wrap(async (req, res) => {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });
    if (!order) return res.status(404).json({ error: "الطلب غير موجود" });
    const phone = String(order.customerPhone || "").replace(/\D/g, "");
    if (!phone) return res.status(400).json({ error: "رقم العميل غير موجود" });
    const lines = [
      `أهلاً ${order.customerName}،`,
      `طلبك رقم ${order.code} — ${statusLabel(order.status)}`,
      ...order.items.map((line) => `• ${line.name} × ${line.quantity} = ${line.lineTotal} جنيه`),
      `الإجمالي: ${order.total} جنيه`,
      order.fulfillment === "pickup" ? "الاستلام من المطبخ." : `التوصيل على: ${order.address || ""}`,
    ];
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(lines.join("\n"))}`;
    if (String(req.query.redirect || "") === "1") {
      if (!url.startsWith("https://wa.me/")) {
        return res.status(400).json({ error: "رابط غير صالح" });
      }
      return res.redirect(url);
    }
    res.json({ url });
  })
);

module.exports = {
  router,
  computeOrderTotals,
  createOrder,
  parseAreas,
  publicOrder,
  statusLabel,
  paymentStatusLabel,
};
