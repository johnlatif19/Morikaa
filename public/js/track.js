(function () {
  const { api, el } = window.MorikaaAPI;
  const REFRESH_MS = 20000;

  let installPrompt = null;

  function isIosDevice() {
    return (
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  }

  function isInstalled() {
    return (
      navigator.standalone === true ||
      Boolean(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
    );
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    const button = document.getElementById("track-install");
    if (button && !isInstalled()) button.classList.remove("hidden");
  });

  const PAYMENT_LABELS = {
    unpaid: "لم يتم الدفع",
    pending_review: "بانتظار تأكيد الدفع",
    confirmed: "تم تأكيد الدفع",
    rejected: "الدفع مرفوض",
  };

  function paymentLabel(status) {
    return PAYMENT_LABELS[status] || PAYMENT_LABELS.unpaid;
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

  async function init() {
    const content = document.getElementById("track-content");
    if (!content) return;

    const loading = document.getElementById("track-loading");
    const segments = window.location.pathname.split("/").filter(Boolean);
    const code = segments.length > 1 ? decodeURIComponent(segments[segments.length - 1]) : "";

    if (!code) {
      window.location.replace("/orders");
      return;
    }

    loading.classList.remove("hidden");

    let timer = null;
    let stopped = false;

    try {
      const config = await api("/api/public/settings");
      const number = String(config.settings?.whatsappNumber || "").replace(/\D/g, "");
      if (number) {
        document.getElementById("track-whatsapp").href = `https://wa.me/${number}`;
      }
    } catch {
      document.getElementById("track-whatsapp").classList.add("hidden");
    }

    async function load() {
      try {
        const result = await api(`/api/customer/orders/${encodeURIComponent(code)}`);
        renderTrack(result.order);
        loading.classList.add("hidden");
        content.classList.remove("hidden");
        if (["delivered", "cancelled"].includes(result.order.status) && timer) {
          clearInterval(timer);
          stopped = true;
        }
      } catch (err) {
        if (err.status === 401) {
          stopped = true;
          if (timer) clearInterval(timer);
          window.location.replace(
            `/login?next=${encodeURIComponent(`/track/${encodeURIComponent(code)}`)}`
          );
          return;
        }
        if (!stopped) {
          loading.classList.remove("hidden");
          loading.textContent = err.status === 404 ? "مفيش طلب بالرقم ده" : err.message;
          content.classList.add("hidden");
        }
      }
    }

    function renderTrack(order) {
      document.getElementById("track-code").textContent = `طلب ${order.code}`;
      document.getElementById("track-customer").textContent = `أهلاً ${order.firstName}`;
      document.getElementById("track-status").textContent = statusLabel(order.status);

      const sequence =
        order.fulfillment === "delivery"
          ? [
              { key: "placed", label: "تم الطلب", time: order.placedAt },
              { key: "preparing", label: "بيتحضر", time: order.preparingAt },
              { key: "out_for_delivery", label: "خارج للتوصيل", time: order.outForDeliveryAt },
              { key: "delivered", label: "تم التسليم", time: order.deliveredAt },
            ]
          : [
              { key: "placed", label: "تم الطلب", time: order.placedAt },
              { key: "preparing", label: "بيتحضر", time: order.preparingAt },
              { key: "ready", label: "جاهز للاستلام", time: order.readyAt },
              { key: "delivered", label: "تم التسليم", time: order.deliveredAt },
            ];

      if (order.status === "cancelled") {
        sequence.push({ key: "cancelled", label: "تم إلغاء الطلب", time: order.cancelledAt });
      }

      const currentIndex = sequence.findIndex((step) => step.key === order.status);
      const timeline = document.getElementById("track-timeline");
      timeline.innerHTML = "";
      sequence.forEach((step, index) => {
        const done = currentIndex === -1 ? false : index <= currentIndex;
        const current = index === currentIndex;
        timeline.appendChild(
          el("div", { class: `timeline-step ${done ? "done" : ""} ${current ? "current" : ""}` }, [
            el("div", { class: "timeline-dot", text: done ? "✓" : "" }),
            el("div", { class: "timeline-info" }, [
              el("div", { class: "timeline-label", text: step.label }),
              el("div", {
                class: "timeline-time",
                text: step.time ? new Date(step.time).toLocaleString("ar-EG") : "",
              }),
            ]),
          ])
        );
      });

      const itemsEl = document.getElementById("track-items");
      itemsEl.innerHTML = "";
      for (const line of order.items) {
        itemsEl.appendChild(
          el("div", { class: "track-item" }, [
            el("span", { text: `${line.name} × ${line.quantity}` }),
            el("span", { text: `${line.lineTotal} جنيه` }),
          ])
        );
      }
      document.getElementById("track-total").textContent = `الإجمالي: ${order.total} جنيه`;
      renderPayment(order);
    }

    function renderPayment(order) {
      const box = document.getElementById("track-payment");
      if (!box) return;
      const paymentStatus = order.paymentStatus || "unpaid";
      const show = Boolean(order.paymentEnabled) || paymentStatus !== "unpaid";
      box.classList.toggle("hidden", !show);
      if (!show) return;
      const badge = document.getElementById("track-payment-status");
      badge.textContent = paymentLabel(paymentStatus);
      badge.className = `payment-badge ${paymentStatus}`;
      const payLink = document.getElementById("track-pay");
      const needsPayment = paymentStatus !== "confirmed";
      payLink.classList.toggle("hidden", !needsPayment);
      payLink.href = `/pay?code=${encodeURIComponent(order.code)}`;
    }

    function urlBase64ToUint8Array(base64String) {
      const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
      const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
      const raw = atob(base64);
      const output = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
      return output;
    }

    async function savePushSubscription(subscription) {
      await api("/api/customer/push/subscribe", {
        method: "POST",
        body: JSON.stringify({ subscription }),
      });
    }

    function setupInstall() {
      const button = document.getElementById("track-install");
      const sheet = document.getElementById("track-install-sheet");
      const close = document.getElementById("track-install-close");
      if (!button) return;
      if (isInstalled()) return;
      if (isIosDevice() || installPrompt) button.classList.remove("hidden");
      window.addEventListener("appinstalled", () => {
        installPrompt = null;
        button.classList.add("hidden");
        if (sheet) sheet.classList.add("hidden");
      });
      button.addEventListener("click", async () => {
        if (installPrompt) {
          const prompt = installPrompt;
          installPrompt = null;
          button.classList.add("hidden");
          prompt.prompt();
          await prompt.userChoice.catch(() => {});
          return;
        }
        if (sheet) sheet.classList.remove("hidden");
      });
      if (close && sheet) {
        close.addEventListener("click", () => sheet.classList.add("hidden"));
      }
    }

    async function setupPush() {
      const button = document.getElementById("track-push-enable");
      const hint = document.getElementById("track-push-hint");
      if (!button) return;
      let publicKey = "";
      try {
        const result = await api("/api/public/push-key");
        publicKey = String(result.publicKey || "");
      } catch {
        return;
      }
      if (!publicKey) return;
      const supported =
        "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) {
        // iOS only allows web push once the site is added to the Home Screen.
        if (hint && isIosDevice() && !isInstalled()) hint.classList.remove("hidden");
        return;
      }
      let registration = null;
      try {
        registration = await navigator.serviceWorker.register("/sw.js");
      } catch {
        return;
      }
      let existing = null;
      try {
        existing = await registration.pushManager.getSubscription();
      } catch {
        existing = null;
      }
      if (existing) {
        savePushSubscription(existing).catch(() => {});
        return;
      }
      if (Notification.permission === "denied") return;
      button.classList.remove("hidden");
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          const permission = await Notification.requestPermission();
          if (permission !== "granted") {
            button.classList.add("hidden");
            return;
          }
          const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey),
          });
          await savePushSubscription(subscription);
          button.classList.add("hidden");
        } catch {
          button.disabled = false;
          button.textContent = "مقدرناش نفعّل الإشعارات، جرب تاني";
        }
      });
    }

    await load();
    setupInstall();
    setupPush().catch(() => {});
    if (!stopped) timer = setInterval(load, REFRESH_MS);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
