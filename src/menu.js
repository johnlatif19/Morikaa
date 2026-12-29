const express = require("express");
const cloudinary = require("cloudinary").v2;
const multer = require("multer");
const FileType = require("file-type");
const prisma = require("./db");
const { adminRequired, ownerRequired } = require("./auth");
const { config } = require("./env");
const { wrap, httpError } = require("./http");

const router = express.Router();

if (config.cloudinaryEnabled) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(req, file, cb) {
    if (!ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      return cb(
        httpError(400, "صيغة الصورة غير مدعومة، استخدم JPG أو PNG أو WEBP")
      );
    }
    return cb(null, true);
  },
});

function imageUpload(req, res, next) {
  upload.single("image")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "حجم الصورة أكبر من 5 ميجا" });
    }
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error("[upload]", err);
    return res.status(400).json({ error: "تعذر رفع الصورة" });
  });
}

function toInt(value, fallback = 0) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBool(value) {
  return value === true || value === "true" || value === "1" || value === 1;
}

function publicSettings(settings) {
  if (!settings) return null;
  return {
    whatsappNumber: settings.whatsappNumber,
    minOrder: settings.minOrder,
    deliveryFee: settings.deliveryFee,
    deliveryMode: settings.deliveryMode,
    deliveryAreas: settings.deliveryAreas,
    pickupEnabled: settings.pickupEnabled,
    deliveryEnabled: settings.deliveryEnabled,
    pauseOrders: settings.pauseOrders,
    hours: settings.hours,
  };
}

async function uploadImage(file) {
  if (!config.cloudinaryEnabled) {
    throw httpError(
      503,
      "رفع الصور مش مفعّل. لازم تضيف CLOUDINARY_CLOUD_NAME و CLOUDINARY_API_KEY و CLOUDINARY_API_SECRET في إعدادات النشر"
    );
  }

  const detected = await FileType.fromBuffer(file.buffer);
  const allowedFormats = ["jpg", "png", "webp"];
  if (!detected || !allowedFormats.includes(detected.ext)) {
    throw httpError(400, "محتوى الملف مش صورة صالحة");
  }

  const uploaded = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "morikaa/items",
        resource_type: "image",
        allowed_formats: allowedFormats,
        transformation: [{ width: 1200, height: 1200, crop: "limit" }],
      },
      (err, result) => (err ? reject(err) : resolve(result))
    );
    stream.end(file.buffer);
  });
  return uploaded.secure_url;
}

function validateItemInput(body, isUpdate) {
  const data = {};
  if (body.name !== undefined || !isUpdate) {
    const name = String(body.name || "").trim();
    if (name.length < 1 || name.length > 80) {
      return { error: "اسم الصنف مطلوب (80 حرف كحد أقصى)" };
    }
    data.name = name;
  }
  if (body.description !== undefined || !isUpdate) {
    const description = String(body.description || "").trim();
    if (description.length > 300) return { error: "الوصف طويل أوي" };
    data.description = description || null;
  }
  if (body.unit !== undefined || !isUpdate) {
    const unit = String(body.unit || "").trim();
    if (unit.length > 30) return { error: "الوحدة طويلة أوي" };
    data.unit = unit || null;
  }
  if (body.categoryId !== undefined || !isUpdate) {
    const categoryId = String(body.categoryId || "").trim();
    if (!categoryId) return { error: "اختار التصنيف" };
    data.categoryId = categoryId;
  }
  if (body.priceToday !== undefined) {
    const priceToday = toBool(body.priceToday);
    data.priceToday = priceToday;
    if (priceToday) {
      data.price = null;
    } else {
      const price = toInt(body.price, -1);
      if (price < 0) return { error: "اكتب سعر صحيح" };
      data.price = price;
    }
  } else if (body.price !== undefined) {
    const price = toInt(body.price, -1);
    if (price < 0) return { error: "اكتب سعر صحيح" };
    data.price = price;
  } else if (!isUpdate) {
    return { error: "اكتب سعر الصنف أو اختار سعر اليوم" };
  }
  if (body.costPrice !== undefined) {
    const rawCost = String(body.costPrice).trim();
    if (rawCost === "") {
      data.costPrice = null;
    } else {
      const costPrice = toInt(rawCost, -1);
      if (costPrice < 0) return { error: "سعر التكلفة لازم يكون صفر أو أكتر" };
      data.costPrice = costPrice;
    }
  }
  if (body.visible !== undefined || !isUpdate) {
    data.visible = body.visible === undefined ? true : toBool(body.visible);
  }
  if (body.soldOut !== undefined || !isUpdate) {
    data.soldOut = body.soldOut === undefined ? false : toBool(body.soldOut);
  }
  if (body.sortOrder !== undefined) data.sortOrder = toInt(body.sortOrder, 0);
  return { data };
}

