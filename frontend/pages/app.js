const view = document.getElementById("view"), tabs = document.querySelectorAll("nav button");
const authButton = document.getElementById("auth-button"), authStatus = document.getElementById("auth-status");
let current = "reco";
function toast(msg) { const t = el("div", { class: "toast" }, msg); document.body.append(t); setTimeout(() => t.remove(), 2500); }
async function guard(fn) { try { return await fn(); } catch (e) { toast("Erreur : " + e.message); } }

async function showReco(refresh = false) {
  view.replaceChildren(el("p", {}, "Calcul des recommandations…"));
  const data = await guard(() => Api.recommendations(refresh)); if (!data) return;
  const onAction = async (kind, item) => {
    const id = item.character_id;
    await guard(() => kind === "fav" ? Api.addFavorite(id) : Api.feedback(id, kind === "like" ? "like" : "not_interested"));
    showReco(false);
  };
  view.replaceChildren(
    el("p", {}, `Seuil dynamique : ${data.meta.threshold} % · profil ${Math.round(data.meta.maturity * 100)} % mature · `,
      el("button", { onclick: () => showReco(true) }, "🔄 Nouvelles suggestions")),
    data.items.length ? el("div", { class: "grid" }, data.items.map(i => recommendationCard(i, onAction)))
                      : el("p", {}, "Aucune suggestion : ajoute des favoris depuis le catalogue."));
}

async function showCatalog() {
  const input = el("input", { type: "search", placeholder: "Rechercher un personnage…" });
  const grid = el("div", { class: "grid" });
  const load = async () => {
    const list = await guard(() => Api.characters(input.value.trim())); if (!list) return;
    grid.replaceChildren(...list.map(c => characterCard(c, el("div", { class: "actions" },
      el("button", { onclick: () => guard(() => Api.addFavorite(c.id).then(() => toast("Ajouté aux favoris"))) }, "❤️ Favori"),
      el("select", { onchange: e => e.target.value && guard(() => Api.rate(c.id, +e.target.value).then(() => toast("Noté"))) },
        el("option", { value: "" }, "Note…"), ...Array.from({ length: 10 }, (_, i) => el("option", { value: i + 1 }, `${i + 1}/10`))),
      el("button", { class: "ghost", onclick: () => guard(() => Api.feedback(c.id, "dislike").then(() => toast("Noté : je n'aime pas"))) }, "👎")))));
  };
  input.addEventListener("input", () => { clearTimeout(input._t); input._t = setTimeout(load, 250); });
  view.replaceChildren(input, el("br"), grid); load();
}

async function showFavorites() {
  const list = await guard(() => Api.favorites()); if (!list) return;
  view.replaceChildren(list.length ? el("div", { class: "grid" }, list.map(c => characterCard(c, el("div", { class: "actions" },
    el("button", { class: "ghost", onclick: async () => { await guard(() => Api.removeFavorite(c.id)); showFavorites(); } }, "Retirer")))))
    : el("p", {}, "Aucun favori pour l'instant."));
}

async function showProfile() {
  const p = await guard(() => Api.profile()); if (!p) return;
  const row = t => el("li", {}, `${t.trait.split(":")[1].replace(/_/g, " ")} (${t.trait.split(":")[0]}) · poids ${t.weight.toFixed(2)} · confiance ${Math.round(t.confidence * 100)} %`);
  view.replaceChildren(
    el("h2", {}, "Ton profil"), el("p", {}, `${p.n_signals} signaux · ${p.favorites} favoris · ${p.ratings} notes`),
    el("div", { class: "bar" }, el("i", { style: `width:${Math.round(p.maturity * 100)}%` })),
    el("h3", {}, "Traits appréciés"), el("ul", {}, p.top_traits.map(row)),
    el("h3", {}, "Traits évités"), el("ul", {}, p.avoided_traits.map(row)),
    el("h3", {}, "Groupes de goûts"), el("ul", {}, p.taste_groups.map(g => el("li", {}, g.join(", ")))));
}

const pages = { reco: () => showReco(false), catalog: showCatalog, favorites: showFavorites, profile: showProfile };
function go(name) { current = name; tabs.forEach(b => b.classList.toggle("active", b.dataset.page === name)); pages[name](); }
tabs.forEach(b => b.addEventListener("click", () => go(b.dataset.page)));

function showWelcome(message = "Connecte-toi avec Discord pour retrouver tes favoris et obtenir tes recommandations.") {
  const isDev = Auth.getMode() === "dev";
  if (isDev) {
    const input = el("input", { type: "text", placeholder: "Pseudo (ex: demo)", value: "demo" });
    const btn = el("button", { onclick: () => Auth.signIn(input.value) }, "Connexion Démo");
    view.replaceChildren(el("section", { class: "welcome" },
      el("h2", {}, "Bienvenue sur Waifu Recommendation Engine"),
      el("p", {}, "Saisis un pseudo pour explorer le catalogue et obtenir tes recommandations."),
      el("div", { class: "actions", style: "justify-content:center;margin-top:1rem" }, input, btn)));
    return;
  }
  view.replaceChildren(el("section", { class: "welcome" },
    el("h2", {}, "Bienvenue sur Waifu Recommendation Engine"),
    el("p", {}, message),
    el("p", {}, "Ton profil et tes interactions seront sauvegardés sur ton compte Supabase.")));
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
  const isDev = Auth.getMode() === "dev";
  if (user) {
    const name = user.user_metadata?.full_name || user.user_metadata?.name || user.email || "Connecté";
    authStatus.textContent = isDev ? `Mode démo (${name})` : name;
    authButton.textContent = "Déconnexion";
    go(current);
  } else {
    authStatus.textContent = "Non connecté";
    authButton.textContent = isDev ? "Connexion Démo" : "Connexion Discord";
    showWelcome();
  }
}
authButton.addEventListener("click", async () => {
  authButton.disabled = true;
  try {
    const user = await Auth.getUser();
    if (user) await Auth.signOut(); else await Auth.signIn();
  } catch (error) {
    toast("Connexion : " + error.message);
    authButton.disabled = false;
  }
});
Auth.onChange((user, error) => refreshAuth(user, error));
