// SPDX-License-Identifier: MPL-2.0
// Page du plugin. Chemins relatifs seulement (elle est aussi servie sous /plugin-pages/<id>/<billet>/ par l'appli).
// Règle : jamais de HTML construit à partir de texte ; tout texte (y compris venu du wiki) passe par textContent.
"use strict";

const C = window.WingRockCalc;

function el(tag, props, ...children) {
	const e = document.createElement(tag);
	for (const [k, v] of Object.entries(props || {})) {
		if (k === "class") e.className = v;
		else if (k === "text") e.textContent = v;
		else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
		else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? "" : String(v));
	}
	for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) e.append(typeof c === "string" ? document.createTextNode(c) : c);
	return e;
}

// ---------- langue et thème (message `sct.host` de l'appli) ----------
let lang = pickLang(navigator.language);
function t(key, ...args) {
	const v = I18N[lang][key] ?? I18N.en[key] ?? key;
	return typeof v === "function" ? v(...args) : v;
}
const HOST_COLORS = { bg: "--bg", panel: "--panel", card: "--card", line: "--line", text: "--text", muted: "--muted", accent: "--accent", ok: "--ok", warn: "--warn", bad: "--bad" };
const HEX = /^#[0-9a-f]{6}$/i;
const host = { lang: null, theme: null };
window.addEventListener("message", (e) => {
	if (window.parent === window || e.source !== window.parent || e.origin !== location.origin) return;
	const d = e.data;
	if (!d || typeof d !== "object" || d.type !== "sct.host") return;
	if (typeof d.lang === "string" && /^[a-z]{2}$/.test(d.lang)) host.lang = d.lang;
	const th = d.theme;
	if (th && typeof th === "object") {
		const colors = {};
		const src = th.colors && typeof th.colors === "object" ? th.colors : {};
		for (const [k, prop] of Object.entries(HOST_COLORS)) if (typeof src[k] === "string" && HEX.test(src[k])) colors[prop] = src[k];
		host.theme = { scheme: th.scheme === "light" ? "light" : "dark", colors };
	}
	applyDisplay();
	build();
});

function applyDisplay() {
	lang = st.lang !== "app" ? st.lang : pickLang(host.lang || (data && data.appLang) || navigator.language);
	const root = document.documentElement;
	root.lang = lang;
	if (host.theme && host.theme.scheme === "light") root.dataset.scheme = "light";
	else delete root.dataset.scheme;
	for (const prop of Object.values(HOST_COLORS)) root.style.removeProperty(prop);
	if (host.theme) for (const [prop, c] of Object.entries(host.theme.colors)) root.style.setProperty(prop, c);
}

// ---------- échanges avec le plugin ----------
/** Données du wiki (script `data.js`, rechargé quand `rev` change). */
let data = null;
/** Dernière vue du plugin (`view`) : vaisseau du jeu, équipement mémorisé, état du téléchargement. */
let view = null;
let renewAsked = 0;

function loadData(rev) {
	return new Promise((ok) => {
		const s = el("script", { src: `data.js?r=${encodeURIComponent(String(rev ?? Date.now()))}` });
		s.addEventListener("load", () => {
			s.remove();
			if (window.WINGROCK_DATA && typeof window.WINGROCK_DATA === "object") data = window.WINGROCK_DATA;
			ok();
		});
		s.addEventListener("error", () => {
			s.remove();
			ok();
		});
		document.head.append(s);
	});
}

async function cmd(command, args) {
	try {
		const r = await fetch("_sct/cmd", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ command, args: args || {} }) });
		const j = await r.json().catch(() => ({}));
		if (r.status === 403 && j.error === "ticket_invalid" && Date.now() - renewAsked > 10_000) {
			renewAsked = Date.now();
			window.parent.postMessage({ type: "sct.renew" }, "*");
		}
		return r.ok ? j.result : null;
	} catch {
		return null;
	}
}

// ---------- état de la page ----------
const DEFAULT_ROCK = { mass: 12000, res: 25, inst: 0 };
const st = {
	/** Équipement affiché (copie de travail du vaisseau affiché). */
	ship: null,
	head: null,
	modules: [null, null, null],
	gadget: null,
	lasers: null,
	...DEFAULT_ROCK,
	/** Langue choisie sur la page : `app` (celle de l'appli), `fr` ou `en`. Mémorisée avec l'équipement. */
	lang: "app",
	/** Vaisseau « Auto » : suit celui où l'on monte en jeu. `false` : choisi à la main. Mémorisé. */
	shipAuto: true,
	/** « Mes vaisseaux » : un équipement par vaisseau (copie de ce que garde le plugin). */
	fleet: [],
	/** Vaisseau affiché : identifiant d'une entrée de `fleet`, ou `null` (vaisseau pas encore gardé). */
	entry: null,
	/** Formulaire ouvert sous le nom du vaisseau : `rename`, `delete` ou `null` ; `adding` : choix du modèle à ajouter. */
	edit: null,
	adding: false,
	/** Message d'action à afficher une fois sous l'équipement. */
	msg: null,
	restored: false,
	about: false,
	saveOk: true,
	/** Panneau ⚙ Options ouvert. */
	opts: false,
	/** Dernier message de la barre Minage : `{ cls, text }`. */
	mineMsg: null,
};

