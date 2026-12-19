// SPDX-License-Identifier: MPL-2.0
// Ce que le plugin garde dans son dossier de données (`SC_TELEMETRY_DATA_DIR`, seul dossier où il peut écrire) :
// - `catalog.json` : dernière copie des données du wiki, servie hors ligne ;
// - `equip.json` : « Mes vaisseaux » (un équipement par vaisseau), le vaisseau affiché, la langue, le mode Auto,
//   l'option « Boutons de minage ».
// Écriture d'un coup (fichier temporaire puis renommage). Fichier absent ou illisible : on fait sans.

import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Catalog, ID_RE, reviveCatalog } from "./catalog.ts";

const MAX_CATALOG = 2_000_000;

function writeAtomic(dir: string, name: string, text: string): boolean {
	try {
		const tmp = join(dir, `${name}.tmp`);
		writeFileSync(tmp, text, "utf8");
		renameSync(tmp, join(dir, name));
		return true;
	} catch {
		return false;
	}
}

export function readCachedCatalog(dir: string | undefined): Catalog | null {
	if (!dir) return null;
	try {
		const raw = readFileSync(join(dir, "catalog.json"), "utf8");
		return raw.length > MAX_CATALOG ? null : reviveCatalog(JSON.parse(raw));
	} catch {
		return null;
	}
}

export function writeCachedCatalog(dir: string | undefined, cat: Catalog): boolean {
	return dir ? writeAtomic(dir, "catalog.json", JSON.stringify(cat)) : false;
}

/** État des données servi à la page. */
export interface DataState {
	catalog: Catalog | null;
	/** `live` : téléchargé à ce lancement ; `cache` : copie locale (pas d'internet) ; `none` : rien du tout. */
	source: "live" | "cache" | "none" | "loading";
	/** Raison courte du dernier échec de téléchargement. */
	error: string | null;
}

/** Télécharge ; en cas d'échec, reprend la copie locale. Ne lève jamais d'erreur. */
export async function loadData(dir: string | undefined, download: () => Promise<Catalog>): Promise<DataState> {
	try {
		const cat = await download();
		writeCachedCatalog(dir, cat);
		return { catalog: cat, source: "live", error: null };
	} catch (e) {
		const error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
		const cached = readCachedCatalog(dir);
		return cached ? { catalog: cached, source: "cache", error } : { catalog: null, source: "none", error };
	}
}

/** Un vaisseau de « Mes vaisseaux » et son équipement. Identifiants du jeu, nombres bornés, nom libre court. */
export interface Loadout {
	/** Identifiant choisi par la page (`ID_RE`). */
	id: string;
	/** Modèle du catalogue (`ARGO_MOLE`…) ; `null` : « Autre (toutes les têtes) ». */
	ship: string | null;
	/** Nom libre (texte seulement, 30 caractères au plus) ; vide : la page affiche le modèle. */
	name: string;
	head: string | null;
	modules: string[];
	gadget: string | null;
	lasers: number | null;
	/** Dernière utilisation (ms) : le mode Auto prend le plus récent d'un même modèle. */
	used: number;
}

/** Ce que la page retrouve au lancement suivant. */
export interface Equip {
	fleet: Loadout[];
	/** Vaisseau affiché (identifiant d'une entrée de `fleet`). */
	current: string | null;
	/** Langue choisie sur la page ; `null` : celle de l'appli. */
	lang: "fr" | "en" | null;
	/** Vaisseau suivi automatiquement (celui où l'on monte en jeu) ; `false` : choisi à la main. */
	shipAuto: boolean;
	/** Option « Boutons de minage » allumée sur la page (le droit, lui, est accordé dans l'appli). */
	mining: boolean;
}

export const MAX_FLEET = 12;
/** Carte fixe « Toutes les têtes » (vaisseau non choisi) : toujours là, ne compte pas dans `MAX_FLEET`, jamais retirée. */
export const ALL_ID = "all";
/** Vaisseaux comptés dans la limite (tous sauf « Toutes les têtes »). */
export const counted = (fleet: readonly Loadout[]): number => fleet.filter((f) => f.id !== ALL_ID).length;
export const MAX_NAME = 30;
const MAX_EQUIP_FILE = 32_768;

