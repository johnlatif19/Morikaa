const express = require("express");
const prisma = require("./db");
const { adminRequired } = require("./auth");
const { wrap } = require("./http");
const { TIME_ZONE, startOfDay, startOfMonth, addDays, dayKey } = require("./time");

const router = express.Router();

const PERIODS = ["today", "thisMonth", "lastMonth"];
const PERIOD_LABELS = {
  today: "النهاردة",
  thisMonth: "الشهر ده",
  lastMonth: "الشهر اللي فات",
};
const TOP_LIMIT = 5;
const CHART_DAYS = 30;

function periodWindow(key, now) {
  if (key === "today") {
    const startsAt = startOfDay(now);
    return { startsAt, endsAt: addDays(startsAt, 1) };
  }
  if (key === "lastMonth") {
    return { startsAt: startOfMonth(now, -1), endsAt: startOfMonth(now, 0) };
  }
  return { startsAt: startOfMonth(now, 0), endsAt: startOfMonth(now, 1) };
}

function orderRevenue(order) {
  return Math.max(0, (order.subtotal || 0) - (order.discount || 0));
}

function lineRevenues(order) {
  const lines = order.items || [];
  const subtotal = order.subtotal || 0;
  const discount = Math.max(0, Math.min(order.discount || 0, subtotal));
  if (discount === 0 || subtotal <= 0) return lines.map((line) => line.lineTotal);
  let allocated = 0;
  return lines.map((line, index) => {
    if (index === lines.length - 1) {
      return Math.max(0, line.lineTotal - Math.max(0, discount - allocated));
    }
    const share = Math.round((discount * line.lineTotal) / subtotal);
    allocated += share;
    return Math.max(0, line.lineTotal - share);
  });
}

function unitCostOf(line) {
  if (line.costPrice !== null && line.costPrice !== undefined) return line.costPrice;
  if (line.item && line.item.costPrice !== null && line.item.costPrice !== undefined) {
    return line.item.costPrice;
  }
  return null;
}

function emptySummary() {
  return {
    revenue: 0,
    profitRevenue: 0,
    cogs: 0,
    grossProfit: 0,
    orderCount: 0,
    averageOrderValue: 0,
    deliveryFees: 0,
    totalCollected: 0,
    discounts: 0,
    missingCost: { items: 0, lines: 0, revenue: 0 },
  };
}

function aggregate(orders) {
  const summary = emptySummary();
  const items = new Map();
  const missingNames = new Map();

  for (const order of orders) {
    const revenue = orderRevenue(order);
    const revenues = lineRevenues(order);
    summary.revenue += revenue;
    summary.discounts += order.discount || 0;
    summary.deliveryFees += order.deliveryFee || 0;
    summary.orderCount += 1;

    (order.items || []).forEach((line, index) => {
      const lineRevenue = revenues[index] || 0;
      const unitCost = unitCostOf(line);
      const entry = items.get(line.itemId) || {
        id: line.itemId,
        name: line.name,
        quantity: 0,
        revenue: 0,
        profit: 0,
        hasCost: false,
        missingCost: false,
      };
      entry.quantity += line.quantity;
      entry.revenue += lineRevenue;
      if (unitCost === null) {
        entry.missingCost = true;
        summary.missingCost.lines += 1;
        summary.missingCost.revenue += lineRevenue;
        missingNames.set(line.itemId, line.name);
      } else {
        const lineCost = unitCost * line.quantity;
        entry.hasCost = true;
        entry.profit += lineRevenue - lineCost;
        summary.cogs += lineCost;
        summary.profitRevenue += lineRevenue;
      }
      items.set(line.itemId, entry);
    });
  }

  summary.grossProfit = summary.profitRevenue - summary.cogs;
  summary.totalCollected = summary.revenue + summary.deliveryFees;
  summary.averageOrderValue = summary.orderCount
    ? Math.round(summary.revenue / summary.orderCount)
    : 0;
  summary.missingCost.items = missingNames.size;

  return { summary, items: Array.from(items.values()) };
}

function percentChange(current, previous) {
  if (previous === 0) {
    if (current === 0) return { percent: 0, direction: "flat" };
    return { percent: null, direction: "none" };
  }
  const percent = Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
  if (percent > 0) return { percent, direction: "up" };
  if (percent < 0) return { percent, direction: "down" };
  return { percent: 0, direction: "flat" };
}

