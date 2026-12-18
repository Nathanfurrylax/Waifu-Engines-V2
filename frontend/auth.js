/* Auth (Supabase OAuth ou mode dev local) */
const Auth = (() => {
  const DEV_STORAGE_KEY = "waifu_dev_user";
  let client = null;
  let initError = null;
  let mode = "dev";
  const listeners = new Set();

  function readDevUser() {
    const stored = localStorage.getItem(DEV_STORAGE_KEY);
    if (stored === null) {
      localStorage.setItem(DEV_STORAGE_KEY, "demo");
      return "demo";
    }
    return stored || null;
  }

  function devUserObj(name) {
    return name ? { id: name, user_metadata: { name } } : null;
  }

  function notify(user, err = null) {
    for (const cb of listeners) cb(user, err);
  }

  const ready = (async () => {
    try {
      const response = await fetch("/public-config");
      if (!response.ok) {
        throw new Error("Configuration publique indisponible.");
      }

      const config = await response.json();

      if (config.auth_mode !== "supabase") {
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
            detectSessionInUrl: true
          }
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

    async getDevUser() {
      await ready;
      return mode === "dev" ? readDevUser() : null;
    },

    async signIn(pseudo) {
      const res = await ready;
      if (mode === "dev") {
        const clean = (pseudo || "demo").trim().slice(0, 64) || "demo";
        localStorage.setItem(DEV_STORAGE_KEY, clean);
        notify(devUserObj(clean));
        return;
      }

      const { error } = await res.auth.signInWithOAuth({
        provider: "discord",
        options: {
          redirectTo: window.location.origin
        }
      });

      if (error) throw error;
    },

    async signOut() {
      const res = await ready;
      if (mode === "dev") {
        localStorage.setItem(DEV_STORAGE_KEY, "");
        notify(null);
        return;
      }

      const { error } = await res.auth.signOut();
      if (error) throw error;
    },

    async getAccessToken() {
      const res = await ready;
      if (mode === "dev") return null;
      const { data, error } = await res.auth.getSession();
      if (error) throw error;
      return data.session?.access_token || null;
    },

    async getUser() {
      const res = await ready;
      if (mode === "dev") {
        return devUserObj(readDevUser());
      }
      const { data, error } = await res.auth.getSession();
      if (error) throw error;
      return data.session?.user || null;
    },

    onChange(callback) {
      listeners.add(callback);
      ready
        .then(res => {
          if (mode === "dev") {
            callback(devUserObj(readDevUser()));
            return;
          }
          res.auth.onAuthStateChange((_event, session) => {
            callback(session?.user || null);
          });
        })
        .catch(error => {
          callback(null, error || initError);
        });
    }
  };
})();

window.Auth = Auth;

