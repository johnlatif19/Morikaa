(function () {
  const { api, el } = window.MorikaaAPI;

  function formatPhone(value) {
    const digits = String(value || "").replace(/\D/g, "");
    if (digits.startsWith("20") && digits.length === 12) return `0${digits.slice(2)}`;
    return digits;
  }

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("ar-EG");
  }

  async function init() {
    const list = document.getElementById("orders-list");
    if (!list) return;

    const loading = document.getElementById("orders-loading");
    const message = document.getElementById("orders-message");
    const customerLine = document.getElementById("orders-customer");

    document.getElementById("orders-logout").addEventListener("click", async () => {
      try {
        await api("/api/customer/logout", { method: "POST" });
      } catch {}
      window.location.href = "/login?next=/orders";
    });

    let customer = null;
    try {
      const session = await api("/api/customer/me");
      customer = session.customer || null;
    } catch (err) {
      message.textContent = err.message;
      return;
    }

    if (!customer) {
      window.location.replace("/login?next=/orders");
      return;
    }

    customerLine.textContent = `${customer.name} — ${formatPhone(customer.phone)}`;

    loading.classList.remove("hidden");

    let orders = [];
    try {
      const data = await api("/api/customer/orders");
      orders = data.orders || [];
    } catch (err) {
      if (err.status === 401) {
        window.location.replace("/login?next=/orders");
        return;
      }
      loading.classList.add("hidden");
      message.textContent = err.message;
      return;
    }

    loading.classList.add("hidden");

    if (orders.length === 0) {
      list.appendChild(
        el("div", { class: "orders-empty" }, [
          el("p", { text: "مفيش طلبات لسه." }),
          el("a", { class: "btn btn-primary", href: "/", text: "اطلب من المنيو" }),
        ])
      );
      return;
    }

    for (const order of orders) {
      list.appendChild(
        el("div", { class: "order-card" }, [
          el("div", { class: "order-card-head" }, [
            el("h3", { text: `طلب ${order.code}` }),
            el("span", {
              class: `status-badge ${order.status}`,
              text: order.statusLabel || order.status,
            }),
          ]),
          el("div", {
            class: "order-card-meta",
            text: `${formatDate(order.createdAt)} — ${
              order.fulfillment === "pickup" ? "استلام من المطبخ" : "توصيل"
            }`,
          }),
          el("div", { class: "order-card-meta", text: `${order.itemCount} صنف` }),
          el("div", { class: "order-card-foot" }, [
            el("strong", { text: `${order.total} جنيه` }),
            el("a", {
              class: "btn btn-outline",
              href: `/track/${encodeURIComponent(order.code)}`,
              text: "تتبع الطلب",
            }),
          ]),
        ])
      );
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
