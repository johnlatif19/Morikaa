const express = require("express");
const cloudinary = require("cloudinary").v2;
const multer = require("multer");
const prisma = require("./db");
const { adminRequired, ownerRequired } = require("./auth");

const router = express.Router();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    const ok = ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype);
    cb(null, ok);
  },
});

function toInt(v, fallback = 0) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

router.get("/public/menu", async (req, res) => {
  try {
    const categories = await prisma.category.findMany({
      where: { visible: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        items: {
          where: { visible: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        },
      },
    });
    const settings = await prisma.settings.findUnique({
      where: { id: "singleton" },
    });
    const now = new Date();
    const offers = await prisma.offer.findMany({
      where: { active: true, startsAt: { lte: now }, endsAt: { gte: now } },
      orderBy: { createdAt: "desc" },
    });
    res.json({ categories, settings, offers });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/admin/categories", adminRequired, async (req, res) => {
  const categories = await prisma.category.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  res.json({ categories });
});

router.post("/admin/categories", adminRequired, async (req, res) => {
  try {
    const { name, sortOrder, visible } = req.body || {};
    if (!name) return res.status(400).json({ error: "Name required" });
    const c = await prisma.category.create({
      data: {
        name: String(name),
        sortOrder: toInt(sortOrder, 0),
        visible: visible !== false,
      },
    });
    res.json({ category: c });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.put("/admin/categories/:id", adminRequired, async (req, res) => {
  try {
    const { name, sortOrder, visible } = req.body || {};
    const data = {};
    if (name !== undefined) data.name = String(name);
    if (sortOrder !== undefined) data.sortOrder = toInt(sortOrder, 0);
    if (visible !== undefined) data.visible = !!visible;
    const c = await prisma.category.update({
      where: { id: req.params.id },
      data,
    });
    res.json({ category: c });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.delete("/admin/categories/:id", adminRequired, async (req, res) => {
  try {
    await prisma.category.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/admin/items", adminRequired, async (req, res) => {
  const items = await prisma.item.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { category: true },
  });
  res.json({ items });
});

router.post(
  "/admin/items",
  adminRequired,
  upload.single("image"),
  async (req, res) => {
    try {
      const { name, description, price, unit, categoryId, priceToday, visible, soldOut, sortOrder } = req.body || {};
      if (!name || !categoryId) return res.status(400).json({ error: "Missing fields" });
      const isPriceToday = priceToday === "true" || priceToday === true;
      let imageUrl = null;
      if (req.file) {
        const uploaded = await new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: "morikaa/items", resource_type: "image" },
            (err, result) => (err ? reject(err) : resolve(result))
          );
          stream.end(req.file.buffer);
        });
        imageUrl = uploaded.secure_url;
      }
      const item = await prisma.item.create({
        data: {
          name: String(name),
          description: description ? String(description) : null,
          price: isPriceToday ? null : toInt(price, 0),
          priceToday: isPriceToday,
          unit: unit ? String(unit) : null,
          imageUrl,
          visible: visible !== "false" && visible !== false,
          soldOut: soldOut === "true" || soldOut === true,
          sortOrder: toInt(sortOrder, 0),
          categoryId: String(categoryId),
        },
      });
      res.json({ item });
    } catch {
      res.status(500).json({ error: "Server error" });
    }
  }
);

router.put(
  "/admin/items/:id",
  adminRequired,
  upload.single("image"),
  async (req, res) => {
    try {
      const { name, description, price, unit, categoryId, priceToday, visible, soldOut, sortOrder } = req.body || {};
      const data = {};
      if (name !== undefined) data.name = String(name);
      if (description !== undefined) data.description = description ? String(description) : null;
      if (unit !== undefined) data.unit = unit ? String(unit) : null;
      if (categoryId !== undefined) data.categoryId = String(categoryId);
      if (visible !== undefined) data.visible = visible !== "false" && visible !== false;
      if (soldOut !== undefined) data.soldOut = soldOut === "true" || soldOut === true;
      if (sortOrder !== undefined) data.sortOrder = toInt(sortOrder, 0);
      if (priceToday !== undefined) {
        const isPriceToday = priceToday === "true" || priceToday === true;
        data.priceToday = isPriceToday;
        data.price = isPriceToday ? null : toInt(price, 0);
      } else if (price !== undefined) {
        data.price = toInt(price, 0);
      }
      if (req.file) {
        const uploaded = await new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: "morikaa/items", resource_type: "image" },
            (err, result) => (err ? reject(err) : resolve(result))
          );
          stream.end(req.file.buffer);
        });
        data.imageUrl = uploaded.secure_url;
      }
      const item = await prisma.item.update({
        where: { id: req.params.id },
        data,
      });
      res.json({ item });
    } catch {
      res.status(500).json({ error: "Server error" });
    }
  }
);

