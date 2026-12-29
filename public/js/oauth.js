﻿window.MorikaaOAuth = (function () {
  async function setup() {
    let cfg = {};
    try {
      const r = await fetch("/api/auth/oauth-config", { credentials: "include" });
      cfg = await r.json();
    } catch {
      return;
    }
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) return;

    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { flowType: "pkce", detectSessionInUrl: true },
    });

    async function oauth(provider) {
      try {
        const { error } = await sb.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo: `${window.location.origin}/login`,
          },
        });
        if (error) throw error;
      } catch {
        const msgEl = document.querySelector(".message");
        if (msgEl) msgEl.textContent = "تعذر بدء تسجيل الدخول";
      }
    }

    document
      .querySelectorAll("#google-btn, #google-login-btn")
      .forEach((b) => b.addEventListener("click", () => oauth("google")));
    document
      .querySelectorAll("#apple-btn, #apple-login-btn")
      .forEach((b) => b.addEventListener("click", () => oauth("apple")));

    const { data } = await sb.auth.getSession();
    if (data?.session?.access_token) {
      try {
        const res = await fetch("/api/auth/oauth-provision", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": window.MorikaaAPI.getCookie("csrf_token"),
          },
          body: JSON.stringify({
            access_token: data.session.access_token,
          }),
        });
        if (res.ok) {
          window.location.href = "/";
        }
      } catch {}
    }
  }

  return { setup };
})();

document.addEventListener("DOMContentLoaded", () => {
  if (
    document.getElementById("google-btn") ||
    document.getElementById("google-login-btn")
  ) {
    window.MorikaaOAuth.setup();
  }
});