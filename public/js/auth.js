(function () {
  const { api } = window.MorikaaAPI;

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

  document.addEventListener("DOMContentLoaded", setupPasswordToggles);

  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    const msg = document.getElementById("login-message");
    loginForm.addEventListener("submit", async (e) => {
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

  const registerForm = document.getElementById("register-form");
  if (registerForm) {
    const msg = document.getElementById("register-message");
    registerForm.addEventListener("submit", async (e) => {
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
        window.location.href = "/login";
      } catch (err) {
        msg.textContent = err.message;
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
})();