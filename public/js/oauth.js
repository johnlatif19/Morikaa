window.MorikaaOAuth = (function () {
  async function setup() {
    let cfg = {};
    try {
      const r = await fetch("/api/public/config", { credentials: "include" });
      cfg = await r.json();
    } catch {
      return;
    }
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) return;

    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

    async function oauth(provider) {
      try {
        const { error } = await sb.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo: `${window.location.origin}/api/auth/oauth-callback`,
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
  }

  return { setup };
})();

document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("google-btn") || document.getElementById("google-login-btn")) {
    window.MorikaaOAuth.setup();
  }
});