const cat = () => (data && data.catalog) || null;
const byId = (list, id) => (id ? list.find((x) => x.id === id) || null : null);
const curShip = () => (cat() ? byId(cat().ships, st.ship) : null);
const headsFor = (ship) => (cat() ? cat().heads.filter((h) => !ship || h.size === ship.size) : []);
const curHead = () => (cat() ? byId(cat().heads, st.head) : null);
function curModules() {
	const h = curHead();
	if (!h || !cat()) return [];
	return st.modules.slice(0, h.slots).map((id) => byId(cat().modules, id)).filter(Boolean);
}
const curGadget = () => (cat() ? byId(cat().gadgets, st.gadget) : null);
const curLasers = () => {
	const s = curShip();
	return s ? Math.min(s.lasers, st.lasers || s.lasers) : 1;
};

/** Garde une sélection cohérente : tête de la bonne taille, modules dans la limite des emplacements. */
function normalize() {
	const c = cat();
	if (!c) return;
	if (st.ship && !curShip()) st.ship = null;
	const ship = curShip();
	const heads = headsFor(ship);
	if (!heads.some((h) => h.id === st.head)) st.head = (ship && heads.find((h) => h.id === ship.defaultHead)?.id) || heads[0]?.id || null;
	st.modules = st.modules.map((id) => (byId(c.modules, id) ? id : null));
	if (st.gadget && !curGadget()) st.gadget = null;
	if (ship && st.lasers && st.lasers > ship.lasers) st.lasers = ship.lasers;
}

const MAX_FLEET = 12;
/** Carte fixe « Toutes les têtes » (aucun vaisseau choisi) : toujours la première, ni renommée, ni dupliquée, ni supprimée ; hors limite. */
const ALL_ID = "all";
const userCount = () => st.fleet.filter((f) => f.id !== ALL_ID).length;
const newId = () => `s${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
const entryOf = (id) => st.fleet.find((f) => f.id === id) || null;
const sameModel = (ship) => st.fleet.filter((f) => f.ship === ship).sort((a, b) => b.used - a.used);
const modelName = (ship) => (ship && cat() ? byId(cat().ships, ship)?.name || ship : t("shipAny"));

/** Nom affiché d'un vaisseau : son nom libre, sinon le modèle (« #2 », « #3 »… s'il y en a plusieurs). */
function label(f) {
	if (f.id === ALL_ID) return t("shipAny");
	if (f.name) return f.name;
	const twins = st.fleet.filter((x) => x.ship === f.ship);
	const i = twins.indexOf(f);
	return i > 0 ? `${modelName(f.ship)} #${i + 1}` : modelName(f.ship);
}

/** Met « Toutes les têtes » en tête de liste (la crée au besoin) ; l'affiche si aucun vaisseau n'est choisi. */
function ensureAll() {
	const all = entryOf(ALL_ID) || { id: ALL_ID, ship: null, name: "", head: null, modules: [], gadget: null, lasers: null, used: 0 };
	st.fleet = [all, ...st.fleet.filter((f) => f.id !== ALL_ID)];
	if (!st.entry && !st.ship) loadEntry(all);
}

function reportSave(r) {
	const ok = !!(r && r.ok);
	if (ok === st.saveOk) return;
	st.saveOk = ok;
	const h = document.getElementById("savehint");
	if (h && !ok) {
		h.textContent = t("notSaved");
		h.classList.remove("saved");
	}
}

/** Retient l'équipement affiché : met à jour son vaisseau, ou ajoute le vaisseau pas encore gardé à « Mes vaisseaux ». */
function save() {
	let f = entryOf(st.entry);
	if (!f) {
		if (userCount() >= MAX_FLEET) {
			st.msg = t("fleetFull", MAX_FLEET);
			return;
		}
		f = { id: newId(), ship: st.ship, name: "", used: 0 };
		st.fleet.push(f);
		st.entry = f.id;
	}
	Object.assign(f, { ship: st.ship, head: st.head, modules: st.modules.filter(Boolean), gadget: st.gadget, lasers: st.lasers, used: Date.now() });
	st.msg = st.msg || t("savedShip");
	sendShip(f);
}
function sendShip(f) {
	const a = { id: f.id, name: f.name || "" };
	if (f.ship) a.model = f.ship;
	if (f.head) a.head = f.head;
	(f.modules || []).slice(0, 3).forEach((m, i) => { a[`m${i + 1}`] = m; });
	if (f.gadget) a.gadget = f.gadget;
	if (f.lasers) a.lasers = f.lasers;
	void cmd("ship", a).then(reportSave);
}
function savePrefs() {
	void cmd("prefs", { lang: st.lang, shipAuto: st.shipAuto, current: st.entry || "" }).then(reportSave);
}

function loadEntry(f) {
	st.entry = f.id;
	Object.assign(st, { ship: f.ship, head: f.head, modules: [f.modules[0] || null, f.modules[1] || null, f.modules[2] || null], gadget: f.gadget, lasers: f.lasers });
}

