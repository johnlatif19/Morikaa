const cloudinary = require("cloudinary").v2;
const multer = require("multer");
const FileType = require("file-type");
const { config } = require("./env");
const { httpError } = require("./http");

if (config.cloudinaryEnabled) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ALLOWED_FORMATS = ["jpg", "png", "webp"];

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

async function uploadImage(file, options = {}) {
  if (!config.cloudinaryEnabled) {
    throw httpError(
      503,
      "رفع الصور مش مفعّل. لازم تضيف CLOUDINARY_CLOUD_NAME و CLOUDINARY_API_KEY و CLOUDINARY_API_SECRET في إعدادات النشر"
    );
  }

  const folder = String(options.folder || "morikaa/items");
  const maxSize = Number(options.maxSize) > 0 ? Number(options.maxSize) : 1200;

  const detected = await FileType.fromBuffer(file.buffer);
  if (!detected || !ALLOWED_FORMATS.includes(detected.ext)) {
    throw httpError(400, "محتوى الملف مش صورة صالحة");
  }

  const uploaded = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: "image",
        allowed_formats: ALLOWED_FORMATS,
        transformation: [{ width: maxSize, height: maxSize, crop: "limit" }],
      },
      (err, result) => (err ? reject(err) : resolve(result))
    );
    stream.end(file.buffer);
  });
  return uploaded.secure_url;
}

module.exports = { imageUpload, uploadImage, ALLOWED_IMAGE_TYPES };
