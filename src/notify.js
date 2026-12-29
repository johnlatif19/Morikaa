const { config } = require("./env");
const { sendEmail, parseSender, isValidAddress } = require("./email");

const TELEGRAM_TIMEOUT_MS = 5000;
const TELEGRAM_MAX_TEXT = 3800;

function fulfillmentLabel(fulfillment) {
  return fulfillment === "delivery" ? "توصيل" : "استلام من المطبخ";
}

function money(value) {
  return `${Number(value || 0).toLocaleString("en-US")} جنيه`;
}

function orderLines(order) {
  return (order.items || []).map(
    (line) => `${line.name} × ${line.quantity} = ${money(line.lineTotal)}`
  );
}

function buildTelegramText(order) {
  const lines = [
    `طلب جديد — ${order.code}`,
    `العميل: ${order.customerName}`,
    `الموبايل: ${order.customerPhone}`,
    `نوع الطلب: ${fulfillmentLabel(order.fulfillment)}`,
  ];
  if (order.fulfillment === "delivery" && order.address) {
    lines.push(`العنوان: ${order.address}`);
  }
  lines.push("");
  for (const line of orderLines(order)) lines.push(`• ${line}`);
  lines.push("");
  lines.push(`الإجمالي: ${money(order.total)}`);
  if (order.notes) lines.push(`ملاحظات: ${order.notes}`);
  const text = lines.join("\n");
  return text.length > TELEGRAM_MAX_TEXT ? `${text.slice(0, TELEGRAM_MAX_TEXT)}…` : text;
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildOrderEmail(order) {
  const subject = `طلب جديد ${order.code} — ${money(order.total)}`;
  const itemRows = (order.items || [])
    .map(
      (line) => `<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #e6d5b8;">${escapeHtml(line.name)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e6d5b8;text-align:center;">${escapeHtml(
          line.quantity
        )}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e6d5b8;text-align:start;">${escapeHtml(
          money(line.lineTotal)
        )}</td>
      </tr>`
    )
    .join("");
  const addressRow =
    order.fulfillment === "delivery"
      ? `<tr><td style="padding:4px 0;color:#7a5c62;">العنوان</td><td style="padding:4px 0;">${escapeHtml(
          order.address || ""
        )}</td></tr>`
      : "";
  const notesRow = order.notes
    ? `<p style="margin:12px 0 0;font-size:14px;"><b>ملاحظات:</b> ${escapeHtml(order.notes)}</p>`
    : "";
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#FBF3E4;font-family:'Cairo',Tahoma,Arial,sans-serif;color:#2a1a1d;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e6d5b8;border-radius:12px;padding:24px;">
    <h1 style="margin:0 0 4px;color:#6B1F2A;font-size:22px;">طلب جديد</h1>
    <p style="margin:0 0 16px;color:#7a5c62;font-size:13px;">Morikaa — أكل بيتي بطعم تحفة</p>
    <p style="margin:0 0 12px;font-size:18px;font-weight:700;color:#6B1F2A;">${escapeHtml(order.code)}</p>
    <table style="width:100%;font-size:14px;border-collapse:collapse;">
      <tr><td style="padding:4px 0;color:#7a5c62;">العميل</td><td style="padding:4px 0;">${escapeHtml(
        order.customerName
      )}</td></tr>
      <tr><td style="padding:4px 0;color:#7a5c62;">الموبايل</td><td style="padding:4px 0;" dir="ltr">${escapeHtml(
        order.customerPhone
      )}</td></tr>
      <tr><td style="padding:4px 0;color:#7a5c62;">نوع الطلب</td><td style="padding:4px 0;">${escapeHtml(
        fulfillmentLabel(order.fulfillment)
      )}</td></tr>
      ${addressRow}
    </table>
    <table style="width:100%;font-size:14px;border-collapse:collapse;margin-top:16px;">
      <thead>
        <tr style="background:#FBF3E4;">
          <th style="padding:6px 8px;text-align:start;">الصنف</th>
          <th style="padding:6px 8px;">الكمية</th>
          <th style="padding:6px 8px;text-align:start;">الإجمالي</th>
        </tr>
      </thead>
      <tbody>${itemRows}</tbody>
    </table>
    <p style="margin:16px 0 0;font-size:16px;"><b>الإجمالي:</b> ${escapeHtml(money(order.total))}</p>
    ${notesRow}
  </div>
</body>
</html>`;
  const text = [
    `طلب جديد — ${order.code}`,
    `العميل: ${order.customerName}`,
    `الموبايل: ${order.customerPhone}`,
    `نوع الطلب: ${fulfillmentLabel(order.fulfillment)}`,
    order.fulfillment === "delivery" && order.address ? `العنوان: ${order.address}` : "",
    "",
    ...orderLines(order),
    "",
    `الإجمالي: ${money(order.total)}`,
    order.notes ? `ملاحظات: ${order.notes}` : "",
  ]
    .filter((line) => line !== "")
    .join("\n");
  return { subject, html, text };
}

function telegramTarget() {
  const token = String(config.telegramBotToken || "").trim();
  const chatId = String(config.telegramChatId || "").trim();
  if (!token || !chatId) return null;
  return { token, chatId };
}

async function notifyTelegram(order) {
  const target = telegramTarget();
  if (!target) return { skipped: true };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TELEGRAM_TIMEOUT_MS);
  try {
    const response = await fetch(`https://api.telegram.org/bot${target.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: target.chatId,
        text: buildTelegramText(order),
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Telegram responded ${response.status}`);
    }
    return { sent: true };
  } finally {
    clearTimeout(timer);
  }
}

function notificationRecipient() {
  const raw = String(config.emailNotification || "").trim() || config.emailFrom;
  const parsed = parseSender(raw);
  if (!isValidAddress(parsed.email)) return null;
  return parsed;
}

async function notifyEmail(order) {
  if (!config.smtpEnabled) return { skipped: true };
  const recipient = notificationRecipient();
  if (!recipient) return { skipped: true };
  const { subject, html, text } = buildOrderEmail(order);
  await sendEmail({ to: recipient.email, subject, html, text });
  return { sent: true };
}

function notifyNewOrder(order) {
  const channels = [
    ["telegram", notifyTelegram],
    ["email", notifyEmail],
  ];
  Promise.allSettled(channels.map(([, task]) => task(order))).then((results) => {
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        const reason =
          (result.reason && (result.reason.message || result.reason.code)) || "unknown";
        console.error(`[notify] ${channels[index][0]} notification failed for ${order.code}: ${reason}`);
      }
    });
  }).catch((err) => {
    console.error(`[notify] order notification crashed for ${order.code}`, err);
  });
}

module.exports = { notifyNewOrder, buildTelegramText, buildOrderEmail };
