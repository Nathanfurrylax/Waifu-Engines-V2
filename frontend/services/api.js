const Api = (() => {
  async function headers() {
    const h = { "Content-Type": "application/json" };
    await Auth.ready;
    if (Auth.getMode() === "dev") {
      const devUser = await Auth.getDevUser();
      if (!devUser) throw new Error("Connecte-toi pour continuer.");
      h["X-Dev-User"] = devUser;
      return h;
    }
    const token = await Auth.getAccessToken();
    if (!token) throw new Error("Connecte-toi avec Discord pour continuer.");
    h.Authorization = "Bearer " + token;
    return h;
  }
  async function call(method, path, body) {
    const r = await fetch((window.APP_CONFIG.API_URL || "") + path, {
      method, headers: await headers(), body: body ? JSON.stringify(body) : undefined
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.detail ? (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail)) : r.statusText);
    return data;
  }
  return {
    characters: q => call("GET", "/characters?limit=100" + (q ? "&q=" + encodeURIComponent(q) : "")),
    favorites: () => call("GET", "/favorites"),
    addFavorite: id => call("POST", `/favorites/${id}`),
    removeFavorite: id => call("DELETE", `/favorites/${id}`),
    rate: (id, score) => call("POST", `/ratings/${id}`, { score }),
    feedback: (id, value) => call("POST", `/feedback/${id}`, { value }),
    recommendations: refresh => call(refresh ? "POST" : "GET", refresh ? "/recommendations/refresh" : "/recommendations"),
    profile: () => call("GET", "/preferences/profile"),
  };
})();
