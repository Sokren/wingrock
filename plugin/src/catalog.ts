// SPDX-License-Identifier: MPL-2.0
// Lecture des réponses de l'API star-citizen.wiki (voir docs/api-star-citizen-wiki.md) : on ne garde que ce qui
// sert au calcul, sous une forme courte et validée. Toute valeur absente ou bizarre est écartée, jamais devinée.

/** Tête laser de vaisseau (taille 1 ou 2). */
export interface Head {
	/** `class_name` du jeu : identifiant stable (ex. `Mining_Laser_GRIN_Arbor_S1`). */
	id: string;
	name: string;
	size: number;
	/** Puissance maximale du laser de minage (`mining_laser.laser_power.max`). */
	power: number;
	/** Emplacements de module (`mining_laser.module_slots`, 0 si absent). */
	slots: number;
	/** Modificateurs en % (`mining_laser.modifier_map`) : `resistance`, `laser_instability`… */
	mods: Record<string, number>;
}

/** Module de tête laser (passif ou actif) ou gadget posé sur la roche. */
export interface Modifier {
	id: string;
	name: string;
	/** `Passive` ou `Active` (un module actif ne joue que pendant `duration` secondes, `charges` fois). */
	kind: "Passive" | "Active";
	/** Facteur de puissance : `mining_modifier.power_modifier` (0,15 = +15 %), 0 si absent. */
	power: number;
	mods: Record<string, number>;
	charges: number | null;
	duration: number | null;
}

/** Vaisseau ou véhicule qui porte des têtes laser de taille 1 ou 2, d'après son équipement d'origine. */
export interface Ship {
	id: string;
	name: string;
	/** Taille des emplacements de laser (tous identiques sur les vaisseaux connus). */
	size: number;
	lasers: number;
	/** Tête montée d'origine (`class_name`). */
	defaultHead: string | null;
}