router.get(
  "/public/menu",
  wrap(async (req, res) => {
    const q = String(req.query.q || "").trim();
    const itemWhere = { visible: true };
    if (q) {
      itemWhere.OR = [
        { name: { contains: q } },
        { description: { contains: q } },
        { category: { name: { contains: q } } },
      ];
    }
    const categories = await prisma.category.findMany({
      where: { visible: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        items: {
          where: itemWhere,
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            description: true,
            price: true,
            priceToday: true,
            unit: true,
            imageUrl: true,
            visible: true,
            soldOut: true,
            sortOrder: true,
            categoryId: true,
            createdAt: true,
          },
        },
      },
    });
    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    const now = new Date();
    const offers = await prisma.offer.findMany({
      where: { active: true, startsAt: { lte: now }, endsAt: { gte: now } },
      orderBy: { createdAt: "desc" },
    });
    res.json({
      categories: q ? categories.filter((category) => category.items.length > 0) : categories,
      settings: publicSettings(settings),
      offers,
    });
  })
);

router.get(
  "/public/settings",
  wrap(async (req, res) => {
    const settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    res.json({ settings: publicSettings(settings) });
  })
);

router.get(
  "/admin/categories",
  adminRequired,
  wrap(async (req, res) => {
    const categories = await prisma.category.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    res.json({ categories });
  })
);

router.post(
  "/admin/categories",
  adminRequired,
  wrap(async (req, res) => {
    const { name, sortOrder, visible } = req.body || {};
    const cleanName = String(name || "").trim();
    if (!cleanName) return res.status(400).json({ error: "اسم التصنيف مطلوب" });
    if (cleanName.length > 60) return res.status(400).json({ error: "اسم التصنيف طويل أوي" });
    const category = await prisma.category.create({
      data: {
        name: cleanName,
        sortOrder: toInt(sortOrder, 0),
        visible: visible === undefined ? true : toBool(visible),
      },
    });
    res.json({ category });
  })
);

router.put(
  "/admin/categories/:id",
  adminRequired,
  wrap(async (req, res) => {
    const { name, sortOrder, visible } = req.body || {};
    const data = {};
    if (name !== undefined) {
      const cleanName = String(name).trim();
      if (!cleanName) return res.status(400).json({ error: "اسم التصنيف مطلوب" });
      if (cleanName.length > 60) return res.status(400).json({ error: "اسم التصنيف طويل أوي" });
      data.name = cleanName;
    }
    if (sortOrder !== undefined) data.sortOrder = toInt(sortOrder, 0);
    if (visible !== undefined) data.visible = toBool(visible);
    const category = await prisma.category.update({ where: { id: req.params.id }, data });
    res.json({ category });
  })
);

router.delete(
  "/admin/categories/:id",
  adminRequired,
  wrap(async (req, res) => {
    const itemsCount = await prisma.item.count({ where: { categoryId: req.params.id } });
    if (itemsCount > 0) {
      return res.status(400).json({ error: "التصنيف فيه أصناف، انقلها أو احذفها الأول" });
    }
    await prisma.category.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  })
);

router.get(
  "/admin/items",
  adminRequired,
  wrap(async (req, res) => {
    const items = await prisma.item.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { category: true },
    });
    res.json({ items });
  })
);

router.post(
  "/admin/items",
  adminRequired,
  imageUpload,
  wrap(async (req, res) => {
    const { data, error } = validateItemInput(req.body || {}, false);
    if (error) return res.status(400).json({ error });
    const category = await prisma.category.findUnique({ where: { id: data.categoryId } });
    if (!category) return res.status(400).json({ error: "التصنيف غير موجود" });
    if (req.file) data.imageUrl = await uploadImage(req.file);
    const item = await prisma.item.create({ data });
    res.json({ item });
  })
);