export const emptyEquip = (): Equip => ({ fleet: [], current: null, lang: null, shipAuto: true, mining: false });

const id = (x: unknown): string | null => (typeof x === "string" && ID_RE.test(x) ? x : null);
const lasersOf = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 8 ? x : null);
const modulesOf = (x: unknown): string[] => (Array.isArray(x) ? x.map(id).filter((m): m is string => m !== null).slice(0, 4) : []);

/** Nom libre : texte seul, sans caractères de contrôle, espaces resserrés, 30 caractères au plus. */
export function cleanName(x: unknown): string {
	if (typeof x !== "string") return "";
	return [...x.replace(/\p{Cc}|\p{Cf}/gu, " ").replace(/\s+/g, " ").trim()].slice(0, MAX_NAME).join("").trim();
}

export function cleanLoadout(x: unknown): Loadout | null {
	if (typeof x !== "object" || x === null) return null;
	const o = x as Record<string, unknown>;
	const lid = id(o.id);
	if (!lid) return null;
	return {
		id: lid,
		ship: id(o.ship),
		name: cleanName(o.name),
		head: id(o.head),
		modules: modulesOf(o.modules),
		gadget: id(o.gadget),
		lasers: lasersOf(o.lasers),
		used: typeof o.used === "number" && Number.isFinite(o.used) && o.used >= 0 ? Math.floor(o.used) : 0,
	};
}

/**
 * Relit l'équipement. Ancien format (un seul équipement : `ship`, `head`…) : devient le premier vaisseau de la liste,
 * pour que personne ne perde sa configuration en passant à cette version.
 */
export function cleanEquip(x: unknown): Equip {
	if (typeof x !== "object" || x === null) return emptyEquip();
	const o = x as Record<string, unknown>;
	const base = { lang: o.lang === "fr" || o.lang === "en" ? o.lang : null, shipAuto: o.shipAuto !== false, mining: o.mining === true } as const;
	if (!Array.isArray(o.fleet)) {
		const old = cleanLoadout({ ...o, id: "s1", name: "", used: 1 });
		// Sans vaisseau : c'était « toutes les têtes », repris comme carte fixe.
		const kept = old && (old.ship || old.head) ? [old.ship ? old : { ...old, id: ALL_ID }] : [];
		return { fleet: kept, current: kept[0]?.id ?? null, ...base };
	}
	const fleet: Loadout[] = [];
	for (const item of o.fleet) {
		const l0 = cleanLoadout(item);
		const l = l0 && l0.id === ALL_ID ? { ...l0, ship: null, name: "" } : l0;
		if (l && !fleet.some((f) => f.id === l.id) && (l.id === ALL_ID || counted(fleet) < MAX_FLEET)) fleet.push(l);
	}
	let current = id(o.current);
	// Avant la carte fixe, « Autre (toutes les têtes) » s'ajoutait comme un vaisseau : le premier sans nom devient
	// la carte fixe (un vaisseau nommé reste un vaisseau, affiché sous son nom).
	const old = fleet.some((f) => f.id === ALL_ID) ? -1 : fleet.findIndex((f) => f.ship === null && !f.name);
	if (old >= 0) {
		if (current === fleet[old]!.id) current = ALL_ID;
		fleet[old] = { ...fleet[old]!, id: ALL_ID, name: "" };
	}
	return { fleet, current: current && fleet.some((f) => f.id === current) ? current : null, ...base };
}

export function readEquip(dir: string | undefined): Equip {
	if (!dir) return emptyEquip();
	try {
		const raw = readFileSync(join(dir, "equip.json"), "utf8");
		return raw.length > MAX_EQUIP_FILE ? emptyEquip() : cleanEquip(JSON.parse(raw));
	} catch {
		return emptyEquip();
	}
}

export function writeEquip(dir: string | undefined, e: Equip): boolean {
	return dir ? writeAtomic(dir, "equip.json", JSON.stringify(cleanEquip(e))) : false;
}