export interface Catalog {
	/** Version du jeu des données (`version` des objets, ex. `4.10.3-LIVE.13165946`). */
	gameVersion: string | null;
	/** Date du téléchargement (ISO). */
	fetchedAt: string;
	heads: Head[];
	modules: Modifier[];
	gadgets: Modifier[];
	ships: Ship[];
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const num = (x: unknown): number | null => {
	const n = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
	return typeof n === "number" && Number.isFinite(n) ? n : null;
};
/** Identifiant du jeu : lettres, chiffres, `_` et `-` seulement (sert aussi de clé côté page). */
export const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const TEST_RE = /test/i;

function cleanName(x: unknown, suffix?: RegExp): string | null {
	// Un nom avec des chevrons n'est pas un nom d'objet du jeu : écarté plutôt que « nettoyé ».
	if (typeof x !== "string" || /[<>]/.test(x)) return null;
	let s = x.replace(/[\u0000-\u001f\u007f<>]/g, "").trim();
	if (suffix) s = s.replace(suffix, "").trim();
	// Nom non traduit dans le jeu (ex. `mining_laser_gama_hyun_s1`) : objet pas encore sorti, écarté.
	if (!s || s.length > 60 || s.includes("_")) return null;
	return s;
}

function modMap(x: unknown): Record<string, number> {
	const out: Record<string, number> = {};
	if (!isObj(x)) return out; // l'API renvoie `[]` quand il n'y en a aucun
	for (const [k, v] of Object.entries(x)) {
		const n = num(v);
		if (/^[a-z_]{1,40}$/.test(k) && n !== null && Math.abs(n) <= 1000) out[k] = n;
	}
	return out;
}

/** Version du jeu la plus fréquente parmi les objets lus. */
function versionOf(items: readonly unknown[]): string | null {
	const count = new Map<string, number>();
	for (const it of items) {
		const v = isObj(it) ? it.version : null;
		if (typeof v === "string" && /^[A-Za-z0-9.\-]{1,40}$/.test(v)) count.set(v, (count.get(v) ?? 0) + 1);
	}
	let best: string | null = null;
	for (const [v, n] of count) if (best === null || n > (count.get(best) ?? 0)) best = v;
	return best;
}

/**
 * Têtes laser (`/api/items?filter[type]=WeaponMining`). Règles de choix des variantes :
 * - taille 1 ou 2 seulement (taille 0 : ROC et ATLS GEO, autre échelle de puissance) ;
 * - pas d'objet de test (`class_name` contenant « test ») ni de nom non traduit ;
 * - plusieurs objets du même nom (ex. l'Arbor MH1 du bras du MPUV) : on garde celui qui a des modificateurs,
 *   puis le plus d'emplacements de module.
 */
export function parseHeads(items: readonly unknown[]): Head[] {
	const byName = new Map<string, Head>();
	for (const it of items) {
		if (!isObj(it) || it.type !== "WeaponMining") continue;
		const id = it.class_name;
		if (typeof id !== "string" || !ID_RE.test(id) || TEST_RE.test(id)) continue;
		const name = cleanName(it.name, /\s+Mining Laser$/i);
		const size = num(it.size);
		const ml = isObj(it.mining_laser) ? it.mining_laser : null;
		const lp = ml && isObj(ml.laser_power) ? ml.laser_power : null;
		const power = lp ? num(lp.max ?? lp.maximum) : null;
		if (!name || (size !== 1 && size !== 2) || power === null || power <= 0 || power > 1e6) continue;
		const slots = Math.max(0, Math.min(4, num(ml?.module_slots) ?? 0));
		const head: Head = { id, name, size, power, slots, mods: modMap(ml?.modifier_map) };
		const prev = byName.get(name);
		const score = (h: Head) => (Object.keys(h.mods).length ? 10 : 0) + h.slots;
		if (!prev || score(head) > score(prev)) byName.set(name, head);
	}
	return [...byName.values()].sort((a, b) => a.size - b.size || a.name.localeCompare(b.name));
}

function parseModifier(it: Obj, kind: "Module" | "Gadget"): Modifier | null {
	const id = it.class_name;
	if (typeof id !== "string" || !ID_RE.test(id) || TEST_RE.test(id) || /VehicleMod/i.test(id)) return null;
	const mm = isObj(it.mining_modifier) ? it.mining_modifier : null;
	if (!mm || mm.item_type !== kind) return null;
	const name = cleanName(it.name, kind === "Module" ? /\s+Module$/i : undefined);
	if (!name) return null;
	const power = num(mm.power_modifier) ?? 0;
	const mods = modMap(mm.modifier_map);
	// Objet générique sans aucun effet (ex. `Mining_Modules`) : inutile au calcul.
	if (power === 0 && Object.keys(mods).length === 0) return null;
	if (power <= -1 || power > 10) return null;
	return {
		id,
		name,
		kind: mm.type === "Active" ? "Active" : "Passive",
		power,
		mods,
		charges: num(mm.charges),
		duration: num(mm.duration),
	};
}

/** Modules et gadgets (`/api/items?filter[category]=mining-modifiers`). */
export function parseModifiers(items: readonly unknown[]): { modules: Modifier[]; gadgets: Modifier[] } {
	const modules: Modifier[] = [];
	const gadgets: Modifier[] = [];
	for (const it of items) {
		if (!isObj(it)) continue;
		if (it.type === "MiningModifier") {
			const m = parseModifier(it, "Module");
			if (m) modules.push(m);
		} else if (it.type === "Gadget") {
			const g = parseModifier(it, "Gadget");
			if (g) gadgets.push(g);
		}
	}
	const byName = (a: Modifier, b: Modifier) => a.name.localeCompare(b.name);
	return { modules: modules.sort(byName), gadgets: gadgets.sort(byName) };
}

/**
 * Vaisseaux qui portent par défaut une tête laser (relation `vehicles` des têtes). Rend les `class_name` à lire en
 * détail ensuite (`/api/vehicles/{class_name}`).
 */
export function shipIdsFromHeads(items: readonly unknown[]): string[] {
	const out = new Set<string>();
	for (const it of items) {
		if (!isObj(it) || !Array.isArray(it.vehicles)) continue;
		for (const v of it.vehicles) {
			const id = isObj(v) ? v.class_name : null;
			if (typeof id === "string" && ID_RE.test(id)) out.add(id);
		}
	}
	return [...out].sort();
}

/** Lasers de minage d'un vaisseau (`/api/vehicles/{class_name}`) : ports `WeaponMining`, à toute profondeur. */
export function parseShip(raw: unknown): Ship | null {
	const d = isObj(raw) && isObj(raw.data) ? raw.data : raw;
	if (!isObj(d)) return null;
	const id = d.class_name;
	const name = cleanName(d.name);
	if (typeof id !== "string" || !ID_RE.test(id) || !name) return null;
	const lasers: { size: number; head: string | null }[] = [];
	const walk = (ports: unknown, depth: number) => {
		if (!Array.isArray(ports) || depth > 8) return;
		for (const p of ports) {
			if (!isObj(p)) continue;
			if (p.type === "WeaponMining") {
				const size = num(p.installed_size) ?? (isObj(p.sizes) ? num(p.sizes.max) : null);
				if (size !== null) lasers.push({ size, head: typeof p.class_name === "string" && ID_RE.test(p.class_name) ? p.class_name : null });
				continue;
			}
			walk(p.ports, depth + 1);
			if (isObj(p.equipped_item)) walk(p.equipped_item.ports, depth + 1);
		}
	};
	walk(d.ports, 0);
	const usable = lasers.filter((l) => l.size === 1 || l.size === 2);
	const first = usable[0];
	if (!first) return null;
	return { id, name, size: first.size, lasers: usable.filter((l) => l.size === first.size).length, defaultHead: first.head };
}

/** Assemble et vérifie un catalogue ; `null` s'il manque l'essentiel (aucune tête). */
export function buildCatalog(o: { heads: readonly unknown[]; modifiers: readonly unknown[]; ships: readonly unknown[]; fetchedAt: Date }): Catalog | null {
	const heads = parseHeads(o.heads);
	if (heads.length === 0) return null;
	const { modules, gadgets } = parseModifiers(o.modifiers);
	const seen = new Set<string>();
	const ships: Ship[] = [];
	for (const raw of o.ships) {
		const s = parseShip(raw);
		// Variantes d'un même vaisseau (ex. éditions spéciales) : une seule ligne par nom.
		if (!s || seen.has(s.name)) continue;
		seen.add(s.name);
		ships.push(s);
	}
	// Éditions d'un vaisseau (`MISC_Prospector_BTALA`, `ARGO_MOLE_Teach`…) : mêmes lasers que le modèle de base, qui
	// suffit (le vaisseau lu dans le jeu est rattaché à sa base, voir `matchShip`).
	const base = ships.filter((s) => !ships.some((b) => b !== s && s.id.startsWith(`${b.id}_`) && b.size === s.size && b.lasers === s.lasers));
	base.sort((a, b) => a.size - b.size || a.name.localeCompare(b.name));
	return { gameVersion: versionOf(o.heads), fetchedAt: o.fetchedAt.toISOString(), heads, modules, gadgets, ships: base };
}

/** Relit un catalogue enregistré (copie locale) ; `null` s'il est illisible. Revalide tout, comme au téléchargement. */
export function reviveCatalog(x: unknown): Catalog | null {
	if (!isObj(x) || typeof x.fetchedAt !== "string" || Number.isNaN(Date.parse(x.fetchedAt))) return null;
	const arr = (k: string) => (Array.isArray(x[k]) ? (x[k] as unknown[]) : []);
	const heads = arr("heads").filter(okHead);
	if (heads.length === 0) return null;
	return {
		gameVersion: typeof x.gameVersion === "string" && /^[A-Za-z0-9.\-]{1,40}$/.test(x.gameVersion) ? x.gameVersion : null,
		fetchedAt: new Date(x.fetchedAt).toISOString(),
		heads,
		modules: arr("modules").filter(okModifier),
		gadgets: arr("gadgets").filter(okModifier),
		ships: arr("ships").filter(okShip),
	};
}

const okText = (s: unknown) => typeof s === "string" && s.length > 0 && s.length <= 60 && !/[<>\u0000-\u001f]/.test(s);
const okMods = (m: unknown) => isObj(m) && Object.entries(m).every(([k, v]) => /^[a-z_]{1,40}$/.test(k) && typeof v === "number" && Number.isFinite(v));
function okHead(h: unknown): h is Head {
	return isObj(h) && typeof h.id === "string" && ID_RE.test(h.id) && okText(h.name) && (h.size === 1 || h.size === 2) && typeof h.power === "number" && h.power > 0 && typeof h.slots === "number" && okMods(h.mods);
}
function okModifier(m: unknown): m is Modifier {
	return isObj(m) && typeof m.id === "string" && ID_RE.test(m.id) && okText(m.name) && (m.kind === "Passive" || m.kind === "Active") && typeof m.power === "number" && m.power > -1 && okMods(m.mods);
}
function okShip(s: unknown): s is Ship {
	return isObj(s) && typeof s.id === "string" && ID_RE.test(s.id) && okText(s.name) && (s.size === 1 || s.size === 2) && typeof s.lasers === "number" && s.lasers >= 1 && s.lasers <= 8 && (s.defaultHead === null || (typeof s.defaultHead === "string" && ID_RE.test(s.defaultHead)));
}