router.put(
  "/admin/items/:id",
  adminRequired,
  imageUpload,
  wrap(async (req, res) => {
    const existing = await prisma.item.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "الصنف غير موجود" });
    const { data, error } = validateItemInput(req.body || {}, true);
    if (error) return res.status(400).json({ error });
    if (data.categoryId) {
      const category = await prisma.category.findUnique({ where: { id: data.categoryId } });
      if (!category) return res.status(400).json({ error: "التصنيف غير موجود" });
    }
    if (req.file) data.imageUrl = await uploadImage(req.file);
    if (toBool(req.body?.removeImage)) data.imageUrl = null;
    const item = await prisma.item.update({ where: { id: req.params.id }, data });
    res.json({ item });
  })
);

router.delete(
  "/admin/items/:id",
  adminRequired,
  wrap(async (req, res) => {
    await prisma.item.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  })
);

router.get(
  "/admin/offers",
  adminRequired,
  wrap(async (req, res) => {
    const offers = await prisma.offer.findMany({ orderBy: { createdAt: "desc" } });
    res.json({ offers });
  })
);

function validateOfferInput(body, isUpdate) {
  const data = {};
  if (body.title !== undefined || !isUpdate) {
    const title = String(body.title || "").trim();
    if (!title) return { error: "عنوان العرض مطلوب" };
    data.title = title;
    data.bannerText = String(body.bannerText || title).trim().slice(0, 120) || title;
  } else if (body.bannerText !== undefined) {
    data.bannerText = String(body.bannerText).trim().slice(0, 120);
  }
  if (body.type !== undefined || !isUpdate) {
    const type = String(body.type || "");
    if (!["percent", "fixed"].includes(type)) return { error: "نوع الخصم غير صحيح" };
    data.type = type;
  }
  if (body.targetType !== undefined || !isUpdate) {
    const targetType = String(body.targetType || "");
    if (!["order", "category", "item"].includes(targetType)) {
      return { error: "هدف العرض غير صحيح" };
    }
    data.targetType = targetType;
  }
  if (body.targetId !== undefined || !isUpdate) {
    data.targetId = body.targetId ? String(body.targetId) : null;
  }
  if (body.value !== undefined || !isUpdate) {
    const value = toInt(body.value, -1);
    if (value <= 0) return { error: "قيمة العرض لازم تكون أكبر من صفر" };
    if ((data.type || body.type) === "percent" && value > 100) {
      return { error: "النسبة لازم تكون 100 أو أقل" };
    }
    data.value = value;
  }
  if (body.startsAt !== undefined || !isUpdate) {
    const startsAt = body.startsAt ? new Date(body.startsAt) : null;
    if (!startsAt || Number.isNaN(startsAt.getTime())) {
      return { error: "تاريخ بداية العرض غير صحيح" };
    }
    data.startsAt = startsAt;
  }
  if (body.endsAt !== undefined || !isUpdate) {
    const endsAt = body.endsAt ? new Date(body.endsAt) : null;
    if (!endsAt || Number.isNaN(endsAt.getTime())) {
      return { error: "تاريخ نهاية العرض غير صحيح" };
    }
    data.endsAt = endsAt;
  }
  if (body.active !== undefined || !isUpdate) {
    data.active = body.active === undefined ? true : toBool(body.active);
  }
  return { data };
}

async function checkOfferTarget(data) {
  if (data.targetType === "category") {
    if (!data.targetId) return "اختار التصنيف";
    const category = await prisma.category.findUnique({ where: { id: data.targetId } });
    if (!category) return "التصنيف غير موجود";
  }
  if (data.targetType === "item") {
    if (!data.targetId) return "اختار الصنف";
    const item = await prisma.item.findUnique({ where: { id: data.targetId } });
    if (!item) return "الصنف غير موجود";
  }
  return null;
}