/** Affiche un vaisseau de « Mes vaisseaux » avec son équipement. */
function showEntry(id, msg) {
	const f = entryOf(id);
	if (!f) return;
	st.edit = null;
	st.adding = false;
	f.used = Date.now();
	loadEntry(f);
	normalize();
	st.msg = msg === undefined ? t("resumed", label(f)) : msg;
	savePrefs();
}
/** Affiche un modèle : le dernier vaisseau utilisé de ce modèle, sinon le modèle seul, tête d'origine, pas encore gardé. */
function showModel(ship) {
	const last = sameModel(ship)[0];
	if (last) return showEntry(last.id);
	Object.assign(st, { entry: null, edit: null, adding: false, ship, head: null, modules: [null, null, null], gadget: null, lasers: null });
	normalize();
	st.msg = t("newShip");
	savePrefs();
}

// ---------- formats ----------
const nf = (n, d = 0) => new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
const W = (n) => (Number.isFinite(n) ? `${nf(Math.round(n))} W` : "—");
const KG = (n) => (Number.isFinite(n) ? `${nf(Math.round(n))} kg` : "—");
const PCT = (r) => (Number.isFinite(r) ? `${nf(Math.round(r * 100))} %` : "∞");
const nf1 = (n) => new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: 1 }).format(n);
const signed = (v) => (v > 0 ? `+${nf1(v)} %` : `${nf1(v)} %`);
function ago(iso) {
	const ms = Date.now() - Date.parse(iso);
	if (!(ms >= 60_000)) return t("justNow");
	const u = t("units");
	const min = Math.round(ms / 60_000);
	if (min < 60) return t("ago", min, u.min);
	const h = Math.round(min / 60);
	if (h < 48) return t("ago", h, u.h);
	return t("ago", Math.round(h / 24), u.d);
}
const VCLS = { solo: "v-ok", gadget: "v-warn", group: "v-bad" };
const VTXT = { solo: "solo", gadget: "gadgetV", group: "group" };

// ---------- construction de la page ----------
const app = document.getElementById("app");
/** Éléments mis à jour sans reconstruire (les champs gardent le focus pendant la saisie). */
let out = {};

function chips(values, current, label, onPick) {
	const box = el("div", { class: "chips", role: "group", "aria-label": label });
	for (const [v, txt] of values) {
		box.append(el("button", { type: "button", class: String(v) === String(current) ? "on" : "", text: txt, onclick: () => onPick(v) }));
	}
	return box;
}
function setChips(box, current) {
	if (!box) return;
	[...box.children].forEach((b, i) => b.classList.toggle("on", String(box.dataset.v?.split("|")[i]) === String(current)));
}

function stateScreen(icon, title, text, button) {
	return el("div", { class: "page" }, header(),
		el("div", { class: "state" }, el("span", { class: "big", text: icon }), el("b", { text: title }), text ? el("span", { text }) : null, button));
}

/** En-tête : logo et nom du plugin, puis le nom de l'outil. */
function header() {
	const langs = [["app", t("langAuto")], ["fr", "FR"], ["en", "EN"]];
	const pick = chips(langs, st.lang, t("langLabel"), (v) => {
		st.lang = v;
		applyDisplay();
		savePrefs();
		build();
	});
	pick.classList.add("langs");
	const gear = view && view.mining ? el("button", { type: "button", class: `btn gear${st.opts ? " on" : ""}`, text: t("options"), "aria-expanded": st.opts ? "true" : "false", onclick: () => {
		st.opts = !st.opts;
		build();
	} }) : null;
	return el("header", { class: "top" },
		el("h1", { class: "brand" }, el("img", { src: "logo.svg", alt: "", width: "30", height: "30" }), el("span", { class: "name", text: "WingRock" })),
		el("span", { class: "sp" }),
		pick,
		gear,
	);
}

// ---------- options et boutons de minage ----------
/** État des boutons de minage : option allumée sur la page, droit accordé dans l'appli, demande en cours. */
const mining = () => (view && view.mining && typeof view.mining === "object" ? view.mining : null);
const miningShown = () => !!(view && view.equip && view.equip.mining === true);
const clock = (ms) => new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-US", { hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

function mineState() {
	const m = mining();
	if (!m || !miningShown()) return null;
	if (m.granted) return ["ok", t("mineGranted")];
	if (m.request === "pending") return ["warn", t("minePending")];
	if (m.request === "refused") return ["bad", t("mineRefused", m.retryAt ? clock(m.retryAt) : "—")];
	if (m.request === "blocked") return ["bad", t("mineBlocked")];
	if (m.request === "error") return ["bad", t("mineError")];
	return ["warn", t("mineNoRight")];
}

function optionsBox() {
	const box = el("input", { type: "checkbox", role: "switch", "aria-label": t("mineOpt") });
	box.checked = miningShown();
	box.addEventListener("change", async () => {
		box.disabled = true;
		st.mineMsg = null;
		await cmd("mining", { on: box.checked });
		await poll(true);
	});
	const s = mineState();
	return el("section", { class: "box opts" },
		el("h2", { text: t("optsTitle") }),
		el("div", { class: "opt" },
			el("label", { class: "tg" }, box, el("i")),
			el("div", { class: "t" }, el("b", { text: t("mineOpt") }), el("small", { text: t("mineOptText") }),
				s ? el("div", { class: `hint ${s[0]}`, text: s[1] }) : null),
		),
	);
}

