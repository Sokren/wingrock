// SPDX-License-Identifier: MPL-2.0
// Téléchargement depuis l'API publique star-citizen.wiki (sans clé). Une requête à la fois, avec une petite pause,
// pour rester loin de la limite (60 req/min/IP pour la recherche). Données : api.star-citizen.wiki, usage non
// commercial ; elles ne sont jamais livrées avec le plugin, seulement gardées dans le dossier de données du joueur.

import { type Catalog, buildCatalog, shipIdsFromHeads } from "./catalog.ts";

export const WIKI_API = "https://api.star-citizen.wiki/api";
const PAGE_SIZE = 200;
const MAX_PAGES = 10;
const MAX_SHIPS = 30;

export interface WikiOptions {
	readonly base?: string;
	readonly fetch?: typeof fetch;
	readonly timeoutMs?: number;
	/** Pause entre deux requêtes (ms). */
	readonly pauseMs?: number;
	readonly now?: () => Date;
}

async function getJson(url: string, o: WikiOptions): Promise<unknown> {
	const f = o.fetch ?? fetch;
	const r = await f(url, {
		headers: { accept: "application/json", "user-agent": "WingRock (SC Telemetry Deck plugin)" },
		signal: AbortSignal.timeout(o.timeoutMs ?? 20_000),
	});
	if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
	return r.json();
}

const pause = (ms: number) => (ms > 0 ? new Promise((ok) => setTimeout(ok, ms)) : Promise.resolve());

/** Toutes les pages d'une liste `/items` (`data`, `meta.last_page`). */
async function listAll(query: string, o: WikiOptions): Promise<unknown[]> {
	const base = o.base ?? WIKI_API;
	const out: unknown[] = [];
	for (let page = 1; page <= MAX_PAGES; page++) {
		const j = (await getJson(`${base}/items?${query}&page%5Bsize%5D=${PAGE_SIZE}&page%5Bnumber%5D=${page}`, o)) as { data?: unknown; meta?: { last_page?: unknown } };
		if (!Array.isArray(j?.data)) throw new Error("réponse sans « data »");
		out.push(...j.data);
		const last = Number(j.meta?.last_page ?? 1);
		if (!(page < last)) break;
		await pause(o.pauseMs ?? 300);
	}
	return out;
}

/** Télécharge têtes, modules, gadgets et vaisseaux de minage, puis assemble le catalogue. Lève une erreur si rien d'utile. */
export async function downloadCatalog(o: WikiOptions = {}): Promise<Catalog> {
	const heads = await listAll("filter%5Btype%5D=WeaponMining&include=vehicles", o);
	await pause(o.pauseMs ?? 300);
	const modifiers = await listAll("filter%5Bcategory%5D=mining-modifiers", o);
	const ships: unknown[] = [];
	for (const id of shipIdsFromHeads(heads).slice(0, MAX_SHIPS)) {
		await pause(o.pauseMs ?? 300);
		// Un vaisseau illisible ne bloque pas le reste : il manquera seulement dans la liste.
		ships.push(await getJson(`${o.base ?? WIKI_API}/vehicles/${encodeURIComponent(id)}`, o).catch(() => null));
	}
	const cat = buildCatalog({ heads, modifiers, ships, fetchedAt: (o.now ?? (() => new Date()))() });
	if (!cat) throw new Error("aucune tête laser utilisable dans la réponse");
	return cat;
}
