window.MorikaaAPI = (function () {
  let csrfToken = "";

  function getCookie(name) {
    const match = document.cookie.match(new RegExp("(^| )" + name + "=([^;]+)"));
    return match ? decodeURIComponent(match[2]) : "";
  }

  function ensureCsrf() {
    csrfToken = getCookie("csrf_token");
  }

  async function api(path, opts = {}) {
    ensureCsrf();
    const headers = Object.assign({}, opts.headers || {});
    const body = opts.body;
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
    if (body !== undefined && body !== null && !isFormData && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    if (opts.method && opts.method !== "GET") {
      headers["X-CSRF-Token"] = csrfToken;
    }
    const res = await fetch(path, {
      credentials: "include",
      ...opts,
      headers,
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (!res.ok) {
      const err = new Error(data.error || "حصل خطأ، جرب تاني");
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function nextParam() {
    const params = new URLSearchParams(window.location.search);
    const value = params.get("next") || "";
    if (!value.startsWith("/") || value.startsWith("//")) return "";
    return value;
  }

  function withNext(path) {
    const next = nextParam();
    return next ? `${path}?next=${encodeURIComponent(next)}` : path;
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "html") node.innerHTML = value;
      else if (key.startsWith("on") && typeof value === "function")
        node.addEventListener(key.slice(2).toLowerCase(), value);
      else node.setAttribute(key, value);
    }
    for (const child of [].concat(children)) {
      if (child === null || child === undefined) continue;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return node;
  }

  return { api, el, getCookie, ensureCsrf, nextParam, withNext };
})();