const NS = "http://www.w3.org/2000/svg";
/** Icône en SVG construite élément par élément (jamais de HTML à partir de texte). */
function svg(parts) {
	const e = document.createElementNS(NS, "svg");
	for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) e.setAttribute(k, v);
	for (const [tag, attrs, text] of parts) {
		const p = document.createElementNS(NS, tag);
		for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
		if (text) p.textContent = text;
		e.append(p);
	}
	return e;
}
const HEXA = ["path", { d: "M12 2.5 20.5 7.3v9.4L12 21.5 3.5 16.7V7.3Z" }];
const ICON = {
	mod: (n) => svg([HEXA, ["text", { x: "12", y: "16", "text-anchor": "middle", "font-size": "10", "font-weight": "700", fill: "currentColor", stroke: "none" }, String(n)]]),
	perm: () => svg([HEXA, ["path", { d: "M8 12c0-1.5 1-2.3 2-2.3 2 0 2 4.6 4 4.6 1 0 2-.8 2-2.3s-1-2.3-2-2.3c-2 0-2 4.6-4 4.6-1 0-2-.8-2-2.3Z" }]]),
	mode: () => svg([["path", { d: "M4 8h14l-3-3" }], ["path", { d: "M20 16H6l3 3" }]]),
};

/** Barre Minage, sous « Mes vaisseaux » : une ligne, une icône par bouton (icônes seules sur téléphone). Affichée si l'option et le droit y sont. */
function mineBar() {
	const m = mining();
	if (!m || !m.granted || !miningShown()) return null;
	const head = curHead();
	const slots = head ? head.slots : 3;
	const note = el("div", { class: `bar-note${st.mineMsg ? ` ${st.mineMsg.cls}` : ""}`, text: st.mineMsg ? st.mineMsg.text : t("mineHint"), "aria-live": "polite" });
	const key = (action, icon, label, tip, cls, disabled) => {
		const b = el("button", { type: "button", class: `ik${cls ? ` ${cls}` : ""}`, title: tip, "aria-label": tip, disabled }, icon, el("span", { text: label }));
		b.addEventListener("click", async () => {
			b.disabled = true;
			const r = await cmd("mine", { action });
			b.disabled = false;
			const ok = !!(r && r.ok);
			if (ok) {
				b.classList.add("sent");
				setTimeout(() => b.classList.remove("sent"), 600);
			}
			const why = (r && r.why) || "app";
			st.mineMsg = ok ? { cls: "ok", text: t("mineSent", label) } : { cls: "warn", text: t("mineWhy")[why] || t("mineWhy").app };
			note.className = `bar-note ${st.mineMsg.cls}`;
			note.textContent = st.mineMsg.text;
			if (!ok && why === "right") await poll(true);
		});
		return b;
	};
	const row = el("div", { class: "bar" }, el("div", { class: "lead", text: t("mineLead") }));
	for (let i = 1; i <= 3; i++) row.append(key(`m${i}`, ICON.mod(i), t("mineMod", i), i <= slots ? t("mineMod", i) : t("mineModOff", i), "", i > slots));
	row.append(key("perm", ICON.perm(), t("minePerm"), t("minePermTip"), "", false));
	row.append(key("mode", ICON.mode(), t("mineMode"), t("mineModeTip"), "mode", false));
	return el("section", { class: "box minebar", "aria-label": t("mineLead") }, row, note);
}

function build() {
	out = {};
	app.replaceChildren();
	const c = cat();
	if (!c) {
		const loading = !view || view.loading || (data && data.source === "loading") || !data;
		if (loading && !(data && data.source === "none")) return app.append(stateScreen("⏳", t("loading"), ""));
		const btn = el("button", { type: "button", class: "btn", text: t("retry"), onclick: async () => {
			btn.textContent = t("retrying");
			btn.disabled = true;
			await cmd("retry");
			await poll(true);
		} });
		return app.append(stateScreen("🌐", t("noneTitle"), t("noneText"), btn));
	}
	ensureAll();
	normalize();
	app.append(el("div", { class: "page" },
		header(),
		st.opts && mining() ? optionsBox() : null,
		el("p", { class: "sub", text: t("sub") }),
		data.source === "cache" ? el("div", { class: "banner" }, el("b", { text: `📦 ${t("cacheTitle")} ` }), t("cacheText", ago(c.fetchedAt))) : null,
		fleetBar(c),
		mineBar(),
		el("div", { class: "grid3" }, equipBox(c), rockBox(), verdictBox()),
		footer(c),
		st.about ? aboutBox() : null,
	));
	// Téléphone : la carte affichée reste visible dans la bande qui défile (sans faire défiler la page).
	const box = out.cards;
	const curCard = box && box.querySelector(".cur");
	if (curCard && (curCard.offsetLeft + curCard.offsetWidth > box.scrollLeft + box.clientWidth || curCard.offsetLeft < box.scrollLeft)) box.scrollLeft = curCard.offsetLeft - 8;
	update();
}

