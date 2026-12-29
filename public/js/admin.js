(function () {
  const { api, el } = window.MorikaaAPI;

  const STATUS_LABELS = {
    placed: "تم الطلب",
    preparing: "بيتحضر",
    ready: "جاهز للاستلام",
    out_for_delivery: "خارج للتوصيل",
    delivered: "تم التسليم",
    cancelled: "ملغي",
  };

  const FINAL_STATUSES = ["delivered", "cancelled"];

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
    return STATUS_LABELS[status] || status;
  }

  function money(value) {
    return `${Number(value || 0).toLocaleString("en-US")} جنيه`;
  }

  function formatPhone(value) {
    const digits = String(value || "").replace(/\D/g, "");
    if (digits.startsWith("20") && digits.length === 12) return `0${digits.slice(2)}`;
    return digits;
  }

  function toLocalInput(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const pad = (part) => String(part).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
      date.getHours()
    )}:${pad(date.getMinutes())}`;
  }

  function field(labelText, control) {
    return el("label", { class: "admin-field" }, [
      el("span", { text: labelText }),
      control,
    ]);
  }

  function select(options, value, attrs = {}) {
    const node = el("select", attrs, options.map((option) =>
      el("option", { value: option.value, text: option.label })
    ));
    node.value = value;
    return node;
  }

  function checkbox(labelText, checked) {
    const input = el("input", { type: "checkbox" });
    input.checked = Boolean(checked);
    return { input, node: el("label", { class: "admin-check" }, [input, ` ${labelText}`]) };
  }

  function notify(target, message, isError) {
    target.textContent = message;
    target.className = `message ${isError ? "" : "success"}`;
  }

  async function init() {
    if (!document.querySelector(".admin-tabs")) return;

    let currentUser = null;
    try {
      const me = await api("/api/auth/me");
      if (!me.user || (me.user.role !== "owner" && me.user.role !== "editor")) {
        window.location.href = "/login-admin";
        return;
      }
      currentUser = me.user;
    } catch {
      window.location.href = "/login-admin";
      return;
    }

    document.getElementById("admin-logout").addEventListener("click", async () => {
      await api("/api/auth/logout", { method: "POST" });
      window.location.href = "/login-admin";
    });

    document.querySelectorAll(".tab-btn").forEach((button) => {
      button.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((other) => other.classList.remove("active"));
        document.querySelectorAll(".tab-content").forEach((other) => other.classList.remove("active"));
        button.classList.add("active");
        document.getElementById(`tab-${button.dataset.tab}`).classList.add("active");
        loadTab(button.dataset.tab);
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

    const ordersState = { page: 1, status: "", q: "" };

    async function loadOrders() {
      const tab = document.getElementById("tab-orders");
      const params = new URLSearchParams({
        page: String(ordersState.page),
        pageSize: "20",
      });
      if (ordersState.status) params.set("status", ordersState.status);
      if (ordersState.q) params.set("q", ordersState.q);
      const data = await api(`/api/admin/orders?${params.toString()}`);
      tab.innerHTML = "";

      const statusFilter = select(
        [
          { value: "", label: "كل الحالات" },
          ...Object.keys(STATUS_LABELS).map((key) => ({ value: key, label: STATUS_LABELS[key] })),
        ],
        ordersState.status
      );
      statusFilter.addEventListener("change", () => {
        ordersState.status = statusFilter.value;
        ordersState.page = 1;
        loadOrders();
      });

      const searchInput = el("input", { placeholder: "رقم الطلب أو الاسم أو الهاتف" });
      searchInput.value = ordersState.q;
      const searchButton = el("button", {
        class: "admin-btn",
        text: "بحث",
        onClick: () => {
          ordersState.q = searchInput.value.trim();
          ordersState.page = 1;
          loadOrders();
        },
      });
      searchInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") searchButton.click();
      });

      tab.appendChild(
        el("div", { class: "admin-card" }, [
          el("div", { class: "admin-row" }, [statusFilter, searchInput, searchButton]),
          el("div", {
            class: "admin-hint",
            text: `صفحة ${data.page} من ${data.pages} — إجمالي ${data.total} طلب`,
          }),
        ])
      );

      if (data.orders.length === 0) {
        tab.appendChild(el("p", { class: "admin-hint", text: "مفيش طلبات بالفلتر ده" }));
      }

      for (const order of data.orders) {
        const actions = [];
        if (!FINAL_STATUSES.includes(order.status)) {
          actions.push(
            el("button", {
              class: "admin-btn small",
              text: "تقدم مرحلة",
              onClick: async () => {
                try {
                  await api(`/api/admin/orders/${order.id}/advance`, { method: "POST" });
                  loadOrders();
                } catch (err) {
                  alert(err.message);
                }
              },
            })
          );
          actions.push(
            el("button", {
              class: "admin-btn small danger",
              text: "إلغاء الطلب",
              onClick: async () => {
                if (!confirm(`إلغاء الطلب ${order.code}؟`)) return;
                try {
                  await api(`/api/admin/orders/${order.id}/cancel`, { method: "POST" });
                  loadOrders();
                } catch (err) {
                  alert(err.message);
                }
              },
            })
          );
        }
        actions.push(
          el("a", {
            class: "admin-btn small secondary",
            href: `/api/admin/orders/${order.id}/whatsapp?redirect=1`,
            target: "_blank",
            rel: "noopener",
            text: "واتساب للعميل",
          })
        );

        tab.appendChild(
          el("div", { class: "admin-card order-card" }, [
            el("div", { class: "order-head" }, [
              el("h3", { text: `طلب ${order.code} — ${order.customerName}` }),
              el("span", {
                class: `status-badge ${order.status}`,
                text: statusLabel(order.status),
              }),
            ]),
            el("div", {
              class: "order-meta",
              text: `${formatPhone(order.customerPhone)} — ${
                order.fulfillment === "pickup" ? "استلام من المطبخ" : "توصيل"
              } — ${new Date(order.createdAt).toLocaleString("ar-EG")}`,
            }),
            order.user
              ? el("div", {
                  class: "order-line",
                  text: [
                    `حساب العميل: ${order.user.name}`,
                    formatPhone(order.user.phone),
                    order.user.email,
                  ]
                    .filter(Boolean)
                    .join(" — "),
                })
              : el("div", { class: "order-line order-legacy", text: "طلب قديم من غير حساب" }),
            order.user && order.user.address
              ? el("div", { class: "order-line", text: `عنوان الحساب: ${order.user.address}` })
              : null,
            order.fulfillment === "delivery" && order.address
              ? el("div", { class: "order-line", text: `العنوان: ${order.address}` })
              : null,
            order.notes ? el("div", { class: "order-line", text: `ملاحظات: ${order.notes}` }) : null,
            el("div", { class: "order-items" }, order.items.map((line) =>
              el("div", { class: "order-item" }, [
                el("span", { text: `${line.name} × ${line.quantity}` }),
                el("span", { text: money(line.lineTotal) }),
              ])
            )),
            el("div", { class: "order-totals" }, [
              el("span", { text: `المجموع: ${money(order.subtotal)}` }),
              order.discount ? el("span", { text: `الخصم: ${money(order.discount)}` }) : null,
              order.deliveryFee ? el("span", { text: `التوصيل: ${money(order.deliveryFee)}` }) : null,
              el("strong", { text: `الإجمالي: ${money(order.total)}` }),
            ]),
            buildPaymentBlock(order),
            el("div", { class: "admin-row" }, actions),
          ])
        );
      }

      const pager = el("div", { class: "admin-row pager" }, [
        el("button", {
          class: "admin-btn small secondary",
          text: "السابق",
          onClick: () => {
            if (ordersState.page <= 1) return;
            ordersState.page -= 1;
            loadOrders();
          },
        }),
        el("span", { text: `${data.page} / ${data.pages}` }),
        el("button", {
          class: "admin-btn small secondary",
          text: "التالي",
          onClick: () => {
            if (ordersState.page >= data.pages) return;
            ordersState.page += 1;
            loadOrders();
          },
        }),
      ]);
      tab.appendChild(pager);
    }

    function buildPaymentBlock(order) {
      const paymentStatus = order.paymentStatus || "unpaid";
      const rows = [
        el("div", { class: "order-payment-head" }, [
          el("span", { class: "admin-hint", text: "حالة الدفع:" }),
          el("span", {
            class: `payment-badge ${paymentStatus}`,
            text: paymentLabel(paymentStatus),
          }),
        ]),
      ];

      if (order.paymentProofUrl) {
        rows.push(
          el(
            "a",
            {
              class: "admin-proof-link",
              href: order.paymentProofUrl,
              target: "_blank",
              rel: "noopener",
              title: "افتح صورة التحويل بالحجم الكامل",
            },
            [el("img", { class: "admin-thumb", src: order.paymentProofUrl, alt: "صورة التحويل" })]
          )
        );
        rows.push(
          el("div", {
            class: "admin-hint",
            text: order.paymentProofAt
              ? `صورة التحويل مرفوعة: ${new Date(order.paymentProofAt).toLocaleString("ar-EG")}`
              : "صورة التحويل مرفوعة",
          })
        );
      } else {
        rows.push(el("div", { class: "admin-hint", text: "مفيش صورة تحويل مرفوعة للطلب ده" }));
      }

      if (order.paymentRejectReason) {
        rows.push(
          el("div", { class: "admin-hint", text: `سبب الرفض: ${order.paymentRejectReason}` })
        );
      }

      if (paymentStatus !== "confirmed") {
        rows.push(
          el("div", { class: "admin-row" }, [
            el("button", {
              class: "admin-btn small",
              text: "تأكيد الدفع",
              onClick: async () => {
                if (!confirm(`تأكيد استلام تحويل الطلب ${order.code}؟`)) return;
                try {
                  await api(`/api/admin/orders/${order.id}/payment/confirm`, { method: "POST" });
                  loadOrders();
                } catch (err) {
                  alert(err.message);
                }
              },
            }),
            el("button", {
              class: "admin-btn small danger",
              text: "رفض الدفع",
              onClick: async () => {
                const reason = prompt(`سبب رفض الدفع للطلب ${order.code}؟ (اختياري)`);
                if (reason === null) return;
                try {
                  await api(`/api/admin/orders/${order.id}/payment/reject`, {
                    method: "POST",
                    body: JSON.stringify({ reason: reason.trim() }),
                  });
                  loadOrders();
                } catch (err) {
                  alert(err.message);
                }
              },
            }),
          ])
        );
      }

      return el("div", { class: "order-payment-block" }, rows);
    }

    function buildItemForm(item, categories, onSaved) {
      const nameInput = el("input", { placeholder: "اسم الصنف" });
      const priceInput = el("input", { type: "number", min: "0", step: "1", placeholder: "السعر" });
      const costInput = el("input", { type: "number", min: "0", step: "1", placeholder: "سعر التكلفة" });
      const unitInput = el("input", { placeholder: "الوحدة: قطعة، ربع كيلو..." });
      const sortInput = el("input", { type: "number", step: "1", placeholder: "الترتيب" });
      const categorySelect = select(
        categories.map((category) => ({ value: category.id, label: category.name })),
        item ? item.categoryId : categories[0] ? categories[0].id : ""
      );
      const imageInput = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp" });
      const priceTodayBox = checkbox("سعر اليوم", item ? item.priceToday : false);
      const visibleBox = checkbox("ظاهر في المنيو", item ? item.visible : true);
      const soldOutBox = checkbox("خلص من المطبخ", item ? item.soldOut : false);
      const removeImageBox = item && item.imageUrl ? checkbox("شيل الصورة الحالية", false) : null;
      const message = el("p", { class: "message" });

      if (item) {
        nameInput.value = item.name;
        priceInput.value = item.price === null || item.price === undefined ? "" : item.price;
        costInput.value = item.costPrice === null || item.costPrice === undefined ? "" : item.costPrice;
        unitInput.value = item.unit || "";
        sortInput.value = item.sortOrder || 0;
      }

      function syncPrice() {
        priceInput.disabled = priceTodayBox.input.checked;
        if (priceInput.disabled) priceInput.value = "";
      }
      priceTodayBox.input.addEventListener("change", syncPrice);
      syncPrice();

      const saveButton = el("button", {
        class: "admin-btn",
        text: item ? "حفظ التعديلات" : "إضافة الصنف",
        onClick: async () => {
          message.textContent = "";
          const formData = new FormData();
          formData.append("name", nameInput.value.trim());
          formData.append("unit", unitInput.value.trim());
          formData.append("categoryId", categorySelect.value);
          formData.append("sortOrder", String(Number(sortInput.value) || 0));
          formData.append("priceToday", priceTodayBox.input.checked ? "true" : "false");
          if (!priceTodayBox.input.checked) formData.append("price", String(Number(priceInput.value) || 0));
          formData.append("costPrice", String(costInput.value || "").trim());
          formData.append("visible", visibleBox.input.checked ? "true" : "false");
          formData.append("soldOut", soldOutBox.input.checked ? "true" : "false");
          if (removeImageBox && removeImageBox.input.checked) formData.append("removeImage", "true");
          const file = imageInput.files[0];
          if (file) formData.append("image", file);
          saveButton.disabled = true;
          try {
            if (item) {
              await api(`/api/admin/items/${item.id}`, { method: "PUT", body: formData });
            } else {
              await api("/api/admin/items", { method: "POST", body: formData });
            }
            if (onSaved) onSaved();
          } catch (err) {
            notify(message, err.message, true);
          } finally {
            saveButton.disabled = false;
          }
        },
      });

      return el("div", { class: "admin-card" }, [
        el("h3", { text: item ? `تعديل: ${item.name}` : "إضافة صنف" }),
        el("div", { class: "admin-grid" }, [
          field("الاسم", nameInput),
          field("السعر", priceInput),
          field("سعر التكلفة (للإدارة بس)", costInput),
          field("الوحدة", unitInput),
          field("التصنيف", categorySelect),
          field("الترتيب", sortInput),
          field("الصورة", imageInput),
        ]),
        el("div", { class: "admin-row" }, [
          priceTodayBox.node,
          visibleBox.node,
          soldOutBox.node,
          removeImageBox ? removeImageBox.node : null,
        ]),
        el("div", { class: "admin-row" }, [saveButton]),
        message,
      ]);
    }

    async function loadMenu() {
      const tab = document.getElementById("tab-menu");
      const [itemsData, categoriesData] = await Promise.all([
        api("/api/admin/items"),
        api("/api/admin/categories"),
      ]);
      const categories = categoriesData.categories;
      tab.innerHTML = "";

      if (categories.length === 0) {
        tab.appendChild(
          el("p", { class: "admin-hint", text: "اعمل تصنيف الأول من تاب التصنيفات." })
        );
      }

      tab.appendChild(buildItemForm(null, categories, loadMenu));

      for (const item of itemsData.items) {
        const card = el("div", { class: "admin-card" }, [
          el("div", { class: "order-head" }, [
            el("h3", { text: item.name }),
            el("span", {
              class: `status-badge ${item.soldOut ? "cancelled" : item.visible ? "delivered" : ""}`,
              text: item.soldOut ? "خلص" : item.visible ? "ظاهر" : "مخفي",
            }),
          ]),
          el("div", {
            class: "order-meta",
            text: `${item.priceToday || item.price === null ? "سعر اليوم" : money(item.price)}${
              item.unit ? ` — ${item.unit}` : ""
            } — التكلفة: ${
              item.costPrice === null || item.costPrice === undefined
                ? "مش محددة"
                : money(item.costPrice)
            } — ${item.category ? item.category.name : ""}`,
          }),
          item.imageUrl ? el("img", { class: "admin-thumb", src: item.imageUrl, alt: item.name }) : null,
          el("div", { class: "admin-row" }, [
            el("button", {
              class: "admin-btn small",
              text: "تعديل",
              onClick: () => {
                const form = buildItemForm(item, categories, loadMenu);
                card.innerHTML = "";
                card.appendChild(form);
              },
            }),
            el("button", {
              class: "admin-btn small secondary",
              text: "تبديل الظهور",
              onClick: async () => {
                try {
                  await api(`/api/admin/items/${item.id}`, {
                    method: "PUT",
                    body: JSON.stringify({ visible: !item.visible }),
                  });
                  loadMenu();
                } catch (err) {
                  alert(err.message);
                }
              },
            }),
            el("button", {
              class: "admin-btn small secondary",
              text: "تبديل النفاد",
              onClick: async () => {
                try {
                  await api(`/api/admin/items/${item.id}`, {
                    method: "PUT",
                    body: JSON.stringify({ soldOut: !item.soldOut }),
                  });
                  loadMenu();
                } catch (err) {
                  alert(err.message);
                }
              },
            }),
            el("button", {
              class: "admin-btn small danger",
              text: "حذف",
              onClick: async () => {
                if (!confirm(`حذف ${item.name}؟`)) return;
                try {
                  await api(`/api/admin/items/${item.id}`, { method: "DELETE" });
                  loadMenu();
                } catch (err) {
                  alert(err.message);
                }
              },
            }),
          ]),
        ]);
        tab.appendChild(card);
      }
    }

    async function loadCategories() {
      const tab = document.getElementById("tab-categories");
      const data = await api("/api/admin/categories");
      tab.innerHTML = "";

      const nameInput = el("input", { placeholder: "اسم التصنيف الجديد" });
      const sortInput = el("input", { type: "number", placeholder: "الترتيب" });
      const message = el("p", { class: "message" });
      tab.appendChild(
        el("div", { class: "admin-card" }, [
          el("h3", { text: "إضافة تصنيف" }),
          el("div", { class: "admin-row" }, [
            nameInput,
            sortInput,
            el("button", {
              class: "admin-btn",
              text: "إضافة",
              onClick: async () => {
                message.textContent = "";
                try {
                  await api("/api/admin/categories", {
                    method: "POST",
                    body: JSON.stringify({
                      name: nameInput.value.trim(),
                      sortOrder: Number(sortInput.value) || 0,
                    }),
                  });
                  loadCategories();
                } catch (err) {
                  notify(message, err.message, true);
                }
              },
            }),
          ]),
          message,
        ])
      );

      for (const category of data.categories) {
        const card = el("div", { class: "admin-card" });
        const nameField = el("input");
        nameField.value = category.name;
        const orderField = el("input", { type: "number" });
        orderField.value = category.sortOrder;
        const visibleBox = checkbox("ظاهر", category.visible);
        const cardMessage = el("p", { class: "message" });

        card.appendChild(el("div", { class: "admin-row" }, [
          nameField,
          orderField,
          visibleBox.node,
          el("button", {
            class: "admin-btn small",
            text: "حفظ",
            onClick: async () => {
              cardMessage.textContent = "";
              try {
                await api(`/api/admin/categories/${category.id}`, {
                  method: "PUT",
                  body: JSON.stringify({
                    name: nameField.value.trim(),
                    sortOrder: Number(orderField.value) || 0,
                    visible: visibleBox.input.checked,
                  }),
                });
                loadCategories();
              } catch (err) {
                notify(cardMessage, err.message, true);
              }
            },
          }),
          el("button", {
            class: "admin-btn small danger",
            text: "حذف",
            onClick: async () => {
              if (!confirm(`حذف تصنيف ${category.name}؟`)) return;
              try {
                await api(`/api/admin/categories/${category.id}`, { method: "DELETE" });
                loadCategories();
              } catch (err) {
                alert(err.message);
              }
            },
          }),
        ]));
        card.appendChild(cardMessage);
        tab.appendChild(card);
      }
    }

    async function loadOffers() {
      const tab = document.getElementById("tab-offers");
      const [offersData, categoriesData, itemsData] = await Promise.all([
        api("/api/admin/offers"),
        api("/api/admin/categories"),
        api("/api/admin/items"),
      ]);
      const categories = categoriesData.categories;
      const items = itemsData.items;
      tab.innerHTML = "";

      function buildOfferForm(offer, onSaved) {
        const titleInput = el("input", { placeholder: "عنوان العرض" });
        const bannerInput = el("input", { placeholder: "نص البانر في المنيو" });
        const typeSelect = select(
          [
            { value: "percent", label: "نسبة %" },
            { value: "fixed", label: "مبلغ ثابت" },
          ],
          offer ? offer.type : "percent"
        );
        const targetTypeSelect = select(
          [
            { value: "order", label: "الطلب كله" },
            { value: "category", label: "تصنيف" },
            { value: "item", label: "صنف" },
          ],
          offer ? offer.targetType : "order"
        );
        const valueInput = el("input", { type: "number", step: "1", placeholder: "القيمة" });
        const startInput = el("input", { type: "datetime-local" });
        const endInput = el("input", { type: "datetime-local" });
        const activeBox = checkbox("نشط", offer ? offer.active : true);
        const targetSelect = el("select");
        const message = el("p", { class: "message" });

        if (offer) {
          titleInput.value = offer.title;
          bannerInput.value = offer.bannerText;
          valueInput.value = offer.value;
          startInput.value = toLocalInput(offer.startsAt);
          endInput.value = toLocalInput(offer.endsAt);
        } else {
          startInput.value = toLocalInput(new Date());
          const weekAhead = new Date();
          weekAhead.setDate(weekAhead.getDate() + 7);
          endInput.value = toLocalInput(weekAhead);
        }

        function fillTargets() {
          targetSelect.innerHTML = "";
          const mode = targetTypeSelect.value;
          if (mode === "order") {
            targetSelect.disabled = true;
            targetSelect.appendChild(el("option", { value: "", text: "—" }));
            return;
          }
          targetSelect.disabled = false;
          const list =
            mode === "category"
              ? categories.map((category) => ({ value: category.id, label: category.name }))
              : items.map((item) => ({ value: item.id, label: item.name }));
          for (const option of list) {
            targetSelect.appendChild(el("option", { value: option.value, text: option.label }));
          }
          if (offer && offer.targetId) targetSelect.value = offer.targetId;
        }
        targetTypeSelect.addEventListener("change", fillTargets);
        fillTargets();

        return el("div", { class: "admin-card" }, [
          el("h3", { text: offer ? `تعديل عرض: ${offer.title}` : "إضافة عرض" }),
          el("div", { class: "admin-grid" }, [
            field("العنوان", titleInput),
            field("نص البانر", bannerInput),
            field("النوع", typeSelect),
            field("الهدف", targetTypeSelect),
            field("اختيار الهدف", targetSelect),
            field("القيمة", valueInput),
            field("يبدأ", startInput),
            field("ينتهي", endInput),
          ]),
          el("div", { class: "admin-row" }, [
            activeBox.node,
            el("button", {
              class: "admin-btn",
              text: offer ? "حفظ" : "إضافة",
              onClick: async () => {
                message.textContent = "";
                const payload = {
                  title: titleInput.value.trim(),
                  bannerText: bannerInput.value.trim(),
                  type: typeSelect.value,
                  targetType: targetTypeSelect.value,
                  targetId: targetTypeSelect.value === "order" ? null : targetSelect.value,
                  value: Number(valueInput.value),
                  startsAt: startInput.value || null,
                  endsAt: endInput.value || null,
                  active: activeBox.input.checked,
                };
                try {
                  if (offer) {
                    await api(`/api/admin/offers/${offer.id}`, {
                      method: "PUT",
                      body: JSON.stringify(payload),
                    });
                  } else {
                    await api("/api/admin/offers", {
                      method: "POST",
                      body: JSON.stringify(payload),
                    });
                  }
                  onSaved();
                } catch (err) {
                  notify(message, err.message, true);
                }
              },
            }),
          ]),
          message,
        ]);
      }

      tab.appendChild(buildOfferForm(null, loadOffers));

      for (const offer of offersData.offers) {
        const card = el("div", { class: "admin-card" }, [
          el("div", { class: "order-head" }, [
            el("h3", { text: offer.title }),
            el("span", {
              class: `status-badge ${offer.active ? "delivered" : "cancelled"}`,
              text: offer.active ? "نشط" : "متوقف",
            }),
          ]),
          el("div", {
            class: "order-meta",
            text: `${offer.type === "percent" ? `${offer.value}%` : money(offer.value)} — ${
              { order: "الطلب كله", category: "تصنيف", item: "صنف" }[offer.targetType] || offer.targetType
            } — من ${new Date(offer.startsAt).toLocaleString("ar-EG")} إلى ${new Date(
              offer.endsAt
            ).toLocaleString("ar-EG")}`,
          }),
          el("div", { class: "admin-row" }, [
            el("button", {
              class: "admin-btn small",
              text: "تعديل",
              onClick: () => {
                card.innerHTML = "";
                card.appendChild(buildOfferForm(offer, loadOffers));
              },
            }),
            el("button", {
              class: "admin-btn small secondary",
              text: "تبديل",
              onClick: async () => {
                try {
                  await api(`/api/admin/offers/${offer.id}`, {
                    method: "PUT",
                    body: JSON.stringify({ active: !offer.active }),
                  });
                  loadOffers();
                } catch (err) {
                  alert(err.message);
                }
              },
            }),
            el("button", {
              class: "admin-btn small danger",
              text: "حذف",
              onClick: async () => {
                if (!confirm("حذف العرض؟")) return;
                try {
                  await api(`/api/admin/offers/${offer.id}`, { method: "DELETE" });
                  loadOffers();
                } catch (err) {
                  alert(err.message);
                }
              },
            }),
          ]),
        ]);
        tab.appendChild(card);
      }
    }

    async function loadCoupons() {
      const tab = document.getElementById("tab-coupons");
      const data = await api("/api/admin/coupons");
      tab.innerHTML = "";

      function buildCouponForm(coupon, onSaved) {
        const codeInput = el("input", { placeholder: "الكود" });
        const typeSelect = select(
          [
            { value: "percent", label: "نسبة %" },
            { value: "fixed", label: "مبلغ ثابت" },
          ],
          coupon ? coupon.type : "percent"
        );
        const valueInput = el("input", { type: "number", step: "1", placeholder: "القيمة" });
        const minInput = el("input", { type: "number", step: "1", placeholder: "أقل قيمة طلب" });
        const maxUsesInput = el("input", { type: "number", step: "1", placeholder: "أقصى استخدام" });
        const expiresInput = el("input", { type: "datetime-local" });
        const activeBox = checkbox("نشط", coupon ? coupon.active : true);
        const message = el("p", { class: "message" });

        if (coupon) {
          codeInput.value = coupon.code;
          codeInput.disabled = true;
          valueInput.value = coupon.value;
          minInput.value = coupon.minOrder;
          maxUsesInput.value = coupon.maxUses || "";
          expiresInput.value = toLocalInput(coupon.expiresAt);
        }

        return el("div", { class: "admin-card" }, [
          el("h3", { text: coupon ? `تعديل كوبون: ${coupon.code}` : "إضافة كوبون" }),
          el("div", { class: "admin-grid" }, [
            field("الكود", codeInput),
            field("النوع", typeSelect),
            field("القيمة", valueInput),
            field("أقل قيمة طلب", minInput),
            field("أقصى استخدام", maxUsesInput),
            field("ينتهي في", expiresInput),
          ]),
          el("div", { class: "admin-row" }, [
            activeBox.node,
            el("button", {
              class: "admin-btn",
              text: coupon ? "حفظ" : "إضافة",
              onClick: async () => {
                message.textContent = "";
                const payload = {
                  type: typeSelect.value,
                  value: Number(valueInput.value),
                  minOrder: Number(minInput.value) || 0,
                  maxUses: Number(maxUsesInput.value) || null,
                  expiresAt: expiresInput.value || null,
                  active: activeBox.input.checked,
                };
                if (!coupon) payload.code = codeInput.value.trim().toUpperCase();
                try {
                  if (coupon) {
                    await api(`/api/admin/coupons/${coupon.id}`, {
                      method: "PUT",
                      body: JSON.stringify(payload),
                    });
                  } else {
                    await api("/api/admin/coupons", {
                      method: "POST",
                      body: JSON.stringify(payload),
                    });
                  }
                  onSaved();
                } catch (err) {
                  notify(message, err.message, true);
                }
              },
            }),
          ]),
          message,
        ]);
      }

      tab.appendChild(buildCouponForm(null, loadCoupons));

      for (const coupon of data.coupons) {
        const card = el("div", { class: "admin-card" }, [
          el("div", { class: "order-head" }, [
            el("h3", { text: coupon.code }),
            el("span", {
              class: `status-badge ${coupon.active ? "delivered" : "cancelled"}`,
              text: coupon.active ? "نشط" : "متوقف",
            }),
          ]),
          el("div", {
            class: "order-meta",
            text: `${coupon.type === "percent" ? `${coupon.value}%` : money(coupon.value)} — استُخدم ${
              coupon.usedCount
            }${coupon.maxUses ? ` من ${coupon.maxUses}` : ""}${
              coupon.expiresAt ? ` — ينتهي ${new Date(coupon.expiresAt).toLocaleString("ar-EG")}` : ""
            }`,
          }),
          el("div", { class: "admin-row" }, [
            el("button", {
              class: "admin-btn small",
              text: "تعديل",
              onClick: () => {
                card.innerHTML = "";
                card.appendChild(buildCouponForm(coupon, loadCoupons));
              },
            }),
            el("button", {
              class: "admin-btn small secondary",
              text: "تبديل",
              onClick: async () => {
                try {
                  await api(`/api/admin/coupons/${coupon.id}`, {
                    method: "PUT",
                    body: JSON.stringify({ active: !coupon.active }),
                  });
                  loadCoupons();
                } catch (err) {
                  alert(err.message);
                }
              },
            }),
            el("button", {
              class: "admin-btn small danger",
              text: "حذف",
              onClick: async () => {
                if (!confirm("حذف الكوبون؟")) return;
                try {
                  await api(`/api/admin/coupons/${coupon.id}`, { method: "DELETE" });
                  loadCoupons();
                } catch (err) {
                  alert(err.message);
                }
              },
            }),
          ]),
        ]);
        tab.appendChild(card);
      }
    }

    async function loadSettings() {
      const tab = document.getElementById("tab-settings");
      const data = await api("/api/admin/settings");
      const settings = data.settings;
      tab.innerHTML = "";

      let areas = [];
      if (settings.deliveryAreas) {
        try {
          const parsed = JSON.parse(settings.deliveryAreas);
          if (Array.isArray(parsed)) areas = parsed.map((area) => ({ name: area.name, fee: area.fee }));
        } catch {
          areas = [];
        }
      }

      const whatsappInput = el("input", { placeholder: "رقم واتساب المطبخ" });
      whatsappInput.value = settings.whatsappNumber || "";
      const minInput = el("input", { type: "number", step: "1" });
      minInput.value = settings.minOrder || 0;
      const feeInput = el("input", { type: "number", step: "1" });
      feeInput.value = settings.deliveryFee || 0;
      const modeSelect = select(
        [
          { value: "fixed", label: "رسوم ثابتة لكل الطلبات" },
          { value: "area", label: "رسوم حسب المنطقة" },
        ],
        settings.deliveryMode || "fixed"
      );
      const pickupBox = checkbox("الاستلام من المطبخ متاح", settings.pickupEnabled);
      const deliveryBox = checkbox("التوصيل متاح", settings.deliveryEnabled);
      const pauseBox = checkbox("إيقاف استلام الطلبات", settings.pauseOrders);
      const paymentEnabledBox = checkbox("تفعيل الدفع بالتحويل", settings.paymentEnabled);
      const paymentNumberInput = el("input", { placeholder: "رقم التحويل" });
      paymentNumberInput.value = settings.paymentNumber || "";
      const paymentNameInput = el("input", { placeholder: "اسم المستلم" });
      paymentNameInput.value = settings.paymentName || "";
      const paymentNoteInput = el("textarea", {
        placeholder: "ملاحظة تظهر للعميل في صفحة الدفع",
        rows: "2",
      });
      paymentNoteInput.value = settings.paymentNote || "";
      const areasBox = el("div", { class: "areas-list" });
      const message = el("p", { class: "message" });

      function renderAreas() {
        areasBox.innerHTML = "";
        if (areas.length === 0) {
          areasBox.appendChild(
            el("p", { class: "admin-hint", text: "مفيش مناطق لسه. أضف منطقة ورسومها." })
          );
        }
        areas.forEach((area, index) => {
          const nameInput = el("input", { placeholder: "اسم المنطقة" });
          nameInput.value = area.name;
          const feeField = el("input", { type: "number", step: "1", placeholder: "الرسوم" });
          feeField.value = area.fee;
          nameInput.addEventListener("input", () => {
            areas[index].name = nameInput.value;
          });
          feeField.addEventListener("input", () => {
            areas[index].fee = Number(feeField.value) || 0;
          });
          areasBox.appendChild(
            el("div", { class: "admin-row area-row" }, [
              nameInput,
              feeField,
              el("button", {
                class: "admin-btn small danger",
                text: "حذف",
                onClick: () => {
                  areas.splice(index, 1);
                  renderAreas();
                },
              }),
            ])
          );
        });
      }

      function syncMode() {
        const isArea = modeSelect.value === "area";
        feeInput.disabled = isArea;
        areasBox.classList.toggle("hidden", !isArea);
      }
      modeSelect.addEventListener("change", syncMode);

      renderAreas();
      syncMode();

      tab.appendChild(
        el("div", { class: "admin-card" }, [
          el("h3", { text: "إعدادات المطبخ" }),
          el("div", { class: "admin-grid" }, [
            field("رقم واتساب المطبخ", whatsappInput),
            field("أقل قيمة للطلب", minInput),
            field("رسوم التوصيل الثابتة", feeInput),
            field("طريقة حساب التوصيل", modeSelect),
          ]),
          el("div", { class: "admin-row" }, [pickupBox.node, deliveryBox.node, pauseBox.node]),
          el("h3", { text: "الدفع بالتحويل" }),
          el("div", { class: "admin-row" }, [paymentEnabledBox.node]),
          el("div", { class: "admin-grid" }, [
            field("رقم التحويل", paymentNumberInput),
            field("اسم المستلم", paymentNameInput),
            field("ملاحظة للعميل", paymentNoteInput),
          ]),
          el("p", {
            class: "admin-hint",
            text: "لما الدفع بالتحويل يتفعّل، العميل بيشوف رقم التحويل في صفحة /pay ويرفع صورة التحويل، والطلب بيستنى تأكيدك قبل ما يتحرك في المطبخ.",
          }),
          el("h3", { text: "مناطق التوصيل" }),
          areasBox,
          el("div", { class: "admin-row" }, [
            el("button", {
              class: "admin-btn small secondary",
              text: "إضافة منطقة",
              onClick: () => {
                areas.push({ name: "", fee: 0 });
                renderAreas();
              },
            }),
            el("button", {
              class: "admin-btn",
              text: "حفظ الإعدادات",
              onClick: async () => {
                message.textContent = "";
                const payload = {
                  whatsappNumber: whatsappInput.value.trim(),
                  minOrder: Number(minInput.value) || 0,
                  deliveryFee: Number(feeInput.value) || 0,
                  deliveryMode: modeSelect.value,
                  deliveryAreas: areas.filter((area) => area.name.trim()),
                  pickupEnabled: pickupBox.input.checked,
                  deliveryEnabled: deliveryBox.input.checked,
                  pauseOrders: pauseBox.input.checked,
                  paymentEnabled: paymentEnabledBox.input.checked,
                  paymentNumber: paymentNumberInput.value.trim(),
                  paymentName: paymentNameInput.value.trim(),
                  paymentNote: paymentNoteInput.value.trim(),
                };
                try {
                  await api("/api/admin/settings", {
                    method: "PUT",
                    body: JSON.stringify(payload),
                  });
                  notify(message, "تم الحفظ", false);
                } catch (err) {
                  notify(message, err.message, true);
                }
              },
            }),
          ]),
          message,
        ])
      );
      tab.appendChild(buildPasswordCard());
      tab.appendChild(buildCodeResetCard());
    }

    function buildCodeResetCard() {
      const emailText = el("p", {
        class: "admin-hint",
        text: currentUser && currentUser.email ? currentUser.email : "",
      });
      const sendButton = el("button", {
        class: "admin-btn secondary",
        text: "ابعت كود على الإيميل",
      });
      const codeInput = el("input", {
        placeholder: "الكود (٦ أرقام)",
        inputmode: "numeric",
        maxlength: "6",
        autocomplete: "one-time-code",
      });
      const newInput = el("input", {
        type: "password",
        placeholder: "كلمة المرور الجديدة",
        autocomplete: "new-password",
      });
      const confirmInput = el("input", {
        type: "password",
        placeholder: "تأكيد كلمة المرور",
        autocomplete: "new-password",
      });
      const saveButton = el("button", { class: "admin-btn", text: "حفظ كلمة المرور الجديدة" });
      const message = el("p", { class: "message" });
      const stepTwo = el("div", { class: "hidden" }, [
        el("div", { class: "admin-grid" }, [
          field("الكود اللي وصلك", codeInput),
          field("كلمة المرور الجديدة", newInput),
          field("تأكيد كلمة المرور", confirmInput),
        ]),
        el("div", { class: "admin-row" }, [saveButton]),
      ]);

      sendButton.addEventListener("click", async () => {
        if (!currentUser || !currentUser.email) {
          notify(message, "مش عارفين إيميل الحساب، سجل خروج وادخل تاني", true);
          return;
        }
        notify(message, "");
        sendButton.disabled = true;
        try {
          const data = await api("/api/auth/reset/request", {
            method: "POST",
            body: JSON.stringify({ email: currentUser.email }),
          });
          notify(message, data.message || "لو البريد مسجل، هيوصلك كود على الإيميل", false);
          stepTwo.classList.remove("hidden");
          codeInput.focus();
        } catch (err) {
          notify(message, err.message, true);
        } finally {
          sendButton.disabled = false;
        }
      });

      saveButton.addEventListener("click", async () => {
        const code = codeInput.value.replace(/\D/g, "");
        const password = newInput.value;
        if (!/^[0-9]{6}$/.test(code)) {
          notify(message, "اكتب الكود ٦ أرقام زي ما وصلك", true);
          return;
        }
        if (password.length < 8) {
          notify(message, "كلمة المرور الجديدة لازم ٨ حروف على الأقل", true);
          return;
        }
        if (password !== confirmInput.value) {
          notify(message, "كلمتين المرور مش زي بعض", true);
          return;
        }
        notify(message, "");
        saveButton.disabled = true;
        try {
          const data = await api("/api/auth/reset/confirm", {
            method: "POST",
            body: JSON.stringify({ email: currentUser.email, code, password }),
          });
          codeInput.value = "";
          newInput.value = "";
          confirmInput.value = "";
          stepTwo.classList.add("hidden");
          notify(message, data.message || "تم تغيير كلمة المرور", false);
        } catch (err) {
          notify(message, err.message, true);
        } finally {
          saveButton.disabled = false;
        }
      });

      return el("div", { class: "admin-card" }, [
        el("h3", { text: "تغيير كلمة المرور بكود على الإيميل" }),
        el("p", {
          class: "admin-hint",
          text: "هنبعت كود من ٦ أرقام على إيميل الحساب. تغيير كلمة المرور بيقفل أي جلسة تانية، وإنت هتفضل داخل هنا.",
        }),
        emailText,
        el("div", { class: "admin-row" }, [sendButton]),
        stepTwo,
        message,
      ]);
    }

    function buildPasswordCard() {
      const currentInput = el("input", { type: "password", placeholder: "كلمة المرور الحالية" });
      const newInput = el("input", { type: "password", placeholder: "كلمة المرور الجديدة" });
      const message = el("p", { class: "message" });
      return el("div", { class: "admin-card" }, [
        el("h3", { text: "تغيير كلمة المرور" }),
        el("div", { class: "admin-grid" }, [
          field("كلمة المرور الحالية", currentInput),
          field("كلمة المرور الجديدة", newInput),
        ]),
        el("div", { class: "admin-row" }, [
          el("button", {
            class: "admin-btn",
            text: "تغيير",
            onClick: async () => {
              message.textContent = "";
              try {
                await api("/api/auth/password", {
                  method: "POST",
                  body: JSON.stringify({
                    currentPassword: currentInput.value,
                    newPassword: newInput.value,
                  }),
                });
                currentInput.value = "";
                newInput.value = "";
                notify(message, "تم تغيير كلمة المرور", false);
              } catch (err) {
                notify(message, err.message, true);
              }
            },
          }),
        ]),
        message,
      ]);
    }

    const reportState = { period: "thisMonth" };

    function dayLabel(day) {
      return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
    }

    function changeNode(change) {
      if (!change || change.direction === "none") {
        return el("div", { class: "change-value none", text: "مفيش شهر سابق للمقارنة" });
      }
      const arrow = change.direction === "up" ? "▲" : change.direction === "down" ? "▼" : "•";
      const sign = change.percent > 0 ? "+" : "";
      return el("div", { class: `change-value ${change.direction}` }, [
        el("span", { class: "change-arrow", text: arrow }),
        el("span", { dir: "ltr", text: `${sign}${change.percent}%` }),
      ]);
    }

    function periodCard(period, isSelected) {
      const rows = [
        { key: "التكلفة", value: money(period.cogs) },
        {
          key: period.missingCost.lines > 0 ? "الربح الإجمالي (غير كامل)" : "الربح الإجمالي",
          value: money(period.grossProfit),
          profit: true,
        },
        { key: "عدد الطلبات", value: String(period.orderCount) },
        { key: "متوسط الطلب", value: money(period.averageOrderValue) },
        { key: "الخصومات", value: money(period.discounts) },
        { key: "التوصيل (منفصل)", value: money(period.deliveryFees) },
      ];
      const children = [
        el("div", { class: "period-head" }, [
          el("span", { class: "period-title", text: period.label }),
          el("span", {
            class: "period-range",
            dir: "ltr",
            text:
              period.startsOn === period.endsOn
                ? dayLabel(period.startsOn)
                : `${dayLabel(period.startsOn)} — ${dayLabel(period.endsOn)}`,
          }),
        ]),
        el("div", { class: "period-value", text: money(period.revenue) }),
        el("div", { class: "period-sub", text: "إيراد بعد الخصم، من غير التوصيل" }),
        el("div", { class: "period-rows" }, rows.map((row) =>
          el("div", { class: `period-row${row.profit ? " profit" : ""}${row.profit && period.grossProfit < 0 ? " negative" : ""}` }, [
            el("span", { class: "k", text: row.key }),
            el("span", { class: "v", text: row.value }),
          ])
        )),
      ];
      if (period.missingCost.items > 0) {
        children.push(
          el("div", {
            class: "period-warning",
            text: `ناقص تكلفة: ${period.missingCost.items} صنف — ${money(period.missingCost.revenue)} إيراد مش داخل في الربح`,
          })
        );
      }
      return el("div", { class: `admin-card period-card${isSelected ? " selected" : ""}` }, children);
    }

    function topBlock(title, entries, valueFor, ltrValue) {
      return el("div", { class: "top-block" }, [
        el("h4", { text: title }),
        entries.length === 0
          ? el("p", { class: "admin-hint", text: "مفيش أصناف في الفترة دي" })
          : el("div", { class: "top-list" }, entries.map((entry, index) =>
              el("div", { class: "top-row" }, [
                el("span", { class: "top-rank", text: String(index + 1) }),
                el("span", {
                  class: "top-name",
                  text: entry.name,
                  title: `${entry.name} — ${money(entry.revenue)} إيراد${entry.missingCost ? " — ناقص تكلفة" : ""}`,
                }),
                el("span", {
                  class: `top-value${entry.profit < 0 ? " negative" : ""}${entry.missingCost ? " partial" : ""}`,
                  dir: ltrValue ? "ltr" : null,
                  text: valueFor(entry),
                }),
              ])
            )),
      ]);
    }

    function chartCard(chart) {
      const plot = el("div", { class: "chart-plot", dir: "ltr" }, chart.days.map((day) =>
        el("div", {
          class: "chart-col",
          title: `${dayLabel(day.day)} — ${money(day.revenue)} — ${day.orderCount} طلب`,
        }, [
          el("div", {
            class: `chart-bar${day.revenue > 0 ? "" : " empty"}`,
            style: `height:${day.heightPercent}%`,
          }),
        ])
      ));
      const last = chart.days.length - 1;
      const labels = el("div", { class: "chart-labels", dir: "ltr" }, chart.days.map((day, index) => {
        const show = index === last || (index % 5 === 0 && last - index > 4);
        return el("span", {
          class: "chart-label",
          text: show ? dayLabel(day.day) : "",
        });
      }));
      return el("div", { class: "admin-card chart-card" }, [
        el("div", { class: "order-head" }, [
          el("h3", { text: "إيراد آخر 30 يوم" }),
          el("span", { class: "chart-max", text: `أعلى يوم: ${money(chart.maxRevenue)}` }),
        ]),
        plot,
        labels,
        el("p", {
          class: "admin-hint",
          text: "كل عمود يوم بتوقيت القاهرة، الإيراد بعد الخصم ومن غير التوصيل.",
        }),
      ]);
    }

    function costWarning(report) {
      const missing = report.catalogue.itemsMissingCost;
      if (!missing) return null;
      const names = report.catalogue.missingCostItems.slice(0, 8).map((entry) => entry.name).join("، ");
      const extra = missing > 8 ? ` و${missing - 8} كمان` : "";
      return el("div", { class: "cost-warning" }, [
        el("strong", { text: `${missing} صنف من غير سعر تكلفة` }),
        el("div", {
          text: "الأصناف دي بتتحسب في الإيراد بس، ومش داخلة في التكلفة ولا في الربح، فالربح ظاهر أقل من الحقيقي. املا سعر التكلفة من تاب المنيو.",
        }),
        el("div", { class: "cost-warning-names", text: `${names}${extra}` }),
      ]);
    }

    async function loadReport() {
      const tab = document.getElementById("tab-report");
      let data;
      try {
        data = await api(`/api/admin/report?period=${encodeURIComponent(reportState.period)}`);
      } catch (err) {
        tab.innerHTML = "";
        tab.appendChild(el("p", { class: "message", text: err.message }));
        return;
      }

      tab.innerHTML = "";
      tab.appendChild(
        el("div", { class: "report-head" }, [
          el("h2", { text: "التقرير" }),
          el("span", {
            class: "admin-hint",
            text: `محسوب على السيرفر بتوقيت القاهرة — آخر تحديث ${new Date(data.generatedAt).toLocaleTimeString("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit" })}`,
          }),
        ])
      );

      const warning = costWarning(data);
      if (warning) tab.appendChild(warning);

      tab.appendChild(
        el("div", { class: "report-periods" }, ["today", "thisMonth", "lastMonth"].map((key) =>
          periodCard(data.periods[key], key === data.selected.key)
        ))
      );

      tab.appendChild(
        el("div", { class: "admin-card" }, [
          el("h3", { text: "الشهر ده مقابل الشهر اللي فات" }),
          el("div", { class: "change-grid" }, [
            el("div", { class: "change-item" }, [
              el("div", { class: "change-label", text: "الإيراد" }),
              changeNode(data.changes.revenue),
              el("div", {
                class: "change-sub",
                text: `${money(data.periods.thisMonth.revenue)} مقابل ${money(data.periods.lastMonth.revenue)}`,
              }),
            ]),
            el("div", { class: "change-item" }, [
              el("div", { class: "change-label", text: "الربح الإجمالي" }),
              changeNode(data.changes.grossProfit),
              el("div", {
                class: "change-sub",
                text: `${money(data.periods.thisMonth.grossProfit)} مقابل ${money(data.periods.lastMonth.grossProfit)}`,
              }),
            ]),
            el("div", { class: "change-item" }, [
              el("div", { class: "change-label", text: "عدد الطلبات" }),
              changeNode(data.changes.orderCount),
              el("div", {
                class: "change-sub",
                text: `${data.periods.thisMonth.orderCount} مقابل ${data.periods.lastMonth.orderCount}`,
              }),
            ]),
          ]),
        ])
      );

      tab.appendChild(
        el("div", { class: "admin-card" }, [
          el("div", { class: "order-head" }, [
            el("h3", { text: "أصناف الفترة" }),
            el("div", { class: "period-switch" }, [
              ["today", "النهاردة"],
              ["thisMonth", "الشهر ده"],
              ["lastMonth", "الشهر اللي فات"],
            ].map(([key, label]) =>
              el("button", {
                class: `period-btn${data.selected.key === key ? " active" : ""}`,
                text: label,
                onClick: () => {
                  if (reportState.period === key) return;
                  reportState.period = key;
                  loadReport();
                },
              })
            )),
          ]),
          el("div", { class: "report-cols" }, [
            topBlock("الأكثر مبيعاً بالكمية", data.selected.topByQuantity, (entry) => `× ${entry.quantity}`, true),
            topBlock(
              "الأكثر ربحاً",
              data.selected.topByProfit,
              (entry) => `${money(entry.profit)}${entry.missingCost ? " *" : ""}`
            ),
          ]),
          data.selected.topByProfit.some((entry) => entry.missingCost)
            ? el("p", { class: "admin-hint", text: "علامة * معناها إن الصنف ده فيه سطور من غير سعر تكلفة، فربحه ناقص." })
            : null,
        ])
      );

      tab.appendChild(chartCard(data.chart));

      tab.appendChild(
        el("div", { class: "admin-card" }, [
          el("h3", { text: `كوبونات ${data.selected.label}` }),
          data.selected.coupons.length === 0
            ? el("p", { class: "admin-hint", text: "مفيش كوبونات مستخدمة في الفترة دي" })
            : el("div", { class: "coupon-list" }, data.selected.coupons.map((entry) =>
                el("div", { class: "report-row", text: `${entry.code} — ${entry.count} مرة` })
              )),
        ])
      );
    }

    loadTab("orders");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
