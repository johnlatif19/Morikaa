(async function () {
  const { api, nextParam } = window.MorikaaAPI;
  const target = nextParam() || "/";

  try {
    const status = await api("/api/auth/status");
    if (status.loggedIn) {
      window.location.replace(target);
      return;
    }
  } catch {}

  try {
    const session = await api("/api/customer/me");
    if (session.customer) window.location.replace(target);
  } catch {}
})();