/** « Mes vaisseaux » : une carte par vaisseau gardé, le mode Auto, l'ajout d'un vaisseau. */
function fleetBar(c) {
	const game = view && view.ship;
	const inGame = !!(st.shipAuto && game && game.match);
	const twins = st.entry ? sameModel(st.ship) : [];
	const showTwins = inGame && game.match === st.ship && twins.length > 1;
	const summary = (f) => {
		const h = byId(c.heads, f.head);
		const mods = h ? f.modules.slice(0, h.slots).map((m) => byId(c.modules, m)?.name).filter(Boolean) : [];
		return [h ? h.name : null, ...mods, byId(c.gadgets, f.gadget)?.name, f.lasers > 1 ? `×${f.lasers}` : null].filter(Boolean).join(" · ");
	};
	const cards = st.fleet.map((f) => {
		const cur = f.id === st.entry;
		return el("button", { type: "button", class: `card${cur ? " cur" : ""}${showTwins && f.ship === st.ship && !cur ? " twin" : ""}`, "aria-pressed": cur ? "true" : "false", onclick: () => {
			if (!(game && game.match === f.ship)) st.shipAuto = false;
			showEntry(f.id);
			build();
		} },
			el("span", { class: "n" }, label(f), cur && inGame && game.match === f.ship ? el("span", { class: "live", text: t("inGame") }) : null),
			f.name ? el("span", { class: "m", text: modelName(f.ship) }) : null,
			el("span", { class: "g", text: summary(f) || "—" }),
		);
	});
	if (!st.entry) {
		cards.push(el("div", { class: "card cur new" },
			el("span", { class: "n", text: modelName(st.ship) }),
			el("span", { class: "m", text: t("notKept") }),
			el("button", { type: "button", class: "btn acc keep", text: t("keep"), title: t("keepTitle"), onclick: () => {
				save();
				savePrefs();
				build();
			} }),
		));
	}
	cards.push(el("button", { type: "button", class: "card add", text: t("add"), title: t("addTitle"), "aria-expanded": st.adding ? "true" : "false", onclick: () => {
		st.adding = !st.adding;
		build();
	} }));
	out.cards = el("div", { class: "cards" }, cards);

	const mode = chips([["auto", t("shipAuto")], ["hand", t("shipHand")]], st.shipAuto ? "auto" : "hand", t("shipMode"), (v) => {
		st.shipAuto = v === "auto";
		if (!(st.shipAuto && followGame())) savePrefs();
		build();
	});
	let notice = null;
	if (st.shipAuto && game && game.label && !game.match) notice = el("div", { class: "notice warn", text: t("gameNotMining", game.label) });
	else if (showTwins) notice = el("div", { class: "notice", text: t("twins", modelName(st.ship), twins.length) });
	else if (st.shipAuto && !inGame) notice = el("div", { class: "notice", text: t("shipWaiting") });

	let addRow = null;
	if (st.adding) {
		const sel = el("select", { "aria-label": t("addPick"), onchange: () => {
			if (sel.value === "-") return;
			if (userCount() >= MAX_FLEET) {
				st.adding = false;
				st.msg = t("fleetFull", MAX_FLEET);
				return build();
			}
			const ship = sel.value || null;
			st.shipAuto = false;
			Object.assign(st, { entry: null, adding: false, edit: null, ship, head: null, modules: [null, null, null], gadget: null, lasers: null });
			normalize();
			st.msg = t("added", modelName(ship));
			save();
			savePrefs();
			build();
		} }, el("option", { value: "-", text: t("addPick"), selected: true }),
			c.ships.map((s) => el("option", { value: s.id, text: t("shipOpt", s.name, s.lasers, s.size) })));
		addRow = el("div", { class: "addrow" }, sel, el("button", { type: "button", class: "btn", text: t("cancel"), onclick: () => {
			st.adding = false;
			build();
		} }));
		setTimeout(() => sel.focus());
	}
	return el("section", { class: "box fleetbar", "aria-label": t("fleet") },
		el("div", { class: "fhead" },
			el("h2", { text: t("fleet") }),
			el("span", { class: "muted small", text: `${userCount()} / ${MAX_FLEET}` }),
			inGame && game.match === st.ship ? el("span", { class: "game", text: t("fromGame") }) : null,
			el("span", { class: "sp" }),
			mode,
		),
		out.cards,
		notice,
		addRow,
	);
}

