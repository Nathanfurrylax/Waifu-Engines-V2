const view = document.getElementById("view"), tabs = document.querySelectorAll("nav button");
const authButton = document.getElementById("auth-button"), authStatus = document.getElementById("auth-status");
let current = "reco";
function toast(msg) { const t = el("div", { class: "toast" }, msg); document.body.append(t); setTimeout(() => t.remove(), 2500); }
async function guard(fn) { try { return await fn(); } catch (e) { toast("Erreur : " + e.message); } }

function viewToolbar(title, subtitle, rightEl = null) {
  return el("div", { class: "view-toolbar" },
    el("div", {}, el("h2", { class: "view-title" }, title), subtitle ? el("p", { class: "view-subtitle" }, subtitle) : null),
    rightEl);
}

function emptyState(message, ctaLabel, ctaAction) {
  return el("div", { class: "empty-state" },
    el("p", {}, message),
    ctaLabel ? el("button", { class: "primary", onclick: ctaAction }, ctaLabel) : null);
}

async function showReco(refresh = false) {
  view.replaceChildren(viewToolbar("Pour toi", "Calcul des recommandations en cours…"));
  const data = await guard(() => Api.recommendations(refresh)); if (!data) return;
  const onAction = async (kind, item) => {
    const id = item.character_id;
    await guard(() => kind === "fav" ? Api.addFavorite(id) : Api.feedback(id, kind === "like" ? "like" : "not_interested"));
    showReco(false);
  };
  const refreshBtn = el("button", { onclick: () => showReco(true) }, iconSvg(ICONS.refresh, 16), "Nouvelles suggestions");
  const subtitle = `Seuil dynamique : ${data.meta.threshold} % · Profil ${Math.round(data.meta.maturity * 100)} % mature · ${data.items.length} suggestions`;
  view.replaceChildren(
    viewToolbar("Pour toi", subtitle, refreshBtn),
    data.items.length
      ? el("div", { class: "grid" }, data.items.map(i => recommendationCard(i, onAction)))
      : emptyState("Aucune suggestion pour le moment. Ajoute quelques favoris ou notes depuis le catalogue.", "Explorer le catalogue", () => go("catalog")));
}

