(function () {
  const { api, nextParam, withNext } = window.MorikaaAPI;

  function setupPasswordToggles() {
    document.querySelectorAll('input[type="password"]').forEach((input) => {
      if (input.dataset.toggleReady) return;
      input.dataset.toggleReady = "1";
      const wrapper = document.createElement("div");
      wrapper.className = "password-field";
      input.parentNode.insertBefore(wrapper, input);
      wrapper.appendChild(input);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toggle-password";
      btn.setAttribute("aria-label", "إظهار كلمة المرور");
      btn.textContent = "👁";
      btn.addEventListener("click", () => {
        if (input.type === "password") {
          input.type = "text";
          btn.textContent = "🙈";
          btn.setAttribute("aria-label", "إخفاء كلمة المرور");
        } else {
          input.type = "password";
          btn.textContent = "👁";
          btn.setAttribute("aria-label", "إظهار كلمة المرور");
        }
      });
      wrapper.appendChild(btn);
    });
  }

  function keepNextOnLinks() {
    document.querySelectorAll("[data-keep-next]").forEach((link) => {
      const href = link.getAttribute("href");
      if (!href) return;
      link.setAttribute("href", withNext(href));
    });
  }

  function goBack() {
    window.location.href = nextParam() || "/";
  }

  document.addEventListener("DOMContentLoaded", setupPasswordToggles);
  document.addEventListener("DOMContentLoaded", keepNextOnLinks);

  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    const msg = document.getElementById("login-message");
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.textContent = "";
      const button = loginForm.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await api("/api/customer/login", {
          method: "POST",
          body: JSON.stringify({
            email: document.getElementById("email").value.trim(),
            password: document.getElementById("password").value,
          }),
        });
        goBack();
      } catch (err) {
        msg.textContent = err.message;
        button.disabled = false;
      }
    });
  }

  const registerForm = document.getElementById("register-form");
  if (registerForm) {
    const msg = document.getElementById("register-message");
    registerForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.textContent = "";
      const password = document.getElementById("reg-password").value;
      const confirm = document.getElementById("reg-password-confirm").value;
      const address = document.getElementById("reg-address").value.trim();
      if (address.length < 5) {
        msg.textContent = "اكتب العنوان بالتفصيل";
        return;
      }
      if (password !== confirm) {
        msg.textContent = "كلمتين المرور مش زي بعض";
        return;
      }
      const button = registerForm.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await api("/api/customer/register", {
          method: "POST",
          body: JSON.stringify({
            name: document.getElementById("reg-name").value,
            phone: document.getElementById("reg-phone").value,
            email: document.getElementById("reg-email").value.trim(),
            address,
            password,
          }),
        });
        goBack();
      } catch (err) {
        msg.textContent = err.message;
        button.disabled = false;
      }
    });
  }

  const adminForm = document.getElementById("admin-login-form");
  if (adminForm) {
    const msg = document.getElementById("admin-login-message");
    adminForm.addEventListener("submit", async (e) => {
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
        window.location.href = "/dashboard-admin";
      } catch (err) {
        msg.textContent = err.message;
      }
    });
  }

  function setupPasswordReset() {
    const openLink = document.getElementById("reset-open");
    const panel = document.getElementById("reset-panel");
    if (!openLink || !panel || panel.dataset.resetReady) return;
    panel.dataset.resetReady = "1";
    const card = panel.closest(".auth-card");
    const emailInput = document.getElementById("reset-email");
    const codeInput = document.getElementById("reset-code");
    const passwordInput = document.getElementById("reset-password");
    const confirmInput = document.getElementById("reset-password-confirm");
    const sendButton = document.getElementById("reset-send");
    const confirmButton = document.getElementById("reset-confirm");
    const stepTwo = document.getElementById("reset-step-two");
    const message = document.getElementById("reset-message");
    const backLink = document.getElementById("reset-back");
    const loginEmail = document.getElementById("email") || document.getElementById("admin-email");
    let ticker = null;

    function showMessage(text, isError) {
      message.textContent = text || "";
      message.className = `message${isError ? "" : " success"}`;
    }

    function stopTicker() {
      if (ticker) {
        clearInterval(ticker);
        ticker = null;
      }
    }

    function startCooldown() {
      let remaining = 60;
      stopTicker();
      sendButton.disabled = true;
      sendButton.textContent = `ابعت تاني بعد ${remaining} ثانية`;
      ticker = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          stopTicker();
          sendButton.disabled = false;
          sendButton.textContent = "ابعت الكود تاني";
          return;
        }
        sendButton.textContent = `ابعت تاني بعد ${remaining} ثانية`;
      }, 1000);
    }

    function openPanel() {
      if (card) card.classList.add("reset-mode");
      panel.classList.remove("hidden");
      showMessage("");
      if (loginEmail && !emailInput.value) emailInput.value = loginEmail.value.trim();
      emailInput.focus();
    }

    function closePanel() {
      if (card) card.classList.remove("reset-mode");
      panel.classList.add("hidden");
      showMessage("");
      stopTicker();
      sendButton.disabled = false;
      sendButton.textContent = "ابعت الكود";
      stepTwo.classList.add("hidden");
    }

    openLink.addEventListener("click", (event) => {
      event.preventDefault();
      openPanel();
    });

    if (backLink) {
      backLink.addEventListener("click", (event) => {
        event.preventDefault();
        closePanel();
      });
    }

    sendButton.addEventListener("click", async () => {
      const email = emailInput.value.trim();
      if (!email) {
        showMessage("اكتب بريدك الإلكتروني", true);
        return;
      }
      showMessage("");
      sendButton.disabled = true;
      try {
        const data = await api("/api/auth/reset/request", {
          method: "POST",
          body: JSON.stringify({ email }),
        });
        showMessage(data.message || "لو البريد ده مسجل عندنا، هيوصلك كود على الإيميل.");
        stepTwo.classList.remove("hidden");
        codeInput.focus();
        startCooldown();
      } catch (err) {
        showMessage(err.message, true);
        sendButton.disabled = false;
      }
    });

    confirmButton.addEventListener("click", async () => {
      const email = emailInput.value.trim();
      const code = codeInput.value.replace(/\D/g, "");
      const password = passwordInput.value;
      if (!/^[0-9]{6}$/.test(code)) {
        showMessage("اكتب الكود ٦ أرقام زي ما وصلك في الإيميل", true);
        return;
      }
      if (password.length < 8) {
        showMessage("كلمة المرور الجديدة لازم ٨ حروف على الأقل", true);
        return;
      }
      if (password !== confirmInput.value) {
        showMessage("كلمتين المرور مش زي بعض", true);
        return;
      }
      showMessage("");
      confirmButton.disabled = true;
      try {
        const data = await api("/api/auth/reset/confirm", {
          method: "POST",
          body: JSON.stringify({ email, code, password }),
        });
        showMessage(data.message || "تم تغيير كلمة المرور");
        codeInput.value = "";
        passwordInput.value = "";
        confirmInput.value = "";
        stepTwo.classList.add("hidden");
        stopTicker();
        sendButton.disabled = false;
        sendButton.textContent = "ابعت الكود";
        if (loginEmail) loginEmail.value = email;
        window.setTimeout(closePanel, 2500);
      } catch (err) {
        showMessage(err.message, true);
      } finally {
        confirmButton.disabled = false;
      }
    });
  }

  document.addEventListener("DOMContentLoaded", setupPasswordReset);
  setupPasswordReset();
})();