/** En-tête de « Mon équipement » : nom du vaisseau affiché, son modèle et ses actions (ou le formulaire ouvert). */
function equipHead() {
	const f = entryOf(st.entry);
	const ship = curShip();
	const parts = [el("div", { class: "eqhead" },
		el("span", { class: "title", text: f ? label(f) : modelName(st.ship) }),
		f && f.name ? el("span", { class: "model", text: modelName(st.ship) }) : null,
		ship ? el("span", { class: "model", text: t("lasersOf", ship.lasers, ship.size) }) : null,
	)];
	if (!f || f.id === ALL_ID) return parts;
	if (st.edit === "rename") {
		const input = el("input", { type: "text", maxlength: "30", "aria-label": t("renameLabel"), placeholder: t("namePh", modelName(f.ship)) });
		input.value = f.name || "";
		const ok = () => {
			f.name = input.value.replace(/\s+/g, " ").trim().slice(0, 30);
			st.edit = null;
			st.msg = f.name ? t("renamed", f.name) : t("nameRemoved");
			sendShip(f);
			build();
		};
		const cancel = () => {
			st.edit = null;
			build();
		};
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") ok();
			if (e.key === "Escape") cancel();
		});
		parts.push(el("div", { class: "inline" }, input, el("button", { type: "button", class: "btn acc", text: t("ok"), onclick: ok }), el("button", { type: "button", class: "btn", text: t("cancel"), onclick: cancel })));
		setTimeout(() => {
			input.focus();
			input.select();
		});
	} else if (st.edit === "delete") {
		parts.push(el("div", { class: "confirm" }, el("span", { text: t("delAsk", label(f)) }),
			el("div", { class: "inline" },
				el("button", { type: "button", class: "btn danger", text: t("del"), onclick: () => {
					const was = label(f);
					st.fleet = st.fleet.filter((x) => x.id !== f.id);
					void cmd("unship", { id: f.id }).then(reportSave);
					// Ensuite : un autre vaisseau du même modèle ; assis dedans en Auto : le modèle seul ; sinon le dernier utilisé.
					const game = view && view.ship;
					const seated = st.shipAuto && game && game.match === f.ship;
					const next = sameModel(f.ship)[0] || (seated ? null : [...st.fleet].sort((a, b) => b.used - a.used)[0]);
					if (next) showEntry(next.id, t("deleted", was));
					else {
						showModel(f.ship);
						st.msg = t("deleted", was);
					}
					build();
				} }),
				el("button", { type: "button", class: "btn", text: t("cancel"), onclick: () => {
					st.edit = null;
					build();
				} }),
			)));
	} else {
		parts.push(el("div", { class: "eqactions" },
			el("button", { type: "button", class: "btn", text: t("rename"), onclick: () => {
				st.edit = "rename";
				build();
			} }),
			el("button", { type: "button", class: "btn", text: t("duplicate"), title: t("dupTitle"), onclick: () => {
				if (userCount() >= MAX_FLEET) {
					st.msg = t("fleetFull", MAX_FLEET);
					return build();
				}
				const copy = { ...f, id: newId(), name: "", modules: [...f.modules], used: Date.now() };
				st.fleet.push(copy);
				st.entry = copy.id;
				st.shipAuto = false;
				st.edit = "rename";
				st.msg = t("copyOf", label(f));
				sendShip(copy);
				savePrefs();
				build();
			} }),
			el("button", { type: "button", class: "btn danger", text: t("delBtn"), onclick: () => {
				st.edit = "delete";
				build();
			} }),
		));
	}
	return parts;
}

function equipBox(c) {
	const ship = curShip();
	const heads = headsFor(ship);
	const headSel = el("select", { id: "head", "aria-label": t("head"), onchange: () => {
		st.head = headSel.value;
		save();
		build();
	} }, heads.map((h) => el("option", { value: h.id, text: `${h.name} · S${h.size} · ${W(h.power)}`, selected: h.id === st.head })));
	const head = curHead();
	const slots = head ? head.slots : 0;
	// Toujours autant de champs que la tête qui a le plus d'emplacements, un par ligne (toute la largeur pour lire les
	// effets) : la carte garde la même hauteur quand on change de tête. Emplacement absent sur cette tête : champ grisé.
	const maxSlots = Math.max(0, ...c.heads.map((h) => h.slots));
	const modSels = [];
	for (let i = 0; i < maxSlots; i++) {
		const off = i >= slots;
		const s = off
			? el("select", { "aria-label": t("module", i + 1), disabled: true }, el("option", { value: "", text: t("noSlotOpt") }))
			: el("select", { "aria-label": t("module", i + 1), onchange: () => {
				st.modules[i] = s.value || null;
				save();
				build();
			} }, el("option", { value: "", text: t("none") }), c.modules.map((m) => el("option", { value: m.id, text: modLabel(m), selected: m.id === st.modules[i] })));
		modSels.push(el("div", { class: off ? "off" : "" }, el("label", { class: "f", text: t("module", i + 1) }), s));
	}
	const gadSel = el("select", { "aria-label": t("gadget"), onchange: () => {
		st.gadget = gadSel.value || null;
		save();
		build();
	} }, el("option", { value: "", text: t("none") }), c.gadgets.map((g) => el("option", { value: g.id, text: modLabel(g), selected: g.id === st.gadget })));
	let lasersBox = null;
	if (ship && ship.lasers > 1) {
		const vals = Array.from({ length: ship.lasers }, (_, i) => [i + 1, String(i + 1)]);
		lasersBox = el("div", {}, el("label", { class: "f", text: t("lasers") }), chips(vals, curLasers(), t("lasers"), (v) => {
			st.lasers = v;
			save();
			build();
		}));
	}
	const msg = !st.saveOk ? t("notSaved") : st.msg || (st.entry ? t("savedShip") : t("notInFleet"));
	const hint = el("div", { class: `hint${st.msg && st.saveOk ? " saved" : ""}`, id: "savehint", text: msg });
	st.msg = null;
	return el("section", { class: "box" },
		el("h2", { text: t("equip") }),
		equipHead(),
		el("label", { class: "f", for: "head", text: t("head") }),
		headSel,
		modSels,
		lasersBox,
		el("label", { class: "f", text: t("gadget") }),
		gadSel,
		hint,
	);
}

/** Libellé d'un module ou gadget : nom et effets principaux, depuis les données du wiki. */
function modLabel(m) {
	const bits = [];
	if (m.power) bits.push(`${lang === "fr" ? "puiss." : "power"} ${signed(Math.round(m.power * 100))}`);
	if (m.mods.resistance) bits.push(`${lang === "fr" ? "résist." : "resist."} ${signed(m.mods.resistance)}`);
	if (m.mods.laser_instability) bits.push(`${lang === "fr" ? "instab." : "instab."} ${signed(m.mods.laser_instability)}`);
	if (m.kind === "Active") bits.push(t("active"));
	return bits.length ? `${m.name} (${bits.join(", ")})` : m.name;
}

