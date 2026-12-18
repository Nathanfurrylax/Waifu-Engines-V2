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

function safeImage(url) {
  return typeof url === "string" && /^https?:\/\//.test(url) ? el("img", { src: url, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : el("div", { class: "noimg" }, "?");
}

function characterCard(c, actions) {
  return el("article", { class: "card" }, safeImage(c.image_url),
    el("div", { class: "body" }, el("h3", {}, c.name), el("p", {}, (c.description || "").slice(0, 160)), actions));
}

function recommendationCard(item, onAction) {
  const btn = (label, fn, cls = "") => el("button", { class: cls, onclick: fn }, label);
  const actions = el("div", { class: "actions" },
    btn("❤️ Favori", () => onAction("fav", item)), btn("👍", () => onAction("like", item)),
    btn("🚫 Pas intéressé", () => onAction("skip", item), "ghost"));
  const card = characterCard(item.character, actions);
  const body = card.querySelector(".body");
  body.insertBefore(el("div", { class: "meta" },
    el("span", { class: "badge " + item.category }, LABELS[item.category] || item.category),
    el("strong", {}, item.compatibility.toFixed(0) + " %"), el("small", {}, ` confiance ${item.confidence.toFixed(0)} %`)), body.children[1]);
  if (item.text && item.text.length) body.insertBefore(el("ul", { class: "why" }, item.text.slice(0, 3).map(t => el("li", {}, t))), actions);
  return card;
}