function buildChart(orders, now) {
  const buckets = [];
  const byDay = new Map();
  for (let offset = CHART_DAYS - 1; offset >= 0; offset -= 1) {
    const startsAt = addDays(startOfDay(now), -offset);
    const bucket = { day: dayKey(startsAt), revenue: 0, orderCount: 0 };
    buckets.push(bucket);
    byDay.set(bucket.day, bucket);
  }
  for (const order of orders) {
    const bucket = byDay.get(dayKey(order.createdAt));
    if (!bucket) continue;
    bucket.revenue += orderRevenue(order);
    bucket.orderCount += 1;
  }
  const maxRevenue = buckets.reduce((max, bucket) => Math.max(max, bucket.revenue), 0);
  const days = buckets.map((bucket) => ({
    day: bucket.day,
    revenue: bucket.revenue,
    orderCount: bucket.orderCount,
    heightPercent:
      maxRevenue > 0
        ? bucket.revenue > 0
          ? Math.max(3, Math.round((bucket.revenue / maxRevenue) * 100))
          : 0
        : 0,
  }));
  return { daysCount: CHART_DAYS, maxRevenue, days };
}

async function buildReport(now, selected) {
  const windows = {};
  for (const key of PERIODS) windows[key] = periodWindow(key, now);
  const chartStart = addDays(startOfDay(now), -(CHART_DAYS - 1));
  const from = new Date(Math.min(windows.lastMonth.startsAt.getTime(), chartStart.getTime()));
  const to = windows.thisMonth.endsAt;

  const [orders, itemsTotal, missingItems] = await Promise.all([
    prisma.order.findMany({
      where: { status: { not: "cancelled" }, createdAt: { gte: from, lt: to } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        createdAt: true,
        subtotal: true,
        discount: true,
        deliveryFee: true,
        total: true,
        items: {
          select: {
            itemId: true,
            name: true,
            quantity: true,
            lineTotal: true,
            costPrice: true,
            item: { select: { costPrice: true } },
          },
        },
      },
    }),
    prisma.item.count(),
    prisma.item.findMany({
      where: { costPrice: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const periods = {};
  const itemsByPeriod = {};
  for (const key of PERIODS) {
    const window = windows[key];
    const inWindow = orders.filter(
      (order) => order.createdAt >= window.startsAt && order.createdAt < window.endsAt
    );
    const result = aggregate(inWindow);
    itemsByPeriod[key] = result.items;
    periods[key] = {
      key,
      label: PERIOD_LABELS[key],
      startsAt: window.startsAt.toISOString(),
      endsAt: window.endsAt.toISOString(),
      startsOn: dayKey(window.startsAt),
      endsOn: dayKey(addDays(window.endsAt, -1)),
      ...result.summary,
    };
  }

  const selectedItems = itemsByPeriod[selected];
  const byQuantity = selectedItems
    .filter((entry) => entry.quantity > 0)
    .sort((a, b) => b.quantity - a.quantity || b.profit - a.profit)
    .slice(0, TOP_LIMIT)
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      quantity: entry.quantity,
      revenue: entry.revenue,
      profit: entry.profit,
      missingCost: entry.missingCost,
    }));
  const byProfit = selectedItems
    .filter((entry) => entry.hasCost)
    .sort((a, b) => b.profit - a.profit)
    .slice(0, TOP_LIMIT)
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      quantity: entry.quantity,
      revenue: entry.revenue,
      profit: entry.profit,
      missingCost: entry.missingCost,
    }));

  const redemptions = await prisma.couponRedemption.findMany({
    where: {
      createdAt: {
        gte: windows[selected].startsAt,
        lt: windows[selected].endsAt,
      },
    },
    select: { coupon: { select: { code: true } } },
  });
  const couponCounts = new Map();
  for (const redemption of redemptions) {
    const code = redemption.coupon ? redemption.coupon.code : "";
    if (!code) continue;
    couponCounts.set(code, (couponCounts.get(code) || 0) + 1);
  }
  const coupons = Array.from(couponCounts.entries())
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count);

  return {
    timeZone: TIME_ZONE,
    generatedAt: new Date().toISOString(),
    selected: {
      key: selected,
      label: PERIOD_LABELS[selected],
      startsAt: periods[selected].startsAt,
      endsAt: periods[selected].endsAt,
      topByQuantity: byQuantity,
      topByProfit: byProfit,
      coupons,
    },
    periods,
    changes: {
      revenue: percentChange(periods.thisMonth.revenue, periods.lastMonth.revenue),
      grossProfit: percentChange(
        periods.thisMonth.grossProfit,
        periods.lastMonth.grossProfit
      ),
      orderCount: percentChange(
        periods.thisMonth.orderCount,
        periods.lastMonth.orderCount
      ),
    },
    catalogue: {
      itemsTotal,
      itemsMissingCost: missingItems.length,
      missingCostItems: missingItems,
    },
    chart: buildChart(orders, now),
  };
}

router.get(
  "/admin/report",
  adminRequired,
  wrap(async (req, res) => {
    const requested = String(req.query.period || "");
    const selected = PERIODS.includes(requested) ? requested : "thisMonth";
    const report = await buildReport(new Date(), selected);
    res.json(report);
  })
);

module.exports = { router, buildReport, aggregate, percentChange };
