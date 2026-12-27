(function () {
  const { api, el } = window.MorikaaAPI;

  async function init() {
    const menuContainer = document.getElementById("menu-container");
    if (!menuContainer) return;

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
        card.appendChild(
          el("img", { class: "item-image", src: item.imageUrl, alt: item.name, loading: "lazy" })
        );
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
          body: JSON.stringify({
            couponCode: couponInput.value.trim() || null,
            items,
            fulfillment,
          }),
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

  document.addEventListener("DOMContentLoaded", init);
})();
