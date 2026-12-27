function handleError(res, err, context) {
  console.error(`[${context}]`, err);
  if (err && err.code === "P2002") {
    return res.status(409).json({ error: "القيمة دي موجودة بالفعل" });
  }
  if (err && err.code === "P2025") {
    return res.status(404).json({ error: "العنصر غير موجود" });
  }
  if (err && err.code === "P2003") {
    return res.status(409).json({ error: "لا يمكن تنفيذ العملية لوجود بيانات مرتبطة" });
  }
  if (err && err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  return res.status(500).json({ error: "حصل خطأ غير متوقع، جرب تاني" });
}

function wrap(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch((err) =>
      handleError(res, err, req.method + " " + req.originalUrl)
    );
  };
}

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

module.exports = { handleError, wrap, httpError };
