(function () {
  const { api } = window.MorikaaAPI;
  api("/api/auth/status")
    .then((data) => {
      if (data.loggedIn) window.location.replace("/");
    })
    .catch(() => {});
})();
