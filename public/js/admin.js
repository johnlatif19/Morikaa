﻿(function () {
  const { api, el } = window.MorikaaAPI;

  async function init() {
    if (!document.querySelector(".admin-tabs")) return;

    try {
      const me = await api("/api/auth/me");
      if (!me.user || (me.user.role !== "owner" && me.user.role !== "editor")) {
        window.location.href = "/login-admin";
        return;
      }
    } catch {
      window.location.href = "/login-admin";
      return;
    }

    document.getElementById("admin-logout").addEventListener("click", async () => {
      await api("/api/auth/logout", { method: "POST" });
      window.location.href = "/login-admin";
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
        loadTab(btn.dataset.tab);
      });
    });

    function loadTab(tab) {
      if (tab === "orders") loadOrders();
      if (tab === "menu") loadMenu();
      if (tab === "categories") loadCategories();
      if (tab === "offers") loadOffers();
      if (tab === "coupons") loadCoupons();
      if (tab === "settings") loadSettings();
      if (tab === "report") loadReport();
    }

    function statusLabel(s) {
      return {
        placed: "تم الطلب",
        preparing: "بيتحضر",
        ready: "جاهز للاستلام",
        out_for_delivery: "خارج للتوصيل",
        delivered: "تم التسليم",
      }[s] || s;
    }

    async function loadOrders() {
      const tab = document.getElementById("tab-orders");
      const r = await api("/api/admin/orders");
      tab.innerHTML = "";
      for (const o of r.orders) {
        tab.appendChild(el("div", { class: "admin-card" }, [
          el("h3", { text: `طلب ${o.code} — ${o.customerName}` }),
          el("div", { text: `${o.customerPhone} — ${o.fulfillment === "pickup" ? "استلام" : "توصيل"}` }),
          el("div", { text: `الإجمالي: ${o.total} جنيه` }),
          el("div", { class: "admin-row" }, [
            el("span", { class: "status-badge " + o.status, text: statusLabel(o.status) }),
            el("button", {
              class: "admin-btn small",
              text: "تقدم مرحلة",
              onClick: async () => {
                try {
                  await api(`/api/admin/orders/${o.id}/advance`, { method: "POST" });
                  loadOrders();
                } catch (e) { alert(e.message); }
              },
            }),
            el("button", {
              class: "admin-btn small secondary",
              text: "واتساب جاهز",
              onClick: async () => {
                const w = await api(`/api/admin/orders/${o.id}/whatsapp`);
                window.open(w.url, "_blank");
              },
            }),
          ]),
        ]));
      }
    }

    async function loadMenu() {
      const tab = document.getElementById("tab-menu");
      const [itemsR, catsR] = await Promise.all([
        api("/api/admin/items"),
        api("/api/admin/categories"),
      ]);
      tab.innerHTML = "";
      tab.appendChild(el("h2", { text: "إضافة صنف" }));
      tab.appendChild(el("div", { class: "admin-card" }, [
        el("div", { class: "admin-row" }, [
          el("input", { id: "item-name", placeholder: "الاسم" }),
          el("input", { id: "item-price", type: "number", placeholder: "السعر" }),
          el("input", { id: "item-unit", placeholder: "الوحدة" }),
          el("select", { id: "item-cat" }, catsR.categories.map((c) =>
            el("option", { value: c.id, text: c.name })
          )),
          el("input", { id: "item-image", type: "file", accept: "image/*" }),
          el("button", {
            class: "admin-btn",
            text: "إضافة",
            onClick: async () => {
              const fd = new FormData();
              fd.append("name", document.getElementById("item-name").value);
              fd.append("price", document.getElementById("item-price").value);
              fd.append("unit", document.getElementById("item-unit").value);
              fd.append("categoryId", document.getElementById("item-cat").value);
              const f = document.getElementById("item-image").files[0];
              if (f) fd.append("image", f);
              try {
                await api("/api/admin/items", { method: "POST", body: fd, headers: {} });
                loadMenu();
              } catch (e) { alert(e.message); }
            },
          }),
        ]),
      ]));
      for (const it of itemsR.items) {
        tab.appendChild(el("div", { class: "admin-card" }, [
          el("h3", { text: it.name }),
          el("div", { text: `${it.price ?? "سعر اليوم"} جنيه — ${it.category.name}` }),
          el("div", { class: "admin-row" }, [
            el("span", { text: `متاح: ${it.visible ? "نعم" : "لا"} — منتهي: ${it.soldOut ? "نعم" : "لا"}` }),
            el("button", {
              class: "admin-btn small secondary",
              text: "تبديل التوفر",
              onClick: async () => {
                await api(`/api/admin/items/${it.id}`, {
                  method: "PUT",
                  body: JSON.stringify({ visible: !it.visible }),
                });
                loadMenu();
              },
            }),
            el("button", {
              class: "admin-btn small secondary",
              text: "تبديل النفاد",
              onClick: async () => {
                await api(`/api/admin/items/${it.id}`, {
                  method: "PUT",
                  body: JSON.stringify({ soldOut: !it.soldOut }),
                });
                loadMenu();
              },
            }),
            el("button", {
              class: "admin-btn small danger",
              text: "حذف",
              onClick: async () => {
                if (!confirm("حذف الصنف؟")) return;
                await api(`/api/admin/items/${it.id}`, { method: "DELETE" });
                loadMenu();
              },
            }),
          ]),
        ]));
      }
    }

    async function loadCategories() {
      const tab = document.getElementById("tab-categories");
      const r = await api("/api/admin/categories");
      tab.innerHTML = "";
      tab.appendChild(el("div", { class: "admin-card" }, [
        el("div", { class: "admin-row" }, [
          el("input", { id: "cat-name", placeholder: "اسم التصنيف" }),
          el("button", {
            class: "admin-btn",
            text: "إضافة",
            onClick: async () => {
              const name = document.getElementById("cat-name").value.trim();
              if (!name) return;
              await api("/api/admin/categories", {
                method: "POST",
                body: JSON.stringify({ name }),
              });
              loadCategories();
            },
          }),
        ]),
      ]));
      for (const c of r.categories) {
        tab.appendChild(el("div", { class: "admin-card" }, [
          el("h3", { text: c.name }),
          el("div", { class: "admin-row" }, [
            el("button", {
              class: "admin-btn small danger",
              text: "حذف",
              onClick: async () => {
                if (!confirm("حذف التصنيف؟")) return;
                await api(`/api/admin/categories/${c.id}`, { method: "DELETE" });
                loadCategories();
              },
            }),
          ]),
        ]));
      }
    }

    async function loadOffers() {
      const tab = document.getElementById("tab-offers");
      const r = await api("/api/admin/offers");
      tab.innerHTML = "";
      tab.appendChild(el("div", { class: "admin-card" }, [
        el("h3", { text: "إضافة عرض" }),
        el("div", { class: "admin-row" }, [
          el("input", { id: "offer-title", placeholder: "العنوان" }),
          el("input", { id: "offer-banner", placeholder: "نص البانر" }),
          el("select", { id: "offer-type" }, [
            el("option", { value: "percent", text: "نسبة" }),
            el("option", { value: "fixed", text: "مبلغ" }),
          ]),
          el("select", { id: "offer-target" }, [
            el("option", { value: "order", text: "الطلب كله" }),
            el("option", { value: "category", text: "تصنيف" }),
            el("option", { value: "item", text: "صنف" }),
          ]),
          el("input", { id: "offer-target-id", placeholder: "ID الهدف" }),
          el("input", { id: "offer-value", type: "number", placeholder: "القيمة" }),
          el("input", { id: "offer-start", type: "datetime-local" }),
          el("input", { id: "offer-end", type: "datetime-local" }),
          el("button", {
            class: "admin-btn",
            text: "إضافة",
            onClick: async () => {
              await api("/api/admin/offers", {
                method: "POST",
                body: JSON.stringify({
                  title: document.getElementById("offer-title").value,
                  bannerText: document.getElementById("offer-banner").value,
                  type: document.getElementById("offer-type").value,
                  targetType: document.getElementById("offer-target").value,
                  targetId: document.getElementById("offer-target-id").value || null,
                  value: Number(document.getElementById("offer-value").value),
                  startsAt: document.getElementById("offer-start").value,
                  endsAt: document.getElementById("offer-end").value,
                }),
              });
              loadOffers();
            },
          }),
        ]),
      ]));
      for (const o of r.offers) {
        tab.appendChild(el("div", { class: "admin-card" }, [
          el("h3", { text: o.title }),
          el("div", { text: `${o.type} ${o.value} — ${o.targetType} — ${o.active ? "نشط" : "متوقف"}` }),
          el("div", { class: "admin-row" }, [
            el("button", {
              class: "admin-btn small secondary",
              text: "تبديل",
              onClick: async () => {
                await api(`/api/admin/offers/${o.id}`, {
                  method: "PUT",
                  body: JSON.stringify({ active: !o.active }),
                });
                loadOffers();
              },
            }),
            el("button", {
              class: "admin-btn small danger",
              text: "حذف",
              onClick: async () => {
                await api(`/api/admin/offers/${o.id}`, { method: "DELETE" });
                loadOffers();
              },
            }),
          ]),
        ]));
      }
    }

    async function loadCoupons() {
      const tab = document.getElementById("tab-coupons");
      const r = await api("/api/admin/coupons");
      tab.innerHTML = "";
      tab.appendChild(el("div", { class: "admin-card" }, [
        el("h3", { text: "إضافة كوبون" }),
        el("div", { class: "admin-row" }, [
          el("input", { id: "cp-code", placeholder: "الكود" }),
          el("select", { id: "cp-type" }, [
            el("option", { value: "percent", text: "نسبة" }),
            el("option", { value: "fixed", text: "مبلغ" }),
          ]),
          el("input", { id: "cp-value", type: "number", placeholder: "القيمة" }),
          el("input", { id: "cp-min", type: "number", placeholder: "أقل طلب" }),
          el("input", { id: "cp-max", type: "number", placeholder: "أقصى استخدام" }),
          el("input", { id: "cp-expires", type: "datetime-local" }),
          el("button", {
            class: "admin-btn",
            text: "إضافة",
            onClick: async () => {
              await api("/api/admin/coupons", {
                method: "POST",
                body: JSON.stringify({
                  code: document.getElementById("cp-code").value,
                  type: document.getElementById("cp-type").value,
                  value: Number(document.getElementById("cp-value").value),
                  minOrder: Number(document.getElementById("cp-min").value) || 0,
                  maxUses: Number(document.getElementById("cp-max").value) || null,
                  expiresAt: document.getElementById("cp-expires").value || null,
                }),
              });
              loadCoupons();
            },
          }),
        ]),
      ]));
      for (const c of r.coupons) {
        tab.appendChild(el("div", { class: "admin-card" }, [
          el("h3", { text: c.code }),
          el("div", { text: `${c.type} ${c.value} — استخدم ${c.usedCount}${c.maxUses ? "/" + c.maxUses : ""}` }),
          el("div", { class: "admin-row" }, [
            el("button", {
              class: "admin-btn small secondary",
              text: "تبديل",
              onClick: async () => {
                await api(`/api/admin/coupons/${c.id}`, {
                  method: "PUT",
                  body: JSON.stringify({ active: !c.active }),
                });
                loadCoupons();
              },
            }),
            el("button", {
              class: "admin-btn small danger",
              text: "حذف",
              onClick: async () => {
                await api(`/api/admin/coupons/${c.id}`, { method: "DELETE" });
                loadCoupons();
              },
            }),
          ]),
        ]));
      }
    }

    async function loadSettings() {
      const tab = document.getElementById("tab-settings");
      const r = await api("/api/admin/settings");
      const s = r.settings;
      tab.innerHTML = "";
      tab.appendChild(el("div", { class: "admin-card" }, [
        el("div", { class: "admin-row" }, [
          el("input", { id: "s-wa", value: s.whatsappNumber || "", placeholder: "واتساب" }),
          el("input", { id: "s-min", type: "number", value: s.minOrder || 0, placeholder: "أقل طلب" }),
          el("input", { id: "s-fee", type: "number", value: s.deliveryFee || 0, placeholder: "رسوم التوصيل" }),
          el("label", {}, [
            el("input", { id: "s-pickup", type: "checkbox", checked: s.pickupEnabled ? "checked" : null }),
            " استلام",
          ]),
          el("label", {}, [
            el("input", { id: "s-delivery", type: "checkbox", checked: s.deliveryEnabled ? "checked" : null }),
            " توصيل",
          ]),
          el("label", {}, [
            el("input", { id: "s-pause", type: "checkbox", checked: s.pauseOrders ? "checked" : null }),
            " إيقاف الطلبات",
          ]),
          el("button", {
            class: "admin-btn",
            text: "حفظ",
            onClick: async () => {
              await api("/api/admin/settings", {
                method: "PUT",
                body: JSON.stringify({
                  whatsappNumber: document.getElementById("s-wa").value,
                  minOrder: Number(document.getElementById("s-min").value),
                  deliveryFee: Number(document.getElementById("s-fee").value),
                  pickupEnabled: document.getElementById("s-pickup").checked,
                  deliveryEnabled: document.getElementById("s-delivery").checked,
                  pauseOrders: document.getElementById("s-pause").checked,
                }),
              });
              alert("تم الحفظ");
            },
          }),
        ]),
      ]));
    }

    async function loadReport() {
      const tab = document.getElementById("tab-report");
      const r = await api("/api/admin/report");
      tab.innerHTML = "";
      tab.appendChild(el("div", { class: "admin-card" }, [
        el("h3", { text: "تقرير اليوم" }),
        el("div", { text: `عدد الطلبات: ${r.ordersToday}` }),
        el("div", { text: `الإيرادات: ${r.revenueToday} جنيه` }),
        el("h3", { text: "أكثر 5 أصناف" }),
        ...r.top5.map((t) => el("div", { text: `${t.name} — ${t.qty}` })),
        el("h3", { text: "كوبونات مستخدمة" }),
        ...r.couponsUsed.map((c) => el("div", { text: `${c.coupon.code}` })),
      ]));
    }

    loadTab("orders");
  }

  document.addEventListener("DOMContentLoaded", init);
})();