router.post(
  "/admin/offers",
  adminRequired,
  wrap(async (req, res) => {
    const { data, error } = validateOfferInput(req.body || {}, false);
    if (error) return res.status(400).json({ error });
    const targetError = await checkOfferTarget(data);
    if (targetError) return res.status(400).json({ error: targetError });
    if (data.startsAt >= data.endsAt) {
      return res.status(400).json({ error: "تاريخ النهاية لازم يكون بعد البداية" });
    }
    const offer = await prisma.offer.create({ data });
    res.json({ offer });
  })
);

router.put(
  "/admin/offers/:id",
  adminRequired,
  wrap(async (req, res) => {
    const existing = await prisma.offer.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "العرض غير موجود" });
    const { data, error } = validateOfferInput(req.body || {}, true);
    if (error) return res.status(400).json({ error });
    const merged = { ...existing, ...data };
    const targetError = await checkOfferTarget(merged);
    if (targetError) return res.status(400).json({ error: targetError });
    if (merged.startsAt >= merged.endsAt) {
      return res.status(400).json({ error: "تاريخ النهاية لازم يكون بعد البداية" });
    }
    const offer = await prisma.offer.update({ where: { id: req.params.id }, data });
    res.json({ offer });
  })
);

router.delete(
  "/admin/offers/:id",
  adminRequired,
  wrap(async (req, res) => {
    await prisma.offer.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  })
);

router.get(
  "/admin/coupons",
  adminRequired,
  wrap(async (req, res) => {
    const coupons = await prisma.coupon.findMany({ orderBy: { createdAt: "desc" } });
    res.json({ coupons });
  })
);

router.post(
  "/admin/coupons",
  adminRequired,
  wrap(async (req, res) => {
    const { code, type, value, minOrder, maxUses, expiresAt, active } = req.body || {};
    const cleanCode = String(code || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,24}$/.test(cleanCode)) {
      return res.status(400).json({ error: "الكود لازم حروف إنجليزي وأرقام، من 2 لـ 24" });
    }
    if (!["percent", "fixed"].includes(String(type))) {
      return res.status(400).json({ error: "نوع الخصم غير صحيح" });
    }
    const amount = toInt(value, -1);
    if (amount <= 0) return res.status(400).json({ error: "قيمة الخصم لازم أكبر من صفر" });
    if (type === "percent" && amount > 100) {
      return res.status(400).json({ error: "النسبة لازم تكون 100 أو أقل" });
    }
    const expires = expiresAt ? new Date(expiresAt) : null;
    if (expiresAt && (!expires || Number.isNaN(expires.getTime()))) {
      return res.status(400).json({ error: "تاريخ الانتهاء غير صحيح" });
    }
    const coupon = await prisma.coupon.create({
      data: {
        code: cleanCode,
        type: String(type),
        value: amount,
        minOrder: Math.max(0, toInt(minOrder, 0)),
        maxUses: maxUses ? Math.max(1, toInt(maxUses, 1)) : null,
        expiresAt: expires,
        active: active === undefined ? true : toBool(active),
      },
    });
    res.json({ coupon });
  })
);

router.put(
  "/admin/coupons/:id",
  adminRequired,
  wrap(async (req, res) => {
    const { type, value, minOrder, maxUses, expiresAt, active } = req.body || {};
    const existing = await prisma.coupon.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "الكوبون غير موجود" });
    const data = {};
    if (type !== undefined) {
      if (!["percent", "fixed"].includes(String(type))) {
        return res.status(400).json({ error: "نوع الخصم غير صحيح" });
      }
      data.type = String(type);
    }
    if (value !== undefined) {
      const amount = toInt(value, -1);
      if (amount <= 0) return res.status(400).json({ error: "قيمة الخصم لازم أكبر من صفر" });
      const effectiveType = data.type || existing.type;
      if (effectiveType === "percent" && amount > 100) {
        return res.status(400).json({ error: "النسبة لازم تكون 100 أو أقل" });
      }
      data.value = amount;
    }
    if (minOrder !== undefined) data.minOrder = Math.max(0, toInt(minOrder, 0));
    if (maxUses !== undefined) data.maxUses = maxUses ? Math.max(1, toInt(maxUses, 1)) : null;
    if (expiresAt !== undefined) {
      const expires = expiresAt ? new Date(expiresAt) : null;
      if (expiresAt && (!expires || Number.isNaN(expires.getTime()))) {
        return res.status(400).json({ error: "تاريخ الانتهاء غير صحيح" });
      }
      data.expiresAt = expires;
    }
    if (active !== undefined) data.active = toBool(active);
    const coupon = await prisma.coupon.update({ where: { id: req.params.id }, data });
    res.json({ coupon });
  })
);