function numberField(id, label, key, step, max) {
	const input = el("input", { type: "number", id, min: 0, step, value: st[key], inputmode: "numeric" });
	if (max) input.max = max;
	input.addEventListener("input", () => {
		const v = Number(input.value);
		st[key] = Number.isFinite(v) ? Math.max(0, max ? Math.min(max, v) : v) : 0;
		update();
	});
	out[`in_${key}`] = input;
	return [el("label", { class: "f", for: id, text: label }), input];
}

function rockBox() {
	const massVals = [[5000, "5 t"], [12000, "12 t"], [25000, "25 t"], [45000, "45 t"], [70000, "70 t"], [100000, "100 t"]];
	const resVals = [[0, "0 %"], [25, "25 %"], [50, "50 %"], [75, "75 %"], [90, "90 %"]];
	const pick = (key) => (v) => {
		st[key] = v;
		out[`in_${key}`].value = String(v);
		update();
	};
	out.massChips = chips(massVals, st.mass, t("mass"), pick("mass"));
	out.massChips.dataset.v = massVals.map((x) => x[0]).join("|");
	out.resChips = chips(resVals, st.res, t("res"), pick("res"));
	out.resChips.dataset.v = resVals.map((x) => x[0]).join("|");
	return el("section", { class: "box" },
		el("h2", { text: t("rock") }),
		...numberField("mass", t("mass"), "mass", 500),
		out.massChips,
		...numberField("res", t("res"), "res", 1, 100),
		out.resChips,
		...numberField("inst", t("inst"), "inst", 1, 1000),
		el("div", { class: "hint", text: t("instHint") }),
		el("div", { class: "hint", text: t("scanHint") }),
	);
}

function verdictBox() {
	const stat = (k, label) => el("div", { class: "stat" }, el("span", { text: label }), (out[k] = el("b", { text: "—" })));
	return el("section", { class: "box" },
		el("h2", { text: t("verdict") }),
		el("div", { class: "verdict" },
			el("div", { class: "lbl", text: t("model") }),
			(out.big = el("div", { class: "big", text: "—" })),
			(out.why = el("div", { class: "why" })),
			(out.tip = el("div", { class: "why" })),
		),
		meter(),
		el("div", { class: "stats" },
			stat("sRatio", t("ratio")), stat("sPow", t("sent")),
			stat("sThres", t("threshold")), stat("sMax", t("maxMass")),
			stat("sRes", t("resEff")), stat("sInst", t("instEff")),
		),
		el("div", { class: "actions" }, el("button", { type: "button", class: "btn", text: t("reset"), onclick: () => {
			Object.assign(st, DEFAULT_ROCK);
			build();
		} })),
	);
}

/**
 * Jauge du rapport, échelle linéaire 0–200 % : trois zones teintées et nommées (pas seulement la couleur), un
 * zones toujours dans leur couleur, la partie au-delà du rapport atténuée, une bulle qui donne la valeur. Au-delà de 200 %,
 * rien n'est atténué et la bulle dit la vraie valeur.
 */
const METER_MAX = 2;
function meter() {
	const zone = (k) => el("span", { class: `m-zone z-${k}` });
	out.meter = el("div", { class: "meter", role: "meter", "aria-label": t("ratio"), "aria-valuemin": 0, "aria-valuemax": METER_MAX * 100 },
		el("div", { class: "m-head" }, (out.bubble = el("b", { class: "m-bubble", text: "—" })), (out.arrow = el("i", { class: "m-arrow" }))),
		el("div", { class: "m-track" }, zone("group"), zone("gadget"), zone("solo"), (out.rest = el("div", { class: "m-rest" }))),
		el("div", { class: "m-labels", "aria-hidden": "true" },
			(out.zlGroup = el("span", { class: "zl zl-group", text: t("short").group })),
			(out.zlGadget = el("span", { class: "zl zl-gadget", text: t("short").gadget })),
			(out.zlSolo = el("span", { class: "zl zl-solo", text: t("short").solo })),
		),
		el("div", { class: "m-scale", "aria-hidden": "true" }, el("span", { class: "s70", text: "70 %" }), el("span", { class: "s115", text: "115 %" })),
	);
	return out.meter;
}

function updateMeter(r, empty) {
	const pos = empty ? 0 : Math.max(0, Math.min(100, ((Number.isFinite(r.ratio) ? r.ratio : METER_MAX) / METER_MAX) * 100));
	const band = empty ? "" : r.band;
	out.meter.dataset.band = band;
	out.rest.style.left = `${pos}%`;
	// Bulle décalée de sa propre largeur au prorata : jamais coupée aux bords ; la flèche, elle, vise la valeur exacte.
	out.bubble.style.left = `${pos}%`;
	out.bubble.style.transform = `translateX(-${pos}%)`;
	out.arrow.style.left = `clamp(7px, ${pos}%, calc(100% - 7px))`;
	out.bubble.textContent = empty ? "—" : PCT(r.ratio);
	out.meter.setAttribute("aria-valuenow", String(empty ? 0 : Math.round(Math.min(r.ratio, METER_MAX) * 100)));
	out.meter.setAttribute("aria-valuetext", empty ? "—" : `${PCT(r.ratio)} · ${t("short")[r.band]}`);
	out.zlGroup.classList.toggle("on", band === "group");
	out.zlGadget.classList.toggle("on", band === "gadget");
	out.zlSolo.classList.toggle("on", band === "solo");
}

