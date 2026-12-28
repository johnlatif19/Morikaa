const TIME_ZONE = "Africa/Cairo";

const zoneFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function partsInZone(date) {
  const parts = {};
  for (const part of zoneFormatter.formatToParts(date)) parts[part.type] = part.value;
  return parts;
}

function offsetMs(date) {
  const parts = partsInZone(date);
  const hour = parts.hour === "24" ? "00" : parts.hour;
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return asUtc - date.getTime();
}

function startOfDayInZone(year, month, day) {
  const utcMidnight = Date.UTC(year, month - 1, day);
  const firstPass = utcMidnight - offsetMs(new Date(utcMidnight));
  return new Date(utcMidnight - offsetMs(new Date(firstPass)));
}

function startOfDay(date) {
  const parts = partsInZone(date);
  return startOfDayInZone(Number(parts.year), Number(parts.month), Number(parts.day));
}

function startOfToday() {
  return startOfDay(new Date());
}

function startOfMonth(date, monthOffset = 0) {
  const parts = partsInZone(date);
  const base = new Date(
    Date.UTC(Number(parts.year), Number(parts.month) - 1 + monthOffset, 1)
  );
  return startOfDayInZone(base.getUTCFullYear(), base.getUTCMonth() + 1, 1);
}

function addDays(date, days) {
  const parts = partsInZone(date);
  const base = new Date(
    Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + days)
  );
  return startOfDayInZone(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate());
}

function dayKey(date) {
  const parts = partsInZone(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

module.exports = {
  TIME_ZONE,
  partsInZone,
  offsetMs,
  startOfDay,
  startOfToday,
  startOfMonth,
  addDays,
  dayKey,
};
