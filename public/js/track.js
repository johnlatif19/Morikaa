(function () {
  const { api, el } = window.MorikaaAPI;

  async function init() {
    const loading = document.getElementById("track-loading");
    if (!loading) return;

    const content = document.getElementById("track-content");
    const code = decodeURIComponent(window.location.pathname.split("/").pop() || "");
    if (!code) {
      loading.textContent = "رقم الطلب غير موجود";
      return;
    }

    async function load() {
      try {
        const r = await api(`/api/public/track/${encodeURIComponent(code)}`);
        renderTrack(r.order);
        loading.classList.add("hidden");
        content.classList.remove("hidden");
      } catch {
        loading.textContent = "لم يتم العثور على الطلب";
      }
    }

    function renderTrack(order) {
      document.getElementById("track-code").textContent = `طلب ${order.code}`;
      document.getElementById("track-customer").textContent = order.customerName;

      const seq = order.fulfillment === "delivery"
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

      const currentIdx = seq.findIndex((s) => s.key === order.status);
      const timeline = document.getElementById("track-timeline");
      timeline.innerHTML = "";
      seq.forEach((s, i) => {
        const done = i <= currentIdx;
        const current = i === currentIdx;
        const step = el("div", {
          class: `timeline-step ${done ? "done" : ""} ${current ? "current" : ""}`,
        }, [
          el("div", { class: "timeline-dot", text: done ? "✓" : "" }),
          el("div", { class: "timeline-info" }, [
            el("div", { class: "timeline-label", text: s.label }),
            el("div", {
              class: "timeline-time",
              text: s.time ? new Date(s.time).toLocaleString("ar-EG") : "",
            }),
          ]),
        ]);
        timeline.appendChild(step);
      });

      const itemsEl = document.getElementById("track-items");
      itemsEl.innerHTML = "";
      for (const it of order.items) {
        itemsEl.appendChild(el("div", { class: "track-item" }, [
          el("span", { text: `${it.name} × ${it.quantity}` }),
          el("span", { text: `${it.lineTotal} جنيه` }),
        ]));
      }
      document.getElementById("track-total").textContent = `الإجمالي: ${order.total} جنيه`;

      const wa = document.getElementById("track-whatsapp");
      wa.href = `https://wa.me/201272642615?text=${encodeURIComponent(`طلب ${order.code}`)}`;
    }

    await load();
    setInterval(load, 20000);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
