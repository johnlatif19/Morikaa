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
      const me = await api("/api/auth/me");
      if (me.user) {
        document.getElementById("login-link").classList.add("hidden");
        document.getElementById("logout-btn").classList.remove("hidden");
        document.getElementById("customer-name").value = me.user.name || "";
        document.getElementById("customer-phone").value = me.user.phone || "";
      }
    } catch {
      document.getElementById("login-link").classList.remove("hidden");
    }

    document.getElementById("logout-btn").addEventListener("click", async (event) => {
      event.preventDefault();
      await api("/api/auth/logout", { method: "POST" });
      window.location.reload();
    });

    function matches(item, category, query) {
      if (!query) return true;
      const text = `${item.name} ${item.description || ""} ${category.name}`.toLowerCase();
      return text.includes(query);
    }

    function renderMenu(filter = "") {
      menuContainer.innerHTML = "";
      const query = filter.trim().toLowerCase();
      let shown = 0;
      for (const category of menuData.categories) {
        const items = category.items.filter((item) => matches(item, category, query));
        if (items.length === 0) continue;
        shown += items.length;
        menuContainer.appendChild(
          el("div", { class: "category-block" }, [
            el("h2", { class: "category-title", text: category.name }),
            el("div", { class: "items-grid" }, items.map(renderItem)),
          ])
        );
      }
      menuMessage.textContent = shown === 0 ? "مفيش نتائج للبحث ده" : "";
    }

    function renderItem(item) {
      const card = el("div", { class: `item-card ${item.soldOut ? "sold-out" : ""}` });
      if (item.imageUrl) {
        card.appendChild(
          el("img", { class: "item-image", src: item.imageUrl, alt: item.name, loading: "lazy" })
        );
      } else {
        card.appendChild(el("div", { class: "item-image item-image-empty", text: "Morikaa" }));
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
      const fulfillment = currentFulfillment();
      const body = {
        customerName: document.getElementById("customer-name").value.trim(),
        customerPhone: document.getElementById("customer-phone").value.trim(),
        address: fulfillment === "delivery" ? addressInput.value.trim() : null,
        area: fulfillment === "delivery" ? areaSelect.value || null : null,
        notes: document.getElementById("customer-notes").value.trim() || null,
        fulfillment,
        items: cartPayload(),
        couponCode: couponInput.value.trim() || null,
      };
      if (!body.customerName || !body.customerPhone) {
        cartMessage.textContent = "الاسم والهاتف مطلوبان";
        return;
      }
      submitBtn.disabled = true;
      try {
        const result = await api("/api/public/orders", {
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

    syncFulfillmentFields();
    renderMenu();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