router.delete(
  "/admin/coupons/:id",
  adminRequired,
  wrap(async (req, res) => {
    await prisma.coupon.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  })
);

router.get(
  "/admin/settings",
  adminRequired,
  wrap(async (req, res) => {
    let settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    if (!settings) settings = await prisma.settings.create({ data: { id: "singleton" } });
    res.json({ settings });
  })
);

function validateAreas(value) {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return { error: "صيغة مناطق التوصيل غير صحيحة" };
    }
  }
  if (parsed === null) return { areas: null };
  if (!Array.isArray(parsed)) return { error: "صيغة مناطق التوصيل غير صحيحة" };
  if (parsed.length > 60) return { error: "عدد المناطق كبير أوي" };
  const areas = [];
  for (const entry of parsed) {
    const name = String(entry?.name || "").trim();
    const fee = toInt(entry?.fee, -1);
    if (!name) return { error: "كل منطقة لازم يكون لها اسم" };
    if (name.length > 60) return { error: "اسم المنطقة طويل أوي" };
    if (fee < 0) return { error: "رسوم التوصيل لازم تكون صفر أو أكثر" };
    areas.push({ name, fee });
  }
  return { areas };
}

router.put(
  "/admin/settings",
  ownerRequired,
  wrap(async (req, res) => {
    const {
      whatsappNumber,
      minOrder,
      deliveryFee,
      deliveryMode,
      deliveryAreas,
      pickupEnabled,
      deliveryEnabled,
      pauseOrders,
      hours,
    } = req.body || {};
    const data = {};
    if (whatsappNumber !== undefined) {
      const digits = String(whatsappNumber).replace(/\D/g, "");
      if (digits.length < 8 || digits.length > 15) {
        return res.status(400).json({ error: "رقم الواتساب غير صحيح" });
      }
      data.whatsappNumber = digits;
    }
    if (minOrder !== undefined) data.minOrder = Math.max(0, toInt(minOrder, 0));
    if (deliveryFee !== undefined) data.deliveryFee = Math.max(0, toInt(deliveryFee, 0));
    if (deliveryMode !== undefined) {
      const mode = String(deliveryMode);
      if (!["fixed", "area"].includes(mode)) {
        return res.status(400).json({ error: "طريقة حساب التوصيل غير صحيحة" });
      }
      data.deliveryMode = mode;
    }
    if (deliveryAreas !== undefined) {
      const { areas, error } = validateAreas(deliveryAreas);
      if (error) return res.status(400).json({ error });
      data.deliveryAreas = areas && areas.length > 0 ? JSON.stringify(areas) : null;
    }
    if (pickupEnabled !== undefined) data.pickupEnabled = toBool(pickupEnabled);
    if (deliveryEnabled !== undefined) data.deliveryEnabled = toBool(deliveryEnabled);
    if (pauseOrders !== undefined) data.pauseOrders = toBool(pauseOrders);
    if (hours !== undefined) data.hours = hours ? JSON.stringify(hours) : null;

    const effectiveMode = data.deliveryMode || "fixed";
    if (effectiveMode === "area") {
      const stored =
        data.deliveryAreas !== undefined
          ? data.deliveryAreas
          : (await prisma.settings.findUnique({ where: { id: "singleton" } }))?.deliveryAreas;
      let list = [];
      if (stored) {
        try {
          list = JSON.parse(stored);
        } catch {
          list = [];
        }
      }
      if (!Array.isArray(list) || list.length === 0) {
        return res.status(400).json({ error: "أضف منطقة توصيل واحدة على الأقل قبل الحفظ" });
      }
    }

    let settings = await prisma.settings.findUnique({ where: { id: "singleton" } });
    if (!settings) {
      settings = await prisma.settings.create({ data: { id: "singleton", ...data } });
    } else {
      settings = await prisma.settings.update({ where: { id: "singleton" }, data });
    }
    res.json({ settings });
  })
);

module.exports = { router };