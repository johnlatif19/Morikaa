(function () {
  const { api } = window.MorikaaAPI;

  const PAYMENT_LABELS = {
    unpaid: "لم يتم الدفع",
    pending_review: "بانتظار تأكيد الدفع",
    confirmed: "تم تأكيد الدفع",
    rejected: "الدفع مرفوض",
  };

  function paymentLabel(status) {
    return PAYMENT_LABELS[status] || PAYMENT_LABELS.unpaid;
  }

  function codeFromUrl() {
    const params = new URLSearchParams(window.location.search);
    return String(params.get("code") || "").trim().toUpperCase();
  }

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("ar-EG");
  }

  async function init() {
    const content = document.getElementById("pay-content");
    if (!content) return;

    const code = codeFromUrl();
    if (!code) {
      window.location.replace("/orders");
      return;
    }

    const loading = document.getElementById("pay-loading");
    const message = document.getElementById("pay-message");
    const form = document.getElementById("pay-form");
    const fileInput = document.getElementById("pay-file");
    const fileName = document.getElementById("pay-file-name");
    const submitButton = document.getElementById("pay-submit");
    const formHint = document.getElementById("pay-form-hint");
    const statusBadge = document.getElementById("pay-status");
    const disabledBox = document.getElementById("pay-disabled");
    const detailsBox = document.getElementById("pay-details");
    const nameRow = document.getElementById("pay-name-row");
    const noteBox = document.getElementById("pay-note");
    const reasonBox = document.getElementById("pay-reason");

    let customer = null;
    try {
      const session = await api("/api/customer/me");
      customer = session.customer || null;
    } catch {
      customer = null;
    }
    if (!customer) {
      window.location.replace(
        `/login?next=${encodeURIComponent(`/pay?code=${encodeURIComponent(code)}`)}`
      );
      return;
    }

    loading.classList.remove("hidden");

    function render(order) {
      document.getElementById("pay-title").textContent = `الدفع بالتحويل — ${order.code}`;
      document.getElementById("pay-order").textContent = `الإجمالي ${order.total} جنيه — ${
        order.fulfillment === "delivery" ? "توصيل" : "استلام من المطبخ"
      }`;
      statusBadge.textContent = paymentLabel(order.paymentStatus);
      statusBadge.className = `pay-status ${order.paymentStatus}`;

      document.getElementById("pay-amount").textContent = `${order.total} جنيه`;
      document.getElementById("pay-number").textContent = order.paymentNumber || "—";
      document.getElementById("pay-name").textContent = order.paymentName || "";
      nameRow.classList.toggle("hidden", !order.paymentName);
      if (order.paymentNote) {
        noteBox.textContent = order.paymentNote;
        noteBox.classList.remove("hidden");
      } else {
        noteBox.classList.add("hidden");
      }

      if (order.paymentStatus === "rejected" && order.paymentRejectReason) {
        reasonBox.textContent = `الدفع مرفوض: ${order.paymentRejectReason}`;
        reasonBox.classList.remove("hidden");
      } else if (order.paymentStatus === "rejected") {
        reasonBox.textContent = "الدفع مرفوض. ارفع صورة التحويل تاني أو كلم المطبخ.";
        reasonBox.classList.remove("hidden");
      } else {
        reasonBox.classList.add("hidden");
      }

      const paymentOn = Boolean(order.paymentEnabled);
      disabledBox.classList.toggle("hidden", paymentOn);
      detailsBox.classList.toggle("hidden", !paymentOn);

      const confirmed = order.paymentStatus === "confirmed";
      form.classList.toggle("hidden", !paymentOn || confirmed);
      submitButton.disabled = false;
      submitButton.textContent = "ابعت صورة التحويل";

      if (order.paymentStatus === "pending_review") {
        formHint.textContent = `وصلت صورة التحويل${order.paymentProofAt ? ` (${formatDate(order.paymentProofAt)})` : ""}، مستنيين تأكيد المطبخ. لو الصورة غلط ارفع واحدة تانية.`;
      } else if (confirmed) {
        formHint.textContent = "";
      } else {
        formHint.textContent = "بعد ما تحوّل، ارفع صورة التحويل هنا والمطبخ هيأكد الدفع.";
      }
    }

    async function load() {
      try {
        const result = await api(`/api/customer/orders/${encodeURIComponent(code)}`);
        render(result.order);
        loading.classList.add("hidden");
        content.classList.remove("hidden");
        message.textContent = "";
      } catch (err) {
        if (err.status === 401) {
          window.location.replace(
            `/login?next=${encodeURIComponent(`/pay?code=${encodeURIComponent(code)}`)}`
          );
          return;
        }
        loading.classList.add("hidden");
        message.textContent = err.status === 404 ? "مفيش طلب بالرقم ده" : err.message;
        content.classList.add("hidden");
      }
    }

    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      fileName.textContent = file ? file.name : "مفيش صورة مختارة";
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        message.textContent = "اختار صورة التحويل الأول";
        return;
      }
      message.textContent = "";
      submitButton.disabled = true;
      submitButton.textContent = "بيتبعت...";
      const formData = new FormData();
      formData.append("image", file);
      try {
        const result = await api(
          `/api/customer/orders/${encodeURIComponent(code)}/payment-proof`,
          { method: "POST", body: formData }
        );
        render(result.order);
        fileInput.value = "";
        fileName.textContent = "مفيش صورة مختارة";
        message.className = "message success";
        message.textContent = "وصلت صورة التحويل، مستنيين تأكيد المطبخ.";
      } catch (err) {
        message.className = "message";
        message.textContent = err.message;
        submitButton.disabled = false;
        submitButton.textContent = "ابعت صورة التحويل";
      }
    });

    await load();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