router.delete("/admin/items/:id", adminRequired, async (req, res) => {
  try {
    await prisma.item.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/admin/offers", adminRequired, async (req, res) => {
  const offers = await prisma.offer.findMany({
    orderBy: { createdAt: "desc" },
  });
  res.json({ offers });
});

router.post("/admin/offers", adminRequired, async (req, res) => {
  try {
    const { title, bannerText, type, targetType, targetId, value, startsAt, endsAt, active } = req.body || {};
    if (!title || !type || !targetType || value === undefined) {
      return res.status(400).json({ error: "Missing fields" });
    }
    const offer = await prisma.offer.create({
      data: {
        title: String(title),
        bannerText: String(bannerText || title),
        type: String(type),
        targetType: String(targetType),
        targetId: targetId ? String(targetId) : null,
        value: toInt(value, 0),
        startsAt: new Date(startsAt),
        endsAt: new Date(endsAt),
        active: active !== false,
      },
    });
    res.json({ offer });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.put("/admin/offers/:id", adminRequired, async (req, res) => {
  try {
    const { title, bannerText, type, targetType, targetId, value, startsAt, endsAt, active } = req.body || {};
    const data = {};
    if (title !== undefined) data.title = String(title);
    if (bannerText !== undefined) data.bannerText = String(bannerText);
    if (type !== undefined) data.type = String(type);
    if (targetType !== undefined) data.targetType = String(targetType);
    if (targetId !== undefined) data.targetId = targetId ? String(targetId) : null;
    if (value !== undefined) data.value = toInt(value, 0);
    if (startsAt !== undefined) data.startsAt = new Date(startsAt);
    if (endsAt !== undefined) data.endsAt = new Date(endsAt);
    if (active !== undefined) data.active = !!active;
    const offer = await prisma.offer.update({
      where: { id: req.params.id },
      data,
    });
    res.json({ offer });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.delete("/admin/offers/:id", adminRequired, async (req, res) => {
  try {
    await prisma.offer.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/admin/coupons", adminRequired, async (req, res) => {
  const coupons = await prisma.coupon.findMany({
    orderBy: { createdAt: "desc" },
  });
  res.json({ coupons });
});

router.post("/admin/coupons", adminRequired, async (req, res) => {
  try {
    const { code, type, value, minOrder, maxUses, expiresAt, active } = req.body || {};
    if (!code || !type || value === undefined) {
      return res.status(400).json({ error: "Missing fields" });
    }
    const coupon = await prisma.coupon.create({
      data: {
        code: String(code).toUpperCase(),
        type: String(type),
        value: toInt(value, 0),
        minOrder: toInt(minOrder, 0),
        maxUses: maxUses ? toInt(maxUses, null) : null,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        active: active !== false,
      },
    });
    res.json({ coupon });
  } catch (e) {
    if (e.code === "P2002") return res.status(409).json({ error: "Code exists" });
    res.status(500).json({ error: "Server error" });
  }
});

router.put("/admin/coupons/:id", adminRequired, async (req, res) => {
  try {
    const { type, value, minOrder, maxUses, expiresAt, active } = req.body || {};
    const data = {};
    if (type !== undefined) data.type = String(type);
    if (value !== undefined) data.value = toInt(value, 0);
    if (minOrder !== undefined) data.minOrder = toInt(minOrder, 0);
    if (maxUses !== undefined) data.maxUses = maxUses ? toInt(maxUses, null) : null;
    if (expiresAt !== undefined) data.expiresAt = expiresAt ? new Date(expiresAt) : null;
    if (active !== undefined) data.active = !!active;
    const coupon = await prisma.coupon.update({
      where: { id: req.params.id },
      data,
    });
    res.json({ coupon });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.delete("/admin/coupons/:id", adminRequired, async (req, res) => {
  try {
    await prisma.coupon.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/admin/settings", adminRequired, async (req, res) => {
  let settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
  if (!settings) {
    settings = await prisma.settings.create({ data: { id: "singleton" } });
  }
  res.json({ settings });
});

router.put("/admin/settings", ownerRequired, async (req, res) => {
  try {
    const { whatsappNumber, minOrder, deliveryFee, deliveryMode, deliveryAreas, pickupEnabled, deliveryEnabled, pauseOrders, hours } = req.body || {};
    const data = {};
    if (whatsappNumber !== undefined) data.whatsappNumber = String(whatsappNumber);
    if (minOrder !== undefined) data.minOrder = toInt(minOrder, 0);
    if (deliveryFee !== undefined) data.deliveryFee = toInt(deliveryFee, 0);
    if (deliveryMode !== undefined) data.deliveryMode = String(deliveryMode);
    if (deliveryAreas !== undefined) data.deliveryAreas = deliveryAreas ? JSON.stringify(deliveryAreas) : null;
    if (pickupEnabled !== undefined) data.pickupEnabled = !!pickupEnabled;
    if (deliveryEnabled !== undefined) data.deliveryEnabled = !!deliveryEnabled;
    if (pauseOrders !== undefined) data.pauseOrders = !!pauseOrders;
    if (hours !== undefined) data.hours = hours ? JSON.stringify(hours) : null;
    let settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    if (!settings) {
      settings = await prisma.settings.create({ data: { id: "singleton", ...data } });
    } else {
      settings = await prisma.settings.update({ where: { id: "singleton" }, data });
    }
    res.json({ settings });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/admin/report", adminRequired, async (req, res) => {
  try {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const ordersToday = await prisma.order.findMany({
      where: { createdAt: { gte: start } },
      include: { items: true },
    });
    const revenueToday = ordersToday.reduce((s, o) => s + o.total, 0);
    const ordersCount = ordersToday.length;
    const itemCounts = {};
    for (const o of ordersToday) {
      for (const it of o.items) {
        itemCounts[it.name] = (itemCounts[it.name] || 0) + it.quantity;
      }
    }
    const top5 = Object.entries(itemCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, qty]) => ({ name, qty }));
    const couponsUsed = await prisma.couponRedemption.findMany({
      where: { createdAt: { gte: start } },
      include: { coupon: true },
    });
    res.json({ ordersToday: ordersCount, revenueToday, top5, couponsUsed });
  } catch {
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = { router };