async function showCatalog() {
  const input = el("input", { type: "search", placeholder: "Rechercher dans le catalogue…", "aria-label": "Rechercher un personnage" });
  const searchBox = el("div", { class: "search-wrap" }, iconSvg(ICONS.search, 16), input);
  const subtitle = el("p", { class: "view-subtitle" }, "Chargement du catalogue…");
  const jikanPanel = el("section", { class: "jikan-panel", hidden: "hidden" });
  const toggleJikanBtn = el("button", {
    onclick: () => {
      const opening = jikanPanel.hasAttribute("hidden");
      if (opening) {
        jikanPanel.removeAttribute("hidden");
        toggleJikanBtn.classList.add("active");
        if (!jikanPanel.dataset.loaded) loadJikan("");
      } else {
        jikanPanel.setAttribute("hidden", "hidden");
        toggleJikanBtn.classList.remove("active");
      }
    }
  }, iconSvg(ICONS.download, 16), "Importer Jikan (MAL)");

  const toolbar = el("div", { class: "view-toolbar" },
    el("div", {}, el("h2", { class: "view-title" }, "Catalogue"), subtitle),
    el("div", { class: "toolbar-actions" }, searchBox, toggleJikanBtn));
  const grid = el("div", { class: "grid" });
  const content = el("div", {}, grid);

  const jikanInput = el("input", { type: "search", placeholder: "Rechercher sur MyAnimeList (ex: Kurisu, Rem, Saber)…", "aria-label": "Rechercher sur MyAnimeList" });
  const jikanGrid = el("div", { class: "grid" });
  const jikanStatus = el("p", { class: "view-subtitle" }, "Recherche de personnages via Jikan API v4");
  let lastJikanResults = [];

  const importedMalIds = new Set();

  const fetchJikanDirect = async (query) => {
    const cleanQ = String(query || "").trim();
    const url = cleanQ
      ? `https://api.jikan.moe/v4/characters?q=${encodeURIComponent(cleanQ)}&order_by=favorites&sort=desc&limit=12`
      : "https://api.jikan.moe/v4/top/characters?limit=12";
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Erreur API Jikan (${resp.status}).`);
    const json = await resp.json();
    return (json.data || []).filter(r => r && r.mal_id && r.name).map(raw => ({
      mal_id: Number(raw.mal_id),
      name: String(raw.name || "").trim(),
      description: String(raw.about || "").replace(/\(Source:[^)]+\)\s*$/i, "").trim().slice(0, 4000),
      image_url: raw?.images?.jpg?.image_url || raw?.images?.webp?.image_url || null,
      favorites: Number(raw.favorites || 0),
      imported: importedMalIds.has(Number(raw.mal_id))
    }));
  };

  const importItems = async (payload) => {
    const res = await guard(() => Api.importJikan(payload));
    if (!res) return;
    for (const c of payload.characters || []) {
      if (c?.mal_id) importedMalIds.add(Number(c.mal_id));
    }
    toast(res.total ? `${res.total} personnage${res.total > 1 ? "s" : ""} importé${res.total > 1 ? "s" : ""}` : "Déjà dans le catalogue");
    await load();
    await loadJikan(jikanInput.value.trim());
  };

  const loadJikan = async (query) => {
    jikanPanel.dataset.loaded = "1";
    jikanStatus.textContent = "Interrogation de Jikan (MyAnimeList)…";
    let items = null;
    try {
      items = await Api.jikanSearch(query);
    } catch {
      try {
        items = await fetchJikanDirect(query);
      } catch (err) {
        toast("Erreur : " + err.message);
      }
    }
    if (!items) {
      jikanStatus.textContent = "Impossible de joindre Jikan pour le moment.";
      return;
    }
    lastJikanResults = items;
    jikanStatus.textContent = query ? `${items.length} résultats Jikan pour « ${query} »` : `Top ${items.length} personnages populaires sur MyAnimeList`;
    jikanGrid.replaceChildren(...items.map(item => {
      const isImported = item.imported || importedMalIds.has(Number(item.mal_id));
      const btn = isImported
        ? el("button", { disabled: "disabled", class: "ghost" }, "Déjà importé")
        : el("button", { class: "primary", onclick: () => importItems({ characters: [item] }) }, iconSvg(ICONS.download, 15), "Importer");
      return characterCard(item, el("div", { class: "actions" },
        el("span", { class: "view-subtitle", style: "margin:0;margin-right:auto" }, `${item.favorites.toLocaleString("fr-FR")} favs MAL`),
        btn));
    }));
  };

  jikanPanel.replaceChildren(
    el("div", { class: "jikan-header" },
      el("div", {}, el("h3", { class: "section-heading", style: "border:0;padding:0;margin:0" }, "Importer depuis Jikan (MyAnimeList)"), jikanStatus),
      el("div", { class: "toolbar-actions" },
        el("div", { class: "search-wrap" }, iconSvg(ICONS.search, 16), jikanInput),
        el("button", { onclick: () => loadJikan(jikanInput.value.trim()) }, "Rechercher"),
        el("button", { class: "ghost", onclick: () => { jikanInput.value = ""; loadJikan(""); } }, "Top populaires"),
        el("button", { onclick: () => lastJikanResults.length && importItems({ characters: lastJikanResults }) }, "Tout importer")
      )),
    jikanGrid
  );
  jikanInput.addEventListener("keydown", e => { if (e.key === "Enter") loadJikan(jikanInput.value.trim()); });

  const load = async () => {
    const q = input.value.trim();
    const list = await guard(() => Api.characters(q)); if (!list) return;
    subtitle.textContent = `${list.length} personnage${list.length > 1 ? "s" : ""}${q ? ` pour « ${q} »` : " disponibles"}`;
    if (!list.length) {
      content.replaceChildren(emptyState(`Aucun personnage trouvé pour « ${q} ».`, "Réinitialiser la recherche", () => { input.value = ""; load(); }));
      return;
    }
    grid.replaceChildren(...list.map(c => {
      const valLabel = el("span", { class: "rating-val" }, "—/10");
      const slider = el("input", {
        type: "range",
        min: "0",
        max: "10",
        step: "1",
        value: "5",
        "aria-label": "Note de 0 à 10",
        oninput: e => { valLabel.textContent = `${e.target.value}/10`; },
        onchange: e => {
          const score = +e.target.value;
          valLabel.textContent = `${score}/10`;
          guard(() => Api.rate(c.id, score).then(() => toast(`Noté ${score}/10`)));
        }
      });
      return characterCard(c, el("div", { class: "actions" },
        el("button", { class: "icon-btn", title: "Favori", "aria-label": "Favori", onclick: () => guard(() => Api.addFavorite(c.id).then(() => toast("Ajouté aux favoris"))) }, iconSvg(ICONS.fav)),
        el("button", { class: "icon-btn ghost", title: "Je n'aime pas", "aria-label": "Je n'aime pas", onclick: () => guard(() => Api.feedback(c.id, "dislike").then(() => toast("Noté : je n'aime pas"))) }, iconSvg(ICONS.dislike)),
        el("div", { class: "rating-range" }, slider, valLabel)));
    }));
    content.replaceChildren(grid);
  };
  input.addEventListener("input", () => { clearTimeout(input._t); input._t = setTimeout(load, 250); });
  view.replaceChildren(toolbar, jikanPanel, content);
  load();
}

async function showFavorites() {
  view.replaceChildren(viewToolbar("Favoris", "Chargement…"));
  const list = await guard(() => Api.favorites()); if (!list) return;
  const subtitle = list.length ? `${list.length} personnage${list.length > 1 ? "s" : ""} enregistré${list.length > 1 ? "s" : ""}` : "Aucun personnage enregistré";
  view.replaceChildren(
    viewToolbar("Favoris", subtitle),
    list.length
      ? el("div", { class: "grid" }, list.map(c => characterCard(c, el("div", { class: "actions" },
          el("button", { class: "icon-btn ghost", title: "Retirer des favoris", "aria-label": "Retirer des favoris", onclick: async () => { await guard(() => Api.removeFavorite(c.id)); showFavorites(); } }, iconSvg(ICONS.remove)))))
        )
      : emptyState("Aucun favori pour l'instant.", "Parcourir le catalogue", () => go("catalog")));
}

async function showProfile() {
  view.replaceChildren(viewToolbar("Ton profil", "Analyse de tes préférences…"));
  const p = await guard(() => Api.profile()); if (!p) return;
  const maturityPct = Math.round(p.maturity * 100);
  const kpi = (label, value) => el("div", { class: "kpi-cell" }, el("span", { class: "kpi-label" }, label), el("strong", { class: "kpi-value" }, String(value)));

  const traitRow = (t, avoid = false) => {
    const [, val] = t.trait.split(":");
    const [cat] = t.trait.split(":");
    const fillPct = avoid ? Math.max(8, Math.round((1 - t.weight) * 100)) : Math.min(100, Math.round((t.weight / 3) * 100));
    return el("li", { class: "trait-row" },
      el("div", {}, el("span", { class: "trait-name" }, val.replace(/_/g, " ")), el("span", { class: "trait-cat" }, cat)),
      el("span", { class: "trait-metrics" }, `poids ${t.weight.toFixed(2)} · conf. ${Math.round(t.confidence * 100)} %`),
      el("div", { class: "trait-bar" + (avoid ? " avoid" : "") }, el("i", { style: `width:${fillPct}%` })));
  };

  view.replaceChildren(
    viewToolbar("Ton profil", "Synthèse de tes interactions et préférences apprises"),
    el("div", { class: "kpi-strip" },
      kpi("Signaux", p.n_signals),
      kpi("Favoris", p.favorites),
      kpi("Notes", p.ratings),
      kpi("Seuil", p.threshold != null ? `${p.threshold} %` : "—")),
    el("div", { class: "maturity-block" },
      el("div", { class: "maturity-head" }, el("span", {}, "Maturité du profil"), el("strong", {}, `${maturityPct} %`)),
      el("div", { class: "bar" }, el("i", { style: `width:${maturityPct}%` }))),
    el("div", { class: "profile-columns" },
      el("section", {},
        el("h3", { class: "section-heading" }, "Traits appréciés"),
        p.top_traits.length ? el("ul", { class: "trait-list" }, p.top_traits.map(t => traitRow(t, false)))
                            : el("p", { class: "view-subtitle" }, "Ajoute des favoris ou des notes positives pour révéler tes traits favoris.")),
      el("section", {},
        el("h3", { class: "section-heading" }, "Traits évités"),
        p.avoided_traits.length ? el("ul", { class: "trait-list" }, p.avoided_traits.map(t => traitRow(t, true)))
                                : el("p", { class: "view-subtitle" }, "Aucun trait évité détecté pour le moment."))),
    el("section", {},
      el("h3", { class: "section-heading" }, "Groupes de goûts"),
      p.taste_groups.length
        ? el("ul", { class: "group-list" }, p.taste_groups.map((g, idx) =>
            el("li", { class: "group-row" }, el("div", {}, g.join(" · ")), el("span", {}, `Groupe ${idx + 1}`))))
        : el("p", { class: "view-subtitle" }, "Les groupes apparaissent dès que tu apprécies plusieurs personnages.")));
}

const pages = { reco: () => showReco(false), catalog: showCatalog, favorites: showFavorites, profile: showProfile };
function go(name) { current = name; tabs.forEach(b => b.classList.toggle("active", b.dataset.page === name)); pages[name](); }
tabs.forEach(b => b.addEventListener("click", () => go(b.dataset.page)));

function showWelcome(message = "Connecte-toi avec Discord pour retrouver tes favoris et obtenir tes recommandations.") {
  const discordBtn = el("button", {
    class: "primary",
    type: "button",
    onclick: async () => {
      discordBtn.disabled = true;
      discordBtn.textContent = "Connexion Discord…";
      try {
        await Auth.signIn();
      } catch (err) {
        toast("Connexion : " + err.message);
      } finally {
        discordBtn.disabled = false;
        discordBtn.textContent = "Connexion Discord";
      }
    }
  }, "Connexion Discord");

  const configNote = !Auth.isDiscordConfigured()
    ? el("div", { class: "welcome-note" },
        el("p", {}, "Ajoute DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET dans Settings > Secrets avec cette URL de redirection Discord :"),
        el("code", {}, Auth.getCallbackUrl()))
    : null;

  let demoBlock = null;
  if (Auth.canUseDevMode()) {
    const input = el("input", { type: "text", placeholder: "Pseudo (ex: demo)", value: "demo", "aria-label": "Pseudo mode démo" });
    const demoBtn = el("button", {
      type: "button",
      onclick: async () => {
        try {
          await Auth.signInDev(input.value);
        } catch (err) {
          toast("Erreur : " + err.message);
        }
      }
    }, "Mode démo");
    demoBlock = el("div", { class: "welcome-demo" },
      el("span", { class: "welcome-divider" }, "ou"),
      el("div", { class: "welcome-actions" }, input, demoBtn));
  }

  view.replaceChildren(el("section", { class: "welcome" },
    el("h2", {}, "Bienvenue sur Waifu Recommendation Engine"),
    el("p", {}, message),
    el("div", { class: "welcome-actions" }, discordBtn),
    configNote,
    demoBlock));
}

async function refreshAuth(user, error) {
  if (error) {
    authStatus.textContent = "Configuration à vérifier";
    authButton.textContent = "Connexion indisponible";
    authButton.disabled = true;
    showWelcome(error.message);
    return;
  }
  authButton.disabled = false;
  if (user) {
    const isDiscord = user.provider === "discord";
    const isDev = user.provider === "dev" || (!isDiscord && Auth.getMode() === "dev");
    const name = user.user_metadata?.full_name || user.user_metadata?.name || user.email || "Connecté";
    if (isDiscord && user.user_metadata?.avatar_url) {
      authStatus.replaceChildren(
        el("img", { class: "auth-avatar", src: user.user_metadata.avatar_url, alt: "" }),
        document.createTextNode(name)
      );
    } else {
      authStatus.textContent = isDev ? `Mode démo (${name})` : name;
    }
    authButton.textContent = "Déconnexion";
    go(current);
  } else {
    authStatus.textContent = "Non connecté";
    authButton.textContent = "Connexion Discord";
    showWelcome();
  }
}

authButton.addEventListener("click", async () => {
  authButton.disabled = true;
  try {
    const user = await Auth.getUser();
    if (user) await Auth.signOut();
    else await Auth.signIn();
  } catch (error) {
    toast("Connexion : " + error.message);
  } finally {
    authButton.disabled = false;
  }
});

Auth.onChange((user, error) => refreshAuth(user, error));
