function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  let local = digits;
  if (local.startsWith("00")) local = local.slice(2);
  if (local.startsWith("20")) local = local.slice(2);
  else if (local.startsWith("0")) local = local.slice(1);
  if (!/^1[0125]\d{8}$/.test(local)) return null;
  return `20${local}`;
}

module.exports = { normalizePhone };
