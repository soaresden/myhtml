const PLATFORMS = {
  web: "Web", android: "Android", wear: "Wear OS",
  ps1: "PS1", ps2: "PS2", gb: "Game Boy", gbc: "Game Boy Color", gba: "GBA",
  xbox: "Xbox", xbox360: "Xbox 360", switch: "Switch", pc: "PC", handheld: "Retroid"
};
const HOME = { id: "", label: "Accueil", short: "Accueil", icon: "✦", color: "#e11d74", en: { label: "Home", short: "Home" } };
// group : le jeu ou la console ouvert ({ type: "game" | "console", id }), sinon null
const state = { view: "", group: null, query: "" };
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

function escapeHtml(value){
  return String(value).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
}

/* ── Langue : le même bouton 🇬🇧 EN / 🇫🇷 FR que sur mes autres pages ──
   Choix mémorisé dans sb.lang, sinon langue du navigateur. */
let LANG = null;
try { LANG = localStorage.getItem("sb.lang"); } catch (e) {}
if (LANG !== "fr" && LANG !== "en") LANG = /^fr/i.test(navigator.language || "") ? "fr" : "en";
document.documentElement.lang = LANG;
const EN = LANG === "en";
const T = (fr, en) => (EN ? en : fr);
// Texte d'une fiche, d'une catégorie ou d'un jeu dans la langue choisie (repli sur le français)
const L = (o, key) => (EN && o.en && o.en[key]) || o[key];
if (EN) {
  $$("[data-en]").forEach((e) => { e.innerHTML = e.getAttribute("data-en"); });
  $$("[data-en-placeholder]").forEach((e) => { e.placeholder = e.getAttribute("data-en-placeholder"); });
  $$("[data-en-label]").forEach((e) => { e.setAttribute("aria-label", e.getAttribute("data-en-label")); if (e.title) e.title = e.getAttribute("data-en-label"); });
  document.title = "soaresden · the workshop";
}
$$(".lang-btn").forEach((b) => {
  b.textContent = EN ? "🇫🇷 FR" : "🇬🇧 EN";
  b.title = "Français / English";
  b.addEventListener("click", () => {
    try { localStorage.setItem("sb.lang", EN ? "fr" : "en"); } catch (e) {}
    location.reload();
  });
});

const catOf = (p) => CATEGORIES.find((c) => c.id === p.cat);
const gameOf = (id) => GAMES.find((g) => g.id === id);
// Deux façons de regrouper : par jeu (Mods…) ou par console (Outils consoles)
const GROUPS = { game: { list: GAMES, slug: "jeu", field: "game" }, console: { list: CONSOLES, slug: "console", field: "console" } };
const groupOf = (type, id) => GROUPS[type].list.find((x) => x.id === id);
const groupProjects = (type, id) => PROJECTS.filter((p) => p[GROUPS[type].field] === id);
const colorOf = (p) => p.accent || catOf(p).color;
const isLive = (p) => p.url.startsWith("https://soaresden.github.io/");
// Un projet a une catégorie principale (cat) et peut apparaître dans d'autres (also)
const inCat = (p, id) => p.cat === id || (p.also || []).includes(id);
// Un jeu ou une console a sa propre vignette dès qu'il a au moins deux projets
// Projets d'un jeu (ou d'une console) dans une catégorie donnée : un groupe reste dans sa catégorie
const groupIn = (type, id, view) => groupProjects(type, id).filter((p) => !view || inCat(p, view));