function footer(c) {
	const bits = [t("dataFrom")];
	if (c.gameVersion) bits.push(t("game", c.gameVersion.split("-")[0]));
	bits.push(t("updated", ago(c.fetchedAt)));
	return el("div", { class: "foot" },
		el("span", { text: bits.join(" · ") }),
		el("span", { text: t("formula") }),
		el("span", { class: "fan", text: t("fan") }),
		el("button", { type: "button", class: "linkbtn", text: t("about"), onclick: () => {
			st.about = !st.about;
			build();
		} }),
	);
}

function aboutBox() {
	return el("section", { class: "box about" },
		el("h2", { text: t("aboutTitle") }),
		el("ul", {}, t("aboutLines").map((l) => el("li", { text: l }))),
		el("button", { type: "button", class: "btn", text: t("close"), onclick: () => {
			st.about = false;
			build();
		} }),
	);
}

// ---------- mise à jour des résultats ----------
function inputs(head, modules) {
	return { head, modules, gadget: curGadget(), lasers: curLasers(), rock: { mass: st.mass, res: st.res, inst: st.inst } };
}

function update() {
	const c = cat();
	if (!c || !out.big) return;
	setChips(out.massChips, st.mass);
	setChips(out.resChips, st.res);
	const head = curHead();
	const mods = curModules();
	const r = C.evaluate(inputs(head, mods));
	const n = curLasers();
	if (!(st.mass > 0) || !head) {
		out.big.className = "big";
		out.big.textContent = "—";
		out.why.textContent = t("noRock");
		out.tip.textContent = "";
	} else {
		out.big.className = `big ${VCLS[r.band]}`;
		out.big.textContent = t(VTXT[r.band]);
		out.why.textContent = r.power >= r.threshold ? t("margin", W(r.power - r.threshold)) : t("missing", W(r.threshold - r.power));
		const tips = [];
		if (r.band !== "solo" && !curGadget()) {
			const best = C.bestGadget(inputs(head, mods), c.gadgets);
			if (best) tips.push(t("tryGadget", best.gadget.name, PCT(best.ratio)));
		}
		if (r.band !== "solo" && r.lasersNeeded && r.lasersNeeded > n) tips.push(t("needLasers", r.lasersNeeded));
		out.tip.textContent = tips.join(" ");
	}
	updateMeter(r, !(st.mass > 0) || !head);
	out.sRatio.textContent = PCT(r.ratio);
	out.sPow.textContent = W(r.power) + (n > 1 ? t("lasersN", n) : "");
	out.sThres.textContent = W(r.threshold);
	out.sMax.textContent = KG(r.maxMass);
	out.sRes.textContent = `${nf(r.resEff * 100, 1)} %`;
	out.sInst.textContent = st.inst > 0 ? `${nf(r.instEff, 1)} %` : "—";
}

/** Mode Auto : passe au vaisseau du jeu s'il est connu (le dernier utilisé de ce modèle). Vrai si l'affichage a changé. */
function followGame() {
	const m = view && view.ship && view.ship.match;
	if (!m || m === st.ship) return false;
	showModel(m);
	return true;
}

// ---------- boucle ----------
let lastRev = null;
let lastGame = null;
let lastMining = null;

async function poll(force) {
	const v = await cmd("view");
	let rebuild = !!force;
	if (v && typeof v === "object") {
		const first = view === null;
		view = v;
		if (v.rev !== lastRev) {
			lastRev = v.rev;
			await loadData(v.rev);
			applyDisplay();
			rebuild = true;
		}
		if (!st.restored && v.equip) {
			st.restored = true;
			const e = v.equip;
			st.fleet = Array.isArray(e.fleet) ? e.fleet.map((f) => ({ ...f, modules: [...f.modules] })) : [];
			if (e.lang === "fr" || e.lang === "en") st.lang = e.lang;
			st.shipAuto = e.shipAuto !== false;
			ensureAll();
			// Le vaisseau affiché la dernière fois, sinon le dernier utilisé.
			const last = entryOf(e.current) || [...st.fleet].sort((a, b) => b.used - a.used)[0];
			if (last) loadEntry(last);
			applyDisplay();
			rebuild = true;
		}
		const game = v.ship && v.ship.code ? `${v.ship.code}|${v.ship.match}` : "";
		if (game !== lastGame) {
			lastGame = game;
			// Mode Auto : on prend le vaisseau où l'on vient de monter (s'il a un laser de minage connu).
			if (st.shipAuto) followGame();
			rebuild = true;
		}
		const mk = JSON.stringify([v.mining, v.equip && v.equip.mining]);
		if (mk !== lastMining) {
			lastMining = mk;
			rebuild = true;
		}
		if (first) rebuild = true;
	} else if (!data) {
		// Plugin injoignable par commande (ex. page ouverte seule) : on lit au moins les données.
		await loadData();
		applyDisplay();
		rebuild = true;
	}
	if (rebuild) build();
}

applyDisplay();
build();
void poll(true);
setInterval(() => void poll(false), 4000);
