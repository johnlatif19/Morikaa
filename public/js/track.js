(function () {
  const { api, el } = window.MorikaaAPI;
  const REFRESH_MS = 20000;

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
    const searchBox = document.getElementById("track-search");
    if (!searchBox) return;

    const loading = document.getElementById("track-loading");
    const content = document.getElementById("track-content");
    const searchForm = document.getElementById("track-form");
    const searchInput = document.getElementById("track-code-input");
    const searchMessage = document.getElementById("track-search-message");
    const segments = window.location.pathname.split("/").filter(Boolean);
    const code = segments.length > 1 ? decodeURIComponent(segments[segments.length - 1]) : "";

    if (!code) {
      searchBox.classList.remove("hidden");
      searchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const typed = searchInput.value.trim().toUpperCase();
        if (!typed) {
          searchMessage.textContent = "اكتب رقم الطلب الأول";
          return;
        }
        window.location.href = `/track/${encodeURIComponent(typed)}`;
      });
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
        const result = await api(`/api/public/track/${encodeURIComponent(code)}`);
        renderTrack(result.order);
        loading.classList.add("hidden");
        content.classList.remove("hidden");
        if (["delivered", "cancelled"].includes(result.order.status) && timer) {
          clearInterval(timer);
          stopped = true;
        }
      } catch (err) {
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
    }

    await load();
    if (!stopped) timer = setInterval(load, REFRESH_MS);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