/* ── Thème : auto → clair → sombre ────────────────────── */
const THEMES = ["auto", "light", "dark"];
function applyTheme(theme){
  if (theme === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  $$(".theme-btn").forEach((b) => {
    b.textContent = { auto: "◐", light: "☀", dark: "☾" }[theme];
    b.title = { auto: T("Thème : automatique", "Theme: automatic"), light: T("Thème : clair", "Theme: light"), dark: T("Thème : sombre", "Theme: dark") }[theme];
  });
}
let theme = "auto";
try { theme = localStorage.getItem("theme") || "auto"; } catch (e) {}
if (!THEMES.includes(theme)) theme = "auto";
applyTheme(theme);
$$(".theme-btn").forEach((b) => b.addEventListener("click", () => {
  theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  applyTheme(theme);
  try { localStorage.setItem("theme", theme); } catch (e) {}
}));

/* ── Ce qu'affiche chaque vue ─────────────────────────────
   Dans une catégorie, les projets d'un même jeu (ou d'une même console, selon
   groupBy de la catégorie) sont remplacés par une seule vignette ; un clic ouvre
   #/jeu/<id> ou #/console/<id> avec tous ses projets. */
function itemsFor(view, group, query){
  const q = (query || "").trim().toLowerCase();
  if (q) {
    return PROJECTS.filter((p) => [p.title, L(p, "title"), p.kind, L(p, "kind"), p.desc, L(p, "desc"),
      L(catOf(p), "label"), p.game ? gameOf(p.game).name : "", ...p.platforms.map((k) => PLATFORMS[k])]
      .join(" ").toLowerCase().includes(q)).map((p) => ({ p }));
  }
  if (group) return groupIn(group.type, group.id, view).map((p) => ({ p }));
  if (!view) return PROJECTS.filter((p) => p.wide).map((p) => ({ p }));
  const type = CATEGORIES.find((c) => c.id === view).groupBy || "game";
  const field = GROUPS[type].field;
  const out = [], seen = new Set();
  for (const p of PROJECTS.filter((x) => inCat(x, view))) {
    const id = p[field];
    if (id && groupIn(type, id, view).length > 1) {
      if (!seen.has(id)) { seen.add(id); out.push({ g: groupOf(type, id), type, view }); }
    } else out.push({ p });
  }
  return out;
}
const currentItems = () => itemsFor(state.view, state.group, state.query);
// Catégorie à allumer dans le menu (et vers laquelle revenir) sur la page d'un jeu ou d'une console
const homeCatOf = (group) => state.view || catOf(groupProjects(group.type, group.id)[0]).id;

/* ── Navigation ───────────────────────────────────────────
   Ordinateur : colonne d'icônes, le nom apparaît au survol.
   Mobile : bouton « Catégories » qui ouvre une grille. Même liste dans les deux. */
function renderNav(){
  const items = [HOME, ...CATEGORIES];
  // Sur la page d'un jeu, on garde allumée la catégorie d'où il vient
  const active = state.group ? homeCatOf(state.group) : state.view;
  const html = items.map((c) => {
    const n = c.id ? PROJECTS.filter((p) => inCat(p, c.id)).length : "";
    const current = !state.query && active === c.id ? ' aria-current="page"' : "";
    return `<a class="nav-item" href="#/${c.id}" data-cat="${c.id || "home"}" style="--c:${c.color}"${current} aria-label="${escapeHtml(L(c, "label"))}">
      <span class="nav-ico" aria-hidden="true">${c.icon}</span>
      <span class="nav-label">${escapeHtml(L(c, "label"))}${n ? ` <span class="nav-n">${n}</span>` : ""}</span>
    </a>`;
  }).join("");
  $("#nav").innerHTML = html;
  $("#catGrid").innerHTML = html;
  const cur = items.find((c) => c.id === active) || HOME;
  const g = state.group && groupOf(state.group.type, state.group.id);
  const label = state.query ? T("Recherche", "Search") : g ? g.short : L(cur, "short") || L(cur, "label");
  $("#catToggle").innerHTML = `<span aria-hidden="true">${state.query ? "⌕" : g ? g.icon : cur.icon}</span> ${escapeHtml(label)} <span aria-hidden="true">▾</span>`;
}

// Même structure d'en-tête partout (titre + une phrase) : la place laissée
// aux vignettes est donc identique d'une vue à l'autre.
// L'icône du titre joue l'animation de sa catégorie quand on arrive sur la page
// (pas à chaque lettre tapée dans la recherche).
let lastView = null;
const headIco = (cat, icon) => `<span class="head-ico" data-cat="${cat}">${icon}</span>`;
function renderHead(items){
  let title, sub;
  if (state.query.trim()) {
    const n = items.length;
    title = `${headIco("search", "⌕")} ${T("Recherche", "Search")}`;
    sub = T(`${n} projet${n > 1 ? "s" : ""} pour « ${escapeHtml(state.query.trim())} »`, `${n} project${n > 1 ? "s" : ""} for “${escapeHtml(state.query.trim())}”`);
  } else if (state.group) {
    const g = groupOf(state.group.type, state.group.id);
    const back = homeCatOf(state.group);
    title = `<a class="back" href="#/${back}" aria-label="${T("Retour", "Back")}">←</a> ${headIco(state.group.type, g.icon)} ${escapeHtml(L(g, "name"))}`;
    sub = escapeHtml(L(g, "blurb"));
  } else if (!state.view) {
    title = `${headIco("home", "✦")} ${T("Projets <em>phares</em>", "Featured <em>projects</em>")}`;
    sub = T(`${PROJECTS.length} projets faits maison pour mes passions : plongée, violon, jeux, consoles rétro…`,
      `${PROJECTS.length} home-made projects for my passions: scuba diving, violin, games, retro consoles…`);
  } else {
    const c = CATEGORIES.find((x) => x.id === state.view);
    title = `${headIco(c.id, c.icon)} ${escapeHtml(L(c, "label"))}`;
    sub = escapeHtml(L(c, "blurb"));
  }
  $("#viewHead").innerHTML = `<h1>${title}</h1><p>${sub}</p>`;
}

// À monter quand une capture de shots/ est remplacée (sinon le navigateur garde l'ancienne)
const SHOTS_VERSION = 12;
const img = (shot) => `<img src="shots/${shot}.jpg?v=${SHOTS_VERSION}" alt="" loading="lazy" decoding="async" width="900" height="337">`;
function artFor(p){
  if (p.shot) return img(p.shot);
  return artSvg({ ...p, accent: colorOf(p) });
}
const NEW = () => T("Nouveau", "New");

function tileHtml(item, i, showCat){
  if (item.g) {
    const g = item.g, list = groupIn(item.type, g.id, item.view), n = list.length;
    const art = g.shot ? img(g.shot) : g.art ? artSvg({ art: g.art, title: g.name, accent: g.color }) : artFor(list[0]);
    return `<a class="tile tile-game" href="#/${GROUPS[item.type].slug}/${g.id}" style="--c:${g.color};--n:${i}">
      <span class="tile-art">${art}<span class="tile-count">${n} ${T("projets", "projects")}</span></span>
      <span class="tile-cap">
        <span class="tile-kind">${g.icon} ${item.type === "console" ? "Console" : T("Jeu", "Game")}</span>
        <span class="tile-title">${escapeHtml(L(g, "name"))}</span>
      </span>
    </a>`;
  }
  const p = item.p;
  // Ligne du dessus : la catégorie (accueil, recherche), sinon le jeu puis le type
  const kind = showCat ? `${catOf(p).icon} ${escapeHtml(L(catOf(p), "label"))}`
    : (p.game && !(state.group && state.group.type === "game") ? `${escapeHtml(gameOf(p.game).short)} · ` : "") + escapeHtml(L(p, "kind"));
  return `<button class="tile" type="button" data-i="${PROJECTS.indexOf(p)}" style="--c:${colorOf(p)};--n:${i}">
      <span class="tile-art">${artFor(p)}${p.new ? `<span class="tile-new">${NEW()}</span>` : ""}</span>
      <span class="tile-cap">
        <span class="tile-kind">${kind}</span>
        <span class="tile-title">${escapeHtml(L(p, "title"))}</span>
      </span>
    </button>`;
}

function renderTiles(items, entering){
  const showCat = (!state.view && !state.group) || state.query.trim();
  $("#tiles").classList.toggle("enter", entering);
  $("#tiles").innerHTML = items.length ? items.map((it, i) => tileHtml(it, i, showCat)).join("")
    : `<p class="empty">${T("Rien trouvé 🤿 Essaie un autre mot.", "Nothing found 🤿 Try another word.")}</p>`;
  fit();
}

function render(){
  const items = currentItems();
  const viewKey = state.query.trim() ? "search" : state.group ? state.group.type + "/" + state.group.id : state.view;
  const entering = viewKey !== lastView;
  lastView = viewKey;
  // La page prend la couleur de sa catégorie ou de son jeu (transition douce, cf. @property --pc)
  const cat = CATEGORIES.find((c) => c.id === state.view);
  const color = state.query.trim() ? "#64748b" : state.group ? groupOf(state.group.type, state.group.id).color : cat ? cat.color : HOME.color;
  document.documentElement.style.setProperty("--pc", color);
  renderNav();
  renderHead(items);
  $("#viewHead").classList.toggle("play", entering);
  renderTiles(items, entering);
}

/* ── Vignettes : une seule taille pour tout le site ─────
   La taille dépend de l'écran, pas de la vue : on la calcule pour que la vue
   la plus remplie (catégorie ou jeu, une fois les jeux regroupés) tienne sans
   défiler, et toutes les vues l'utilisent. Vignette = illustration 8:3 + légende. */
const MAX_ITEMS = Math.max(
  itemsFor("", null, "").length,
  ...CATEGORIES.map((c) => itemsFor(c.id, null, "").length),
  ...GAMES.map((g) => groupProjects("game", g.id).length),
  ...CONSOLES.map((c) => groupProjects("console", c.id).length)
);
function fit(){
  const box = $("#tiles");
  const W = box.clientWidth, H = box.clientHeight;
  if (!W || !H) return;
  const css = getComputedStyle(box);
  const gap = parseFloat(css.columnGap) || 12;
  const cap = parseFloat(css.getPropertyValue("--cap")) || 52;
  const mobile = matchMedia("(max-width: 760px)").matches;
  // Téléphone à l'horizontale : peu de hauteur, donc des lignes sur plusieurs colonnes
  const short = matchMedia("(max-height: 540px)").matches;
  box.classList.toggle("short", short);
  if (short) {
    const n = W >= 520 ? 3 : 2, lines = Math.ceil(MAX_ITEMS / n);
    box.classList.add("rows");
    box.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`;
    box.style.gridAutoRows = `${Math.floor((H - 6 * (lines - 1)) / lines)}px`;
    return;
  }
  const height = (w, c) => { const r = Math.ceil(MAX_ITEMS / c); return r * (w * 3 / 8 + cap) + gap * (r - 1); };

  // Colonnes : 2 (ou 3) sur mobile ; sur ordinateur, le moins de colonnes possible
  // (donc les plus grandes vignettes) tant que tout tient en hauteur.
  let cols = mobile ? (W >= 520 ? 3 : 2) : 6;
  if (!mobile) {
    for (let c = 2; c <= 6; c++) {
      if (height((W - gap * (c - 1)) / c, c) <= H) { cols = c; break; }
    }
  }
  // Largeur de vignette : celle de la colonne, réduite si la hauteur manque.
  let w = (W - gap * (cols - 1)) / cols;
  const r = Math.ceil(MAX_ITEMS / cols);
  const wFromH = ((H - gap * (r - 1)) / r - cap) * 8 / 3;
  w = Math.floor(Math.min(w, wFromH, 440));
  box.classList.remove("rows");
  box.style.gridAutoRows = "";
  // Petit téléphone : des vignettes trop petites deviennent illisibles ; on passe
  // à des lignes de même hauteur (image à gauche, titre à droite).
  if (mobile && w < 130) {
    box.classList.add("rows");
    box.style.gridTemplateColumns = "minmax(0, 1fr)";
    box.style.gridAutoRows = `${Math.floor((H - gap * (MAX_ITEMS - 1)) / MAX_ITEMS)}px`;
    return;
  }
  box.style.gridTemplateColumns = `repeat(${cols}, ${Math.max(90, w)}px)`;
}
new ResizeObserver(() => fit()).observe($("#tiles"));

/* ── Fiche projet ─────────────────────────────────────── */
const sheet = $("#sheet");
function openSheet(p){
  const repoUrl = p.repo ? `https://github.com/soaresden/${p.repo}` : null;
  const actions = [
    `<a class="primary" href="${L(p, "url")}" target="_blank" rel="noreferrer">${isLive(p) ? T("Ouvrir", "Open") : T("Voir", "View")} ↗</a>`,
    p.apk ? `<a href="${p.apk}" rel="noreferrer">APK</a>` : "",
    repoUrl && repoUrl !== p.url ? `<a href="${repoUrl}" target="_blank" rel="noreferrer">Code</a>` : ""
  ].join("");
  const g = p.game && gameOf(p.game);
  sheet.style.setProperty("--c", colorOf(p));
  $("#sheetInner").innerHTML = `
    <div class="sheet-art">${artFor(p).replace(' loading="lazy"', "")}
      ${p.video ? `<button class="sheet-play" type="button">▶ ${T("Voir la vidéo", "Watch the video")}</button>` : ""}
      <button class="sheet-close" type="button" aria-label="${T("Fermer", "Close")}">✕</button>
    </div>
    <div class="sheet-body">
      <div class="sheet-kind">${g ? `${g.icon} ${escapeHtml(g.short)} · ` : `${catOf(p).icon} `}${escapeHtml(L(p, "kind"))}${p.new ? `<span class="new">${NEW()}</span>` : ""}</div>
      <h2 id="sheetTitle">${escapeHtml(L(p, "title"))}</h2>
      <p class="sheet-desc">${escapeHtml(L(p, "desc"))}</p>
      ${p.dl ? `<div class="dl" id="dl"><div class="dl-lbl">${T("Chargement des téléchargements…", "Loading downloads…")}</div></div>` : ""}
      ${p.links ? `<div class="sublinks">${p.links.map((l) => `<a href="${EN && l.enUrl || l.url}" target="_blank" rel="noreferrer">${escapeHtml(EN && l.en ? l.en : l.label)}</a>`).join("")}</div>` : ""}
      <div class="sheet-foot">
        <div class="plats">${p.platforms.map((k) => `<span class="plat">${PLATFORMS[k]}</span>`).join("")}</div>
        <div class="actions">${actions}</div>
      </div>
    </div>`;
  const play = sheet.querySelector(".sheet-play");
  if (play) play.addEventListener("click", () => {
    // YouTube seulement au clic (rien n'est chargé avant), sans cookies de suivi
    const id = (EN && p.video.en) || p.video.fr;
    const art = sheet.querySelector(".sheet-art");
    art.classList.add("playing");
    sheet.classList.add("playing");
    art.querySelector("img, svg")?.remove(); play.remove();
    art.insertAdjacentHTML("afterbegin", `<iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0" title="${escapeHtml(L(p, "title"))}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`);
  });
  sheetText = L(p, "desc"); sheetPage = 0;
  sheet.classList.remove("dl-open");
  sheet.showModal();
  sheet.querySelector(".actions a").focus();
  fitSheet();
  if (p.dl) loadDl(p);
}

// Fermer la fiche coupe la vidéo
sheet.addEventListener("close", () => { sheet.querySelector(".sheet-art iframe")?.remove(); sheet.classList.remove("playing"); });

// La fiche tient toujours dans l'écran, sans défiler : l'image puis le texte se resserrent ;
// si ça ne suffit pas (texte long, petit téléphone), le texte passe en pages avec « Suite ».
let sheetText = "", sheetPage = 0;
function fitSheet(){
  const inner = $("#sheetInner"), desc = sheet.querySelector(".sheet-desc");
  if (!sheet.open || !desc) return;
  const fits = () => inner.scrollHeight <= inner.clientHeight && inner.offsetWidth === inner.clientWidth; // la barre peut venir d'une fraction de pixel
  const shrink = () => { for (let k = 0; k <= 12; k++) { sheet.style.setProperty("--k", k / 12); if (fits()) return true; } return false; };
  desc.textContent = sheetText;
  if (!shrink()) {
    const parts = sheetText.match(/[^.!?…]+[.!?…]+\s*|[^.!?…]+$/g) || [sheetText];
    for (let n = 2; n <= 7; n++) {
      const pages = [""], goal = sheetText.length / n;
      for (const x of parts) {
        if (pages.at(-1) && pages.length < n && pages.at(-1).length + x.length / 2 > goal) pages.push("");
        pages[pages.length - 1] += x;
      }
      const put = (t, k) => { desc.textContent = t.trim() + " "; desc.insertAdjacentHTML("beforeend", `<button class="more" type="button">${k + 1 < pages.length ? T("Suite", "More") : T("Début", "Start")} ${k + 1}/${pages.length} ›</button>`); };
      // toutes les pages doivent tenir, pas seulement la plus longue ; même taille partout
      let ok = false;
      for (let k = 0; k <= 12 && !ok; k++) {
        sheet.style.setProperty("--k", k / 12);
        ok = pages.every((t, i) => { put(t, i); return fits(); });
      }
      if (!ok && n < 7) continue;
      sheetPage %= pages.length;
      put(pages[sheetPage], sheetPage);
      break;
    }
  }
  sheetWatch.takeRecords();
}
const sheetWatch = new MutationObserver(() => fitSheet());
sheetWatch.observe($("#sheetInner"), { childList: true, subtree: true });
new ResizeObserver(() => fitSheet()).observe(document.documentElement);
sheet.addEventListener("click", (e) => { const more = e.target.closest(".more");
  if (!more) return;
  // petit écran : le graphique des téléchargements prend la place du texte, et inversement
  if (more.classList.contains("dl-more")) more.textContent = sheet.classList.toggle("dl-open") ? "‹ " + T("Texte", "Text") : T("Graphique", "Chart") + " ›";
  else sheetPage++;
  fitSheet();
  (more.isConnected ? more : sheet.querySelector(".sheet-desc .more"))?.focus();
});
sheet.addEventListener("toggle", () => fitSheet(), true);

/* ── Téléchargements GitHub d'une appli (compteurs publics des Releases) ──
   Aucun pisteur dans l'appli : on lit juste le nombre de téléchargements de chaque APK publié.
   Le système de mise à jour de l'appli télécharge chaque nouvelle version : le chiffre d'une
   version, quelques jours après sa sortie, donne une idée du nombre d'installations actives. */
async function fetchReleases(repo){
  const key = "dl2:" + repo;
  try { const c = JSON.parse(sessionStorage.getItem(key) || "null"); if (c && Date.now() - c.t < 10 * 60e3) return c.d; } catch {}
  const r = await fetch(`https://api.github.com/repos/soaresden/${repo}/releases?per_page=100`, { headers: { Accept: "application/vnd.github+json" } });
  if (!r.ok) throw new Error(r.status);
  const d = (await r.json()).map((x) => ({ tag: x.tag_name, date: x.published_at, assets: x.assets.map((a) => ({ name: a.name, n: a.download_count, at: a.created_at })) }));
  try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); } catch {}
  return d;
}
const fmtN = (n) => n.toLocaleString(EN ? "en-GB" : "fr-FR");
// 2026-11-26-08f → 26/11·08
const shortV = (v) => { const m = v.match(/^\d{4}-(\d{2})-(\d{2})-(\d+)/); return m ? `${m[2]}/${m[1]}·${m[3]}` : v; };
const fmtDay = (d) => new Date(d).toLocaleDateString(EN ? "en-GB" : "fr-FR", { day: "numeric", month: "short" });
async function loadDl(p){
  const box = $("#dl");
  if (!box) return;
  let rel, hist = [];
  try { rel = await fetchReleases(p.dl.repo); } catch { box.remove(); return; }
  // Une seule publication GitHub, modifiée à chaque version : les chiffres des versions remplacées sont gardés dans dl-history.json
  try { hist = (await fetch("dl-history.json", { cache: "no-cache" }).then((r) => r.json()))[p.dl.repo] || []; } catch {}
  if ($("#dl") !== box) return;
  const sum = (r, f) => r.assets.filter((a) => a.name.endsWith(".apk") && f(a.name)).reduce((s, a) => s + a.n, 0);
  // date d'une version = mise en ligne de son APK (la publication, elle, garde sa date de création)
  const live = rel.filter((r) => r.assets.some((a) => a.name.includes(p.dl.match)))
    .map((r) => ({ v: r.tag.replace(/^v/, ""), date: (r.assets.find((a) => a.name.includes(p.dl.match)) || {}).at || r.date, n: sum(r, (n) => n.includes(p.dl.match)), old: p.dl.old ? sum(r, (n) => n.includes(p.dl.old)) : 0 }));
  const rows = [...hist.filter((h) => !live.some((l) => l.v === h.v)), ...live]
    .sort((a, b) => new Date(a.date) - new Date(b.date) || a.v.localeCompare(b.v)).slice(-12);
  if (!rows.length) { box.remove(); return; }
  const total = rows.reduce((s, r) => s + r.n, 0), old = rows.reduce((s, r) => s + r.old, 0), last = rows[rows.length - 1];
  // une barre par version, la dernière étiquetée ; survol / toucher = détail en dessous
  const W = Math.max(240, Math.floor(box.clientWidth - 30)), H = 120, top = 18, bottom = 22, ph = H - top - bottom;
  const max = Math.max(1, ...rows.map((r) => r.n)), band = W / rows.length, bw = Math.min(34, band * .62);
  const bars = rows.map((r, i) => {
    const h = r.n ? Math.max(3, r.n / max * ph) : 0, x = i * band + (band - bw) / 2, y = top + ph - h, rad = Math.min(4, h / 2, bw / 2);
    const shape = h ? `<path class="bar" d="M${x},${top + ph}V${y + rad}Q${x},${y} ${x + rad},${y}H${x + bw - rad}Q${x + bw},${y} ${x + bw},${y + rad}V${top + ph}Z"/>` : "";
    const lbl = i === 0 || i === rows.length - 1 || rows.length <= 6 ? `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${shortV(r.v)}</text>` : "";
    const val = i === rows.length - 1 ? `<text class="val" x="${x + bw / 2}" y="${y - 5}" text-anchor="middle">${fmtN(r.n)}</text>` : "";
    return `<g class="bar-g" data-i="${i}" tabindex="0">${shape}${lbl}${val}<rect class="hit" x="${i * band}" y="0" width="${band}" height="${H}"><title>${r.v} · ${fmtN(r.n)}</title></rect></g>`;
  }).join("");
  const read = (r) => `${r.v} · ${fmtDay(r.date)} · <b>${fmtN(r.n)}</b> ${T(r.n > 1 ? "téléchargements" : "téléchargement", r.n === 1 ? "download" : "downloads")}`;
  const oldTxt = old ? " " + T(`Anciennes installations prévenues du passage au Play Store : ${fmtN(old)}.`, `Old installs told to move to the Play Store: ${fmtN(old)}.`) : "";
  box.innerHTML = `
    <div class="dl-top"><span class="dl-num">${fmtN(total)}</span><span class="dl-lbl">${T("téléchargements de l'APK", "APK downloads")}</span><button class="more dl-more" type="button">${T("Graphique", "Chart")} ›</button></div>
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${T("Téléchargements par version", "Downloads per version")}">
      <line class="base" x1="0" x2="${W}" y1="${top + ph + .5}" y2="${top + ph + .5}"/>${bars}
    </svg>
    <div class="dl-read" id="dlRead">${read(last)}</div>
    <div class="dl-note">${T("Par version, d'après les compteurs publics de GitHub. Chaque Di-Allô F se met à jour toute seule : quelques jours après une sortie, le chiffre d'une version ≈ les installations actives.", "Per version, from GitHub's public counters. Every Di-Allô F updates itself: a few days after a release, a version's count ≈ active installs.")}${oldTxt}</div>
    <details><summary>${T("Tableau", "Table")}</summary><table><thead><tr><th>Version</th><th>Date</th><th>APK</th>${p.dl.old ? `<th>${T("Ancienne", "Old")}</th>` : ""}</tr></thead><tbody>${rows.slice().reverse().map((r) => `<tr><td>${r.v}</td><td>${fmtDay(r.date)}</td><td>${fmtN(r.n)}</td>${p.dl.old ? `<td>${fmtN(r.old)}</td>` : ""}</tr>`).join("")}</tbody></table></details>`;
  const out = box.querySelector("#dlRead"), gs = box.querySelectorAll(".bar-g");
  const pick = (g) => { gs.forEach((x) => x.classList.toggle("on", x === g)); out.innerHTML = read(rows[+g.dataset.i]); };
  gs.forEach((g) => { g.addEventListener("pointerenter", () => pick(g)); g.addEventListener("focus", () => pick(g)); g.addEventListener("click", () => pick(g)); });
}
$("#tiles").addEventListener("click", (e) => {
  const tile = e.target.closest("button.tile");
  if (tile) openSheet(PROJECTS[+tile.dataset.i]);
});
sheet.addEventListener("click", (e) => {
  if (e.target === sheet || e.target.closest(".sheet-close")) sheet.close();
});

