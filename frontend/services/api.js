const Api = (() => {
  async function headers() {
    const h = { "Content-Type": "application/json" };
    await Auth.ready;
    const user = await Auth.getUser();
    if (user && user.provider === "discord") {
      return h;
    }
    if (Auth.getMode() === "dev") {
      const devUser = await Auth.getDevUser();
      if (!devUser) throw new Error("Connecte-toi avec Discord pour continuer.");
      h["X-Dev-User"] = devUser;
      return h;
    }
    if (Auth.getMode() === "supabase") {
      const token = await Auth.getAccessToken();
      if (!token) throw new Error("Connecte-toi avec Discord pour continuer.");
      h.Authorization = "Bearer " + token;
      return h;
    }
    throw new Error("Connecte-toi avec Discord pour continuer.");
  }
  async function call(method, path, body) {
    const r = await fetch((window.APP_CONFIG.API_URL || "") + path, {
      method,
      headers: await headers(),
      credentials: "include",
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401) {
      await Auth.refreshStatus().catch(() => {});
    }
    if (!r.ok) throw new Error(data.detail ? (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail)) : r.statusText);
    return data;
  }
  return {
    characters: q => call("GET", "/characters?limit=100" + (q ? "&q=" + encodeURIComponent(q) : "")),
    jikanSearch: q => call("GET", "/jikan/characters?limit=12" + (q ? "&q=" + encodeURIComponent(q) : "")),
    importJikan: payload => call("POST", "/characters/import/jikan", payload),
    favorites: () => call("GET", "/favorites"),
    addFavorite: id => call("POST", `/favorites/${id}`),
    removeFavorite: id => call("DELETE", `/favorites/${id}`),
    rate: (id, score) => call("POST", `/ratings/${id}`, { score }),
    feedback: (id, value) => call("POST", `/feedback/${id}`, { value }),
    recommendations: refresh => call(refresh ? "POST" : "GET", refresh ? "/recommendations/refresh" : "/recommendations"),
    profile: () => call("GET", "/preferences/profile"),
  };
})();
