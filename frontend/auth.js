/* Auth (Discord OAuth via backend HttpOnly cookie, Supabase fallback, ou mode dev local) */
const Auth = (() => {
  const DEV_STORAGE_KEY = "waifu_dev_user";
  let client = null;
  let initError = null;
  let mode = "dev";
  let serverAuthMode = "dev";
  let discordConfigured = false;
  let callbackUrl = window.location.origin + "/auth/callback";
  let discordUser = null;
  let popupRef = null;
  let pollTimerRef = null;
  let pendingAuthResolve = null;
  let pendingAuthReject = null;
  const listeners = new Set();

  function readDevUser() {
    const stored = localStorage.getItem(DEV_STORAGE_KEY);
    if (stored === null) {
      if (discordConfigured) return null;
      localStorage.setItem(DEV_STORAGE_KEY, "demo");
      return "demo";
    }
    return stored || null;
  }

  function devUserObj(name) {
    return name ? { id: name, provider: "dev", user_metadata: { name } } : null;
  }

  function discordUserObj(u) {
    if (!u) return null;
    return {
      id: u.id,
      provider: "discord",
      user_metadata: {
        name: u.name || u.username || "Utilisateur Discord",
        username: u.username || u.name,
        avatar_url: u.avatar_url || null,
      },
    };
  }

  function notify(user, err = null) {
    for (const cb of listeners) cb(user, err);
  }

  function stopPolling() {
    if (pollTimerRef) {
      clearInterval(pollTimerRef);
      pollTimerRef = null;
    }
  }

  async function fetchAuthStatus() {
    try {
      const resp = await fetch("/api/auth/status", { credentials: "include" });
      if (!resp.ok) return null;
      const status = await resp.json();
      discordConfigured = Boolean(status.configured);
      if (status.callback_url) callbackUrl = status.callback_url;
      discordUser = status.connected && status.user ? status.user : null;
      return status;
    } catch {
      return null;
    }
  }

  async function currentUserSnapshot() {
    if (discordUser) {
      mode = "discord_oauth";
      return discordUserObj(discordUser);
    }
    if (discordConfigured) {
      mode = "discord_oauth";
      return null;
    }
    if (serverAuthMode === "supabase" && client) {
      mode = "supabase";
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      return data.session?.user || null;
    }
    mode = "dev";
    return devUserObj(readDevUser());
  }

  window.addEventListener("message", async (event) => {
    if (event.origin !== window.location.origin) return;
    if (!popupRef || event.source !== popupRef) return;

    const payload = event.data;
    if (!payload || typeof payload !== "object") return;

    if (payload.type === "OAUTH_AUTH_SUCCESS") {
      stopPolling();
      popupRef = null;
      await fetchAuthStatus();
      const user = await currentUserSnapshot();
      notify(user);
      if (pendingAuthResolve) {
        const resolve = pendingAuthResolve;
        pendingAuthResolve = null;
        pendingAuthReject = null;
        resolve(user);
      }
    } else if (payload.type === "OAUTH_AUTH_ERROR") {
      stopPolling();
      popupRef = null;
      const err = new Error(payload.error || "Échec de l’authentification Discord.");
      if (pendingAuthReject) {
        const reject = pendingAuthReject;
        pendingAuthResolve = null;
        pendingAuthReject = null;
        reject(err);
      }
    }
  });

  const ready = (async () => {
    try {
      const [configRes] = await Promise.all([
        fetch("/public-config", { credentials: "include" }),
        fetchAuthStatus(),
      ]);

      if (!configRes.ok) {
        throw new Error("Configuration publique indisponible.");
      }

      const config = await configRes.json();
      serverAuthMode = config.auth_mode || "dev";
      discordConfigured = Boolean(config.discord_oauth_enabled) || discordConfigured;
      if (config.callback_url) callbackUrl = config.callback_url;

      if (discordUser || discordConfigured) {
        mode = "discord_oauth";
        return { mode: "discord_oauth" };
      }

      if (serverAuthMode !== "supabase") {
        mode = "dev";
        return { mode: "dev" };
      }

      mode = "supabase";
      if (!config.supabase_url || !config.supabase_anon_key) {
        throw new Error("Clé publique Supabase manquante.");
      }
      if (!window.supabase?.createClient) {
        throw new Error("La bibliothèque Supabase n'a pas chargé.");
      }

      client = window.supabase.createClient(
        config.supabase_url,
        config.supabase_anon_key,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
          },
        }
      );

      return client;
    } catch (error) {
      initError = error;
      throw error;
    }
  })();

  return {
    ready,

    getMode() {
      return mode;
    },

    isDiscordConfigured() {
      return discordConfigured;
    },

    canUseDevMode() {
      return serverAuthMode === "dev";
    },

    getCallbackUrl() {
      return callbackUrl;
    },

    async getDevUser() {
      await ready;
      if (discordUser) return null;
      return mode === "dev" ? readDevUser() : null;
    },

    async refreshStatus() {
      await fetchAuthStatus();
      const user = await currentUserSnapshot();
      notify(user);
      return user;
    },

    async signIn() {
      await ready;

      const resp = await fetch("/api/auth/url", { credentials: "include" });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.url) {
        throw new Error(data.detail || "Impossible d’initialiser la connexion Discord.");
      }

      stopPolling();
      if (pendingAuthReject) {
        pendingAuthReject(new Error("Nouvelle tentative de connexion démarrée."));
        pendingAuthResolve = null;
        pendingAuthReject = null;
      }

      popupRef = window.open(data.url, "oauth_popup", "width=600,height=700");
      if (!popupRef) {
        throw new Error("Fenêtre pop-up bloquée par le navigateur. Autorise les pop-ups pour te connecter.");
      }

      return new Promise((resolve, reject) => {
        pendingAuthResolve = resolve;
        pendingAuthReject = reject;

        pollTimerRef = setInterval(async () => {
          if (!popupRef || popupRef.closed) {
            stopPolling();
            popupRef = null;
            await fetchAuthStatus();
            const user = await currentUserSnapshot();
            if (user && user.provider === "discord") {
              notify(user);
            }
            if (pendingAuthResolve) {
              const resFn = pendingAuthResolve;
              pendingAuthResolve = null;
              pendingAuthReject = null;
              resFn(user);
            }
          }
        }, 500);
      });
    },

    async signInDev(pseudo) {
      await ready;
      if (serverAuthMode !== "dev") {
        throw new Error("Le mode démo n’est pas activé.");
      }
      const clean = (pseudo || "demo").trim().slice(0, 64) || "demo";
      localStorage.setItem(DEV_STORAGE_KEY, clean);
      mode = "dev";
      const user = devUserObj(clean);
      notify(user);
      return user;
    },

    async signOut() {
      await ready;
      if (discordUser) {
        const resp = await fetch("/api/auth/logout", {
          method: "POST",
          credentials: "include",
        });
        if (!resp.ok) {
          const data = await resp.json().catch(() => ({}));
          throw new Error(data.detail || "Impossible de se déconnecter.");
        }
        discordUser = null;
        localStorage.setItem(DEV_STORAGE_KEY, "");
        mode = discordConfigured ? "discord_oauth" : serverAuthMode;
        notify(null);
        return;
      }

      if (mode === "dev") {
        localStorage.setItem(DEV_STORAGE_KEY, "");
        notify(null);
        return;
      }

      if (client) {
        const { error } = await client.auth.signOut();
        if (error) throw error;
      }
    },

    async getAccessToken() {
      await ready;
      if (discordUser || mode !== "supabase" || !client) return null;
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      return data.session?.access_token || null;
    },

    async getUser() {
      await ready;
      return currentUserSnapshot();
    },

    onChange(callback) {
      listeners.add(callback);
      ready
        .then(async () => {
          const user = await currentUserSnapshot();
          callback(user);
          if (serverAuthMode === "supabase" && client && !discordConfigured) {
            client.auth.onAuthStateChange((_event, session) => {
              if (!discordUser) {
                callback(session?.user || null);
              }
            });
          }
        })
        .catch((error) => {
          callback(null, error || initError);
        });
    },
  };
})();

window.Auth = Auth;
