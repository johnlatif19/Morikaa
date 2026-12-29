(function () {
  const { api, el } = window.MorikaaAPI;
  const MAX_LINE_QUANTITY = 20;

  function parseAreas(value) {
    if (!value) return [];
    try {
      const parsed = typeof value === "string" ? JSON.parse(value) : value;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((area) => ({ name: String(area && area.name ? area.name : "").trim(), fee: Number(area && area.fee) || 0 }))
        .filter((area) => area.name);
    } catch {
      return [];
    }
  }

  function money(value) {
    return `${value} جنيه`;
  }

  function formatPhone(value) {
    const digits = String(value || "").replace(/\D/g, "");
    if (digits.startsWith("20") && digits.length === 12) return `0${digits.slice(2)}`;
    return digits;
  }

  const CART_KEY = "morikaa_cart_v1";
  const RESUME_KEY = "morikaa_resume_cart";

  async function init() {
    const menuContainer = document.getElementById("menu-container");
    if (!menuContainer) return;

    const searchInput = document.getElementById("search-input");
    const menuMessage = document.getElementById("menu-message");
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
    const areaLabel = document.getElementById("area-label");
    const areaSelect = document.getElementById("customer-area");
    const addressLabel = document.getElementById("address-label");
    const addressInput = document.getElementById("customer-address");
    const closeCart = document.getElementById("close-cart");
    const whatsappLink = document.getElementById("whatsapp-link");
    const pickupRadio = document.getElementById("fulfillment-pickup");
    const deliveryRadio = document.getElementById("fulfillment-delivery");
    const formFields = document.getElementById("cart-form-fields");
    const successPanel = document.getElementById("order-success");
    const successCode = document.getElementById("success-code");
    const successWhatsapp = document.getElementById("success-whatsapp");
    const successTrack = document.getElementById("success-track");

    let cart = [];
    let customer = null;
    let activeCategory = "all";
    let menuData = { categories: [], settings: null, offers: [] };

    try {
      menuData = await api("/api/public/menu");
    } catch (err) {
      menuContainer.textContent = "تعذر تحميل المنيو";
      menuMessage.textContent = err.message;
      return;
    }

    const settings = menuData.settings || {};
    const areas = parseAreas(settings.deliveryAreas);

    if (menuData.offers && menuData.offers.length > 0) {
      offerBanner.textContent = menuData.offers[0].bannerText || menuData.offers[0].title;
      offerBanner.classList.remove("hidden");
    }

    if (settings.whatsappNumber) {
      const number = String(settings.whatsappNumber).replace(/\D/g, "");
      whatsappLink.href = `https://wa.me/${number}`;
    }

    if (settings.pauseOrders) {
      menuMessage.textContent = "المطبخ واقف عن استلام الطلبات دلوقتي. تقدر تشوف المنيو وتيجي تاني بعدين.";
      submitBtn.disabled = true;
    }

    const pickupEnabled = settings.pickupEnabled !== false;
    const deliveryEnabled = settings.deliveryEnabled !== false;
    pickupRadio.disabled = !pickupEnabled;
    deliveryRadio.disabled = !deliveryEnabled;
    if (!pickupEnabled && deliveryEnabled) deliveryRadio.checked = true;
    if (pickupEnabled && !deliveryEnabled) pickupRadio.checked = true;
    if (!pickupEnabled && !deliveryEnabled) {
      menuMessage.textContent = "الاستلام والتوصيل متوقفين حالياً، كلم المطبخ على واتساب.";
      submitBtn.disabled = true;
    }

    for (const area of areas) {
      areaSelect.appendChild(el("option", { value: area.name, text: `${area.name} (${money(area.fee)})` }));
    }

    try {
      const session = await api("/api/customer/me");
      customer = session.customer || null;
    } catch {
      customer = null;
    }

    function applyCustomer() {
      const ordersLink = document.getElementById("orders-link");
      const loginLink = document.getElementById("login-link");
      const logoutBtn = document.getElementById("logout-btn");
      const accountBox = document.getElementById("cart-account");
      const guestBox = document.getElementById("cart-guest");
      if (customer) {
        ordersLink.classList.remove("hidden");
        logoutBtn.classList.remove("hidden");
        loginLink.classList.add("hidden");
        accountBox.classList.remove("hidden");
        guestBox.classList.add("hidden");
        document.getElementById("cart-account-name").textContent = customer.name || "";
        document.getElementById("cart-account-phone").textContent = formatPhone(customer.phone);
        if (customer.address && !addressInput.value.trim()) {
          addressInput.value = customer.address;
        }
      } else {
        ordersLink.classList.add("hidden");
        logoutBtn.classList.add("hidden");
        loginLink.classList.remove("hidden");
        accountBox.classList.add("hidden");
        guestBox.classList.remove("hidden");
      }
    }

    function saveCart() {
      try {
        localStorage.setItem(
          CART_KEY,
          JSON.stringify(cart.map((line) => ({ itemId: line.itemId, quantity: line.quantity })))
        );
      } catch {}
    }

    function loadCart() {
      let stored = [];
      try {
        stored = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
      } catch {
        stored = [];
      }
      if (!Array.isArray(stored)) return;
      const available = new Map();
      for (const category of menuData.categories) {
        for (const item of category.items) available.set(item.id, item);
      }
      for (const entry of stored) {
        const item = available.get(String(entry && entry.itemId));
        if (!item) continue;
        if (item.soldOut || item.priceToday || item.price === null) continue;
        const quantity = Math.min(
          MAX_LINE_QUANTITY,
          Math.max(0, Number.parseInt(entry && entry.quantity, 10) || 0)
        );
        if (quantity <= 0) continue;
        cart.push({
          itemId: item.id,
          name: item.name,
          price: item.price,
          unit: item.unit || "",
          quantity,
        });
      }
    }

    function resumeAfterLogin() {
      try {
        localStorage.setItem(RESUME_KEY, "1");
      } catch {}
    }

    function consumeResume() {
      try {
        const pending = localStorage.getItem(RESUME_KEY) === "1";
        if (pending) localStorage.removeItem(RESUME_KEY);
        return pending;
      } catch {
        return false;
      }
    }

    document.getElementById("logout-btn").addEventListener("click", async (event) => {
      event.preventDefault();
      await api("/api/customer/logout", { method: "POST" });
      window.location.href = "/";
    });

    function matches(item, category, query) {
      if (!query) return true;
      const text = `${item.name} ${item.description || ""} ${category.name}`.toLowerCase();
      return text.includes(query);
    }

    const tabsBar = el("div", {
      class: "category-tabs",
      style: "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px;",
    });
    menuContainer.parentNode.insertBefore(tabsBar, menuContainer);

    function renderTabs() {
      tabsBar.innerHTML = "";
      const tabs = [{ id: "all", name: "الكل" }].concat(
        menuData.categories
          .filter((category) => category.visible !== false)
          .map((category) => ({ id: category.id, name: category.name }))
      );
      for (const tab of tabs) {
        const active = activeCategory === tab.id;
        const button = el("button", {
          type: "button",
          class: `category-tab${active ? " active" : ""}`,
          text: tab.name,
          style: active
            ? "padding:8px 16px;border:1px solid #6B1F2A;border-radius:999px;background:#6B1F2A;color:#fff;font-family:inherit;font-size:14px;cursor:pointer;"
            : "padding:8px 16px;border:1px solid #6B1F2A;border-radius:999px;background:#fff;color:#6B1F2A;font-family:inherit;font-size:14px;cursor:pointer;",
        });
        button.addEventListener("click", () => {
          activeCategory = tab.id;
          renderMenu(searchInput.value);
        });
        tabsBar.appendChild(button);
      }
    }

    function renderMenu(filter = "") {
      menuContainer.innerHTML = "";
      const query = filter.trim().toLowerCase();
      const showAll = activeCategory === "all" || query.length > 0;
      let shown = 0;
      for (const category of menuData.categories) {
        if (!showAll && category.id !== activeCategory) continue;
        const items = category.items.filter((item) => matches(item, category, query));
        if (items.length === 0) continue;
        shown += items.length;
        menuContainer.appendChild(
          el("div", { class: "category-block" }, [
            el("h2", { class: "category-title", text: category.name }),
            el("div", { class: "items-grid" }, items.map((item) => renderItem(item, category))),
          ])
        );
      }
      menuMessage.textContent = shown === 0 ? "مفيش نتائج للبحث ده" : "";
      renderTabs();
    }

    const CATEGORY_ICONS = [
      ["لحوم", "🥩"],
      ["فراخ", "🍗"],
      ["مقبلات", "🥟"],
      ["معجنات", "🥐"],
      ["محاشي", "🥬"],
      ["صواني", "🍲"],
      ["خضار", "🧺"],
      ["تجهيزات", "🥒"],
      ["فطائر", "🫓"],
      ["أسماك", "🐟"],
    ];

    function categoryIcon(category) {
      const name = category && category.name ? String(category.name) : "";
      for (const [key, icon] of CATEGORY_ICONS) {
        if (name.includes(key)) return icon;
      }
      return "🍽️";
    }

    function renderItem(item, category) {
      const card = el("div", { class: `item-card ${item.soldOut ? "sold-out" : ""}` });
      if (item.imageUrl) {
        card.appendChild(
          el("img", { class: "item-image", src: item.imageUrl, alt: item.name, loading: "lazy" })
        );
      } else {
        card.appendChild(
          el("div", {
            class: "item-image item-image-empty",
            text: categoryIcon(category),
            style: "display:flex;align-items:center;justify-content:center;font-size:44px;",
          })
        );
      }
      const body = el("div", { class: "item-body" });
      body.appendChild(el("div", { class: "item-name", text: item.name }));
      if (item.unit) body.appendChild(el("div", { class: "item-unit", text: item.unit }));
      if (item.description) body.appendChild(el("div", { class: "item-desc", text: item.description }));
      const priceText = item.priceToday || item.price === null ? "حسب سعر اليوم" : money(item.price);
      body.appendChild(el("div", { class: "item-price", text: priceText }));
      const disabled = item.soldOut || item.priceToday || item.price === null;
      const button = el("button", {
        class: "item-add",
        text: item.soldOut ? "غير متاح" : item.priceToday || item.price === null ? "حسب سعر اليوم" : "أضف للسلة",
        disabled: disabled ? "disabled" : null,
      });
      if (!disabled) button.addEventListener("click", () => addToCart(item));
      body.appendChild(button);
      card.appendChild(body);
      return card;
    }

    function addToCart(item) {
      const existing = cart.find((entry) => entry.itemId === item.id);
      if (existing) {
        if (existing.quantity >= MAX_LINE_QUANTITY) {
          cartMessage.textContent = `أقصى كمية للصنف الواحد ${MAX_LINE_QUANTITY}`;
          return;
        }
        existing.quantity += 1;
      } else {
        cart.push({
          itemId: item.id,
          name: item.name,
          price: item.price,
          unit: item.unit || "",
          quantity: 1,
        });
      }
      cartMessage.textContent = "";
      saveCart();
      renderCart();
      cartPanel.classList.remove("hidden");
    }

    function renderCart() {
      cartItemsEl.innerHTML = "";
      if (cart.length === 0) {
        cartItemsEl.appendChild(el("p", { class: "cart-empty", text: "السلة فاضية" }));
      }
      for (const line of cart) {
        cartItemsEl.appendChild(
          el("div", { class: "cart-item" }, [
            el("div", { class: "cart-item-info" }, [
              el("div", { class: "cart-item-name", text: line.name }),
              el("div", {
                class: "cart-item-price",
                text: line.unit ? `${money(line.price)} — ${line.unit}` : money(line.price),
              }),
            ]),
            el("div", { class: "cart-qty" }, [
              el("button", { type: "button", text: "−", onClick: () => changeQty(line.itemId, -1) }),
              el("span", { text: String(line.quantity) }),
              el("button", { type: "button", text: "+", onClick: () => changeQty(line.itemId, 1) }),
            ]),
          ])
        );
      }
      cartCount.textContent = String(cart.reduce((sum, line) => sum + line.quantity, 0));
      recalcTotals();
    }

    function changeQty(itemId, delta) {
      const line = cart.find((entry) => entry.itemId === itemId);
      if (!line) return;
      if (delta > 0 && line.quantity >= MAX_LINE_QUANTITY) {
        cartMessage.textContent = `أقصى كمية للصنف الواحد ${MAX_LINE_QUANTITY}`;
        return;
      }
      line.quantity += delta;
      if (line.quantity <= 0) cart = cart.filter((entry) => entry.itemId !== itemId);
      saveCart();
      renderCart();
    }

    function currentFulfillment() {
      return document.querySelector('input[name="fulfillment"]:checked').value;
    }

    function syncFulfillmentFields() {
      const fulfillment = currentFulfillment();
      const isDelivery = fulfillment === "delivery";
      addressLabel.classList.toggle("hidden", !isDelivery);
      areaLabel.classList.toggle("hidden", !isDelivery || areas.length === 0);
      if (isDelivery && areas.length > 0 && !areaSelect.value) {
        areaSelect.value = areas[0].name;
      }
    }

    function cartPayload() {
      return cart.map((line) => ({ itemId: line.itemId, quantity: line.quantity }));
    }

    async function recalcTotals() {
      if (cart.length === 0) {
        cartSubtotal.textContent = money(0);
        cartDiscount.textContent = money(0);
        cartDelivery.textContent = money(0);
        cartTotal.textContent = money(0);
        return;
      }
      try {
        const result = await api("/api/public/validate-coupon", {
          method: "POST",
          body: JSON.stringify({
            couponCode: couponInput.value.trim() || null,
            items: cartPayload(),
            fulfillment: currentFulfillment(),
            area: areaSelect.value || null,
            address: addressInput.value.trim() || null,
          }),
        });
        cartSubtotal.textContent = money(result.subtotal);
        cartDiscount.textContent = money(result.discount);
        cartDelivery.textContent = money(result.deliveryFee);
        cartTotal.textContent = money(result.total);
        cartMessage.textContent = "";
      } catch (err) {
        cartMessage.textContent = err.message;
      }
    }

    searchInput.addEventListener("input", () => renderMenu(searchInput.value));
    cartToggle.addEventListener("click", () => cartPanel.classList.toggle("hidden"));
    closeCart.addEventListener("click", () => cartPanel.classList.add("hidden"));
    couponInput.addEventListener("change", recalcTotals);
    document.getElementById("coupon-apply").addEventListener("click", recalcTotals);
    document.querySelectorAll('input[name="fulfillment"]').forEach((radio) =>
      radio.addEventListener("change", () => {
        syncFulfillmentFields();
        recalcTotals();
      })
    );
    areaSelect.addEventListener("change", recalcTotals);

    submitBtn.addEventListener("click", async () => {
      cartMessage.textContent = "";
      if (cart.length === 0) {
        cartMessage.textContent = "السلة فاضية";
        return;
      }
      if (!customer) {
        saveCart();
        resumeAfterLogin();
        window.location.href = "/login?next=/";
        return;
      }
      const fulfillment = currentFulfillment();
      const body = {
        address: fulfillment === "delivery" ? addressInput.value.trim() : null,
        area: fulfillment === "delivery" ? areaSelect.value || null : null,
        notes: document.getElementById("customer-notes").value.trim() || null,
        fulfillment,
        items: cartPayload(),
        couponCode: couponInput.value.trim() || null,
      };
      submitBtn.disabled = true;
      try {
        const result = await api("/api/customer/orders", {
          method: "POST",
          body: JSON.stringify(body),
        });
        const order = result.order;
        const number = String(settings.whatsappNumber || "").replace(/\D/g, "");
        const lines = [
          `طلب جديد ${order.code}`,
          `الاسم: ${order.customerName}`,
          `الهاتف: ${order.customerPhone}`,
          `النوع: ${fulfillment === "pickup" ? "استلام من المطبخ" : "توصيل"}`,
          fulfillment === "delivery" ? `العنوان: ${order.address || ""}` : "",
          "",
          ...order.items.map((line) => `• ${line.name} × ${line.quantity} = ${money(line.lineTotal)}`),
          "",
          order.discount ? `الخصم: ${money(order.discount)}` : "",
          order.deliveryFee ? `التوصيل: ${money(order.deliveryFee)}` : "",
          `الإجمالي: ${money(order.total)}`,
          order.notes ? `ملاحظات: ${order.notes}` : "",
        ].filter((line) => line !== "");
        successCode.textContent = `رقم طلبك ${order.code} — احتفظ بيه عشان تتابع.`;
        successWhatsapp.href = `https://wa.me/${number}?text=${encodeURIComponent(lines.join("\n"))}`;
        successTrack.href = `/track/${order.code}`;
        formFields.classList.add("hidden");
        successPanel.classList.remove("hidden");
        cart = [];
        saveCart();
        cartCount.textContent = "0";
        cartItemsEl.innerHTML = "";
        cartSubtotal.textContent = money(0);
        cartDiscount.textContent = money(0);
        cartDelivery.textContent = money(0);
        cartTotal.textContent = money(0);
      } catch (err) {
        cartMessage.textContent = err.message;
        submitBtn.disabled = false;
      }
    });

    applyCustomer();
    loadCart();
    renderCart();
    syncFulfillmentFields();
    renderMenu();
    if (cart.length > 0 && consumeResume()) cartPanel.classList.remove("hidden");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
