(function () {
  const API = "";
  let csrfToken = "";

  function getCookie(name) {
    const m = document.cookie.match(new RegExp("(^| )" + name + "=([^;]+)"));
    return m ? decodeURIComponent(m[2]) : "";
  }

  function ensureCsrf() {
    csrfToken = getCookie("csrf_token");
  }

  async function api(path, opts = {}) {
    ensureCsrf();
    const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    if (opts.method && opts.method !== "GET") {
      headers["X-CSRF-Token"] = csrfToken;
    }
    const res = await fetch(API + path, {
      credentials: "include",
      ...opts,
      headers,
    });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      const err = new Error(data.error || "Request failed");
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function el(tag, attrs = {}, children = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k === "html") e.innerHTML = v;
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    for (const c of [].concat(children)) {
      if (c === null || c === undefined) continue;
      e.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return e;
  }

  const page = document.body.className;

  if (document.getElementById("login-form")) initLogin();
  if (document.getElementById("register-form")) initRegister();
  if (document.getElementById("admin-login-form")) initAdminLogin();
  if (document.getElementById("menu-container")) initHome();
  if (document.getElementById("track-content")) initTrack();
  if (document.querySelector(".admin-tabs")) initAdmin();

  function initLogin() {
    const form = document.getElementById("login-form");
    const msg = document.getElementById("login-message");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.textContent = "";
      try {
        await api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({
            email: document.getElementById("email").value,
            password: document.getElementById("password").value,
          }),
        });
        window.location.href = "/";
      } catch (err) {
        msg.textContent = err.message;
      }
    });
  }

  function initRegister() {
    const form = document.getElementById("register-form");
    const msg = document.getElementById("register-message");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.textContent = "";
      try {
        await api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({
            name: document.getElementById("reg-name").value,
            email: document.getElementById("reg-email").value,
            password: document.getElementById("reg-password").value,
            phone: document.getElementById("reg-phone").value,
          }),
        });
        window.location.href = "/";
      } catch (err) {
        msg.textContent = err.message;
      }
    });
  }

  function initAdminLogin() {
    const form = document.getElementById("admin-login-form");
    const msg = document.getElementById("admin-login-message");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.textContent = "";
      try {
        await api("/api/auth/admin/login", {
          method: "POST",
          body: JSON.stringify({
            email: document.getElementById("admin-email").value,
            password: document.getElementById("admin-password").value,
          }),
        });
        window.location.href = "/dashboard-admin.html";
      } catch (err) {
        msg.textContent = err.message;
      }
    });
  }

  async function initHome() {
    const menuContainer = document.getElementById("menu-container");
    const searchInput = document.getElementById("search-input");
    const offerBanner = document.getElementById("offer-banner");
    const cartPanel = document.getElementById("cart-panel");
    const cartToggle = document.getElementById("cart-toggle");
    const cartCount = document.getElementById("cart-count");
    const cartItemsEl = document.getElementById("cart-items");
    const cartSubtotal = document.getElementById("cart-subtotal");
    const cartDiscount = document.getElementById("cart-discount");
    const cartDelivery = document.getElementById("cart-delivery");
    const cartTotal = document.getElementById("cart-total");
    const couponInput = document.getElementById("coupon-input");
    const submitBtn = document.getElementById("submit-order");
    const cartMessage = document.getElementById("cart-message");
    const addressLabel = document.getElementById("address-label");
    const addressInput = document.getElementById("customer-address");
    const closeCart = document.getElementById("close-cart");
    const whatsappLink = document.getElementById("whatsapp-link");

    let cart = [];
    let menuData = { categories: [], settings: null, offers: [] };

    try {
      menuData = await api("/api/public/menu");
    } catch {
      menuContainer.textContent = "تعذر تحميل المنيو";
      return;
    }

    if (menuData.offers && menuData.offers.length > 0) {
      offerBanner.textContent = menuData.offers[0].bannerText || menuData.offers[0].title;
      offerBanner.classList.remove("hidden");
    }

    if (menuData.settings?.whatsappNumber) {
      const num = String(menuData.settings.whatsappNumber).replace(/\D/g, "");
      whatsappLink.href = `https://wa.me/${num}`;
    }

    try {
      const me = await api("/api/auth/me");
      if (me.user) {
        document.getElementById("login-link").classList.add("hidden");
        document.getElementById("logout-btn").classList.remove("hidden");
        document.getElementById("customer-name").value = me.user.name || "";
        document.getElementById("customer-phone").value = me.user.phone || "";
      }
    } catch {}
    document.getElementById("logout-btn").addEventListener("click", async () => {
      await api("/api/auth/logout", { method: "POST" });
      window.location.reload();
    });

    function renderMenu(filter = "") {
      menuContainer.innerHTML = "";
      const q = filter.trim().toLowerCase();
      for (const cat of menuData.categories) {
        const items = cat.items.filter((it) => !q || it.name.toLowerCase().includes(q));
        if (items.length === 0) continue;
        const block = el("div", { class: "category-block" }, [
          el("h2", { class: "category-title", text: cat.name }),
          el("div", { class: "items-grid" }, items.map(renderItem)),
        ]);
        menuContainer.appendChild(block);
      }
    }

    function renderItem(item) {
      const card = el("div", { class: `item-card ${item.soldOut ? "sold-out" : ""}` });
      if (item.imageUrl) {
        card.appendChild(el("img", { class: "item-image", src: item.imageUrl, alt: item.name, loading: "lazy" }));
      } else {
        card.appendChild(el("div", { class: "item-image" }));
      }
      const body = el("div", { class: "item-body" });
      body.appendChild(el("div", { class: "item-name", text: item.name }));
      if (item.unit) body.appendChild(el("div", { class: "item-unit", text: item.unit }));
      if (item.description) body.appendChild(el("div", { class: "item-desc", text: item.description }));
      const priceText = item.priceToday ? "حسب سعر اليوم" : `${item.price} جنيه`;
      body.appendChild(el("div", { class: "item-price", text: priceText }));
      const disabled = item.soldOut || item.priceToday || item.price === null;
      const btn = el("button", {
        class: "item-add",
        text: item.soldOut ? "غير متاح" : item.priceToday ? "حسب سعر اليوم" : "أضف للسلة",
        disabled: disabled ? "disabled" : null,
      });
      if (!disabled) btn.addEventListener("click", () => addToCart(item));
      body.appendChild(btn);
      card.appendChild(body);
      return card;
    }

    function addToCart(item) {
      const existing = cart.find((c) => c.itemId === item.id);
      if (existing) existing.quantity += 1;
      else cart.push({ itemId: item.id, name: item.name, price: item.price, quantity: 1 });
      renderCart();
      cartPanel.classList.remove("hidden");
    }

    function renderCart() {
      cartItemsEl.innerHTML = "";
      let subtotal = 0;
      for (const c of cart) {
        subtotal += c.price * c.quantity;
        const row = el("div", { class: "cart-item" }, [
          el("div", { class: "cart-item-info" }, [
            el("div", { class: "cart-item-name", text: c.name }),
            el("div", { class: "cart-item-price", text: `${c.price} جنيه` }),
          ]),
          el("div", { class: "cart-qty" }, [
            el("button", { text: "−", onClick: () => changeQty(c.itemId, -1) }),
            el("span", { text: String(c.quantity) }),
            el("button", { text: "+", onClick: () => changeQty(c.itemId, 1) }),
          ]),
        ]);
        cartItemsEl.appendChild(row);
      }
      cartSubtotal.textContent = subtotal + " جنيه";
      cartCount.textContent = String(cart.reduce((s, c) => s + c.quantity, 0));
      recalcTotals();
    }

    function changeQty(itemId, delta) {
      const c = cart.find((x) => x.itemId === itemId);
      if (!c) return;
      c.quantity += delta;
      if (c.quantity <= 0) cart = cart.filter((x) => x.itemId !== itemId);
      renderCart();
    }

    async function recalcTotals() {
      if (cart.length === 0) {
        cartSubtotal.textContent = "0 جنيه";
        cartDiscount.textContent = "0 جنيه";
        cartDelivery.textContent = "0 جنيه";
        cartTotal.textContent = "0 جنيه";
        return;
      }
      const fulfillment = document.querySelector('input[name="fulfillment"]:checked').value;
      const items = cart.map((c) => ({ itemId: c.itemId, quantity: c.quantity }));
      try {
        const r = await api("/api/public/validate-coupon", {
          method: "POST",
          body: JSON.stringify({ couponCode: couponInput.value.trim() || null, items, fulfillment }),
        });
        cartSubtotal.textContent = r.subtotal + " جنيه";
        cartDiscount.textContent = r.discount + " جنيه";
        cartDelivery.textContent = r.deliveryFee + " جنيه";
        cartTotal.textContent = r.total + " جنيه";
      } catch (err) {
        cartMessage.textContent = err.message;
      }
    }

    searchInput.addEventListener("input", () => renderMenu(searchInput.value));
    cartToggle.addEventListener("click", () => cartPanel.classList.toggle("hidden"));
    closeCart.addEventListener("click", () => cartPanel.classList.add("hidden"));
    couponInput.addEventListener("change", recalcTotals);
    document.querySelectorAll('input[name="fulfillment"]').forEach((r) =>
      r.addEventListener("change", () => {
        const val = document.querySelector('input[name="fulfillment"]:checked').value;
        addressLabel.classList.toggle("hidden", val !== "delivery");
        recalcTotals();
      })
    );

    submitBtn.addEventListener("click", async () => {
      cartMessage.textContent = "";
      if (cart.length === 0) {
        cartMessage.textContent = "السلة فارغة";
        return;
      }
      const fulfillment = document.querySelector('input[name="fulfillment"]:checked').value;
      const body = {
        customerName: document.getElementById("customer-name").value.trim(),
        customerPhone: document.getElementById("customer-phone").value.trim(),
        address: fulfillment === "delivery" ? addressInput.value.trim() : null,
        notes: document.getElementById("customer-notes").value.trim() || null,
        fulfillment,
        items: cart.map((c) => ({ itemId: c.itemId, quantity: c.quantity })),
        couponCode: couponInput.value.trim() || null,
      };
      if (!body.customerName || !body.customerPhone) {
        cartMessage.textContent = "الاسم والهاتف مطلوبان";
        return;
      }
      try {
        const r = await api("/api/public/orders", {
          method: "POST",
          body: JSON.stringify(body),
        });
        const code = r.order.code;
        const settings = menuData.settings || {};
        const phone = String(settings.whatsappNumber || "201272642615").replace(/\D/g, "");
        const lines = [
          `طلب جديد ${code}`,
          `الاسم: ${body.customerName}`,
          `الهاتف: ${body.customerPhone}`,
          `النوع: ${fulfillment === "pickup" ? "استلام" : "توصيل"}`,
          fulfillment === "delivery" ? `العنوان: ${body.address}` : "",
          `الإجمالي: ${r.order.total} جنيه`,
        ].filter(Boolean);
        const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(lines.join("\n"))}`;
        window.open(waUrl, "_blank");
        window.location.href = `/track/${code}`;
      } catch (err) {
        cartMessage.textContent = err.message;
      }
    });

    renderMenu();
  }

  async function initTrack() {
    const loading = document.getElementById("track-loading");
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

  async function initAdmin() {
    try {
      const me = await api("/api/auth/me");
      if (!me.user || (me.user.role !== "owner" && me.user.role !== "editor")) {
        window.location.href = "/login-admin.html";
        return;
      }
    } catch {
      window.location.href = "/login-admin.html";
      return;
    }

    document.getElementById("admin-logout").addEventListener("click", async () => {
      await api("/api/auth/logout", { method: "POST" });
      window.location.href = "/login-admin.html";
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

    async function loadOrders() {
      const el = document.getElementById("tab-orders");
      const r = await api("/api/admin/orders");
      el.innerHTML = "";
      for (const o of r.orders) {
        const card = el("div", { class: "admin-card" }, [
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
        ]);
        el.appendChild(card);
      }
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

    async function loadMenu() {
      const el = document.getElementById("tab-menu");
      const [itemsR, catsR] = await Promise.all([
        api("/api/admin/items"),
        api("/api/admin/categories"),
      ]);
      el.innerHTML = "";
      el.appendChild(el("h2", { text: "إضافة صنف" }));
      const form = el("div", { class: "admin-card" }, [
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
      ]);
      el.appendChild(form);
      for (const it of itemsR.items) {
        el.appendChild(el("div", { class: "admin-card" }, [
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
      const el = document.getElementById("tab-categories");
      const r = await api("/api/admin/categories");
      el.innerHTML = "";
      el.appendChild(el("div", { class: "admin-card" }, [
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
        el.appendChild(el("div", { class: "admin-card" }, [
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
      const el = document.getElementById("tab-offers");
      const r = await api("/api/admin/offers");
      el.innerHTML = "";
      el.appendChild(el("div", { class: "admin-card" }, [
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
        el.appendChild(el("div", { class: "admin-card" }, [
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
      const el = document.getElementById("tab-coupons");
      const r = await api("/api/admin/coupons");
      el.innerHTML = "";
      el.appendChild(el("div", { class: "admin-card" }, [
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
        el.appendChild(el("div", { class: "admin-card" }, [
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
      const el = document.getElementById("tab-settings");
      const r = await api("/api/admin/settings");
      const s = r.settings;
      el.innerHTML = "";
      el.appendChild(el("div", { class: "admin-card" }, [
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
      const el = document.getElementById("tab-report");
      const r = await api("/api/admin/report");
      el.innerHTML = "";
      el.appendChild(el("div", { class: "admin-card" }, [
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
})();