/* ── Recherche (en-tête sur ordinateur, bouton sur mobile) ── */
function setQuery(q){
  state.query = q;
  $("#search").value = $("#searchMobile").value = q;
  render();
}
$("#search").addEventListener("input", (e) => setQuery(e.target.value));
$("#searchMobile").addEventListener("input", (e) => setQuery(e.target.value));
$("#searchToggle").addEventListener("click", () => {
  const wrap = $("#searchMobileWrap");
  wrap.hidden = !wrap.hidden;
  if (wrap.hidden) setQuery("");
  else $("#searchMobile").focus();
  fit();
});

/* ── Grille des catégories (mobile) ───────────────────── */
const cats = $("#cats");
$("#catToggle").addEventListener("click", () => cats.showModal());
cats.addEventListener("click", (e) => {
  if (e.target === cats || e.target.closest(".nav-item")) cats.close();
});

/* ── Routage par ancre : #/plongee, #/jeu/nfsmw, #/console/switch… ── */
let fromCat = "";
function route(){
  const id = location.hash.replace(/^#\/?/, "");
  const m = id.match(/^(jeu|console)\/(.+)$/);
  const type = m && (m[1] === "jeu" ? "game" : "console");
  if (m && groupOf(type, m[2])) {
    // On retient la catégorie d'où l'on vient, pour le bouton retour et le menu
    state.group = { type, id: m[2] };
    state.view = fromCat && groupProjects(type, m[2]).some((p) => inCat(p, fromCat)) ? fromCat : "";
  } else {
    state.group = null;
    state.view = CATEGORIES.some((c) => c.id === id) ? id : "";
    fromCat = state.view;
  }
  if (state.query) { state.query = ""; $("#search").value = $("#searchMobile").value = ""; }
  if (sheet.open) sheet.close();
  if (cats.open) cats.close();
  render();
}
addEventListener("hashchange", route);
route();
