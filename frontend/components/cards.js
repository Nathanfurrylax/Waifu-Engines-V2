// Construction DOM sans innerHTML : le contenu venant de l'API ne peut pas injecter de HTML.
function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
const LABELS = { direct: "Très proche", similar_discovery: "Découverte voisine", free_exploration: "Exploration" };

function safeImage(url, name = "") {
  if (typeof url === "string" && /^https?:\/\//.test(url)) {
    return el("img", { src: url, alt: name, loading: "lazy", referrerpolicy: "no-referrer" });
  }
  const initials = String(name || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || "").join("") || "?";
  return el("div", { class: "noimg", "aria-hidden": "true" }, initials);
}

function characterCard(c, actions) {
  return el("article", { class: "card" }, safeImage(c.image_url, c.name),
    el("div", { class: "body" }, el("h3", {}, c.name), el("p", {}, (c.description || "").slice(0, 160)), actions));
}

function iconSvg(d, size = 18) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

const ICONS = {
  fav: "M12 21s-6.7-4.35-9.33-8.22C.93 10.22 1.56 6.72 4.34 5.18 6.4 4.04 9 4.58 10.6 6.32L12 7.84l1.4-1.52c1.6-1.74 4.2-2.28 6.26-1.14 2.78 1.54 3.41 5.04 1.67 7.6C18.7 16.65 12 21 12 21z",
  like: "M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z",
  dislike: "M17 14V2M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z",
  skip: "M4.93 4.93l14.14 14.14M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Z",
  remove: "M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z",
  refresh: "M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16M16 16h5v5",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"
};

function recommendationCard(item, onAction) {
  const btn = (iconKey, title, fn, cls = "") =>
    el("button", { class: ("icon-btn " + cls).trim(), title, "aria-label": title, onclick: fn }, iconSvg(ICONS[iconKey]));
  const actions = el("div", { class: "actions" },
    btn("fav", "Favori", () => onAction("fav", item)),
    btn("like", "J'aime", () => onAction("like", item)),
    btn("skip", "Pas intéressé", () => onAction("skip", item), "ghost"));
  const card = characterCard(item.character, actions);
  const body = card.querySelector(".body");
  body.insertBefore(el("div", { class: "meta" },
    el("span", { class: "cat " + item.category }, LABELS[item.category] || item.category),
    el("span", { "aria-hidden": "true" }, "·"),
    el("strong", {}, item.compatibility.toFixed(0) + " %"),
    el("span", { "aria-hidden": "true" }, "·"),
    el("span", {}, `confiance ${item.confidence.toFixed(0)} %`)), body.children[1]);
  if (item.text && item.text.length) body.insertBefore(el("ul", { class: "why" }, item.text.slice(0, 3).map(t => el("li", {}, t))), actions);
  return card;
}
