// SPDX-License-Identifier: MPL-2.0
// État du plugin : données du wiki, équipement mémorisé, vaisseau lu dans le jeu. Le calcul lui-même se fait dans la
// page (ui/calc.js) : le plugin ne fait que fournir les données.

import type { Catalog } from "./catalog.ts";
import { type DataState, type Equip, type Loadout, ALL_ID, MAX_FLEET, counted, loadData, readEquip, writeEquip } from "./store.ts";
import type { Mining, MiningView } from "./mining.ts";
import { type GameShip, NO_SHIP } from "./ship.ts";

export interface EngineOptions {
	readonly dataDir: string | undefined;
	readonly download: () => Promise<Catalog>;
	/** Lecture du vaisseau (absent : pas d'appli, mode démo). */
	readonly readShip?: (ships: Catalog["ships"]) => Promise<GameShip>;
	readonly appLang?: string | undefined;
	/** Durée pendant laquelle le vaisseau lu reste valable (ms). */
	readonly shipTtlMs?: number;
	/** Boutons de minage (facultatifs). */
	readonly mining?: Mining;
}

export class Engine {
	readonly #o: EngineOptions;
	#data: DataState = { catalog: null, source: "loading", error: null };
	#equip: Equip;
	#ship: GameShip = NO_SHIP;
	#shipAt = 0;
	#loading: Promise<void> | null = null;
	/** Numéro des données : change à chaque chargement, la page recharge alors `data.js`. */
	#rev = 0;

	constructor(o: EngineOptions) {
		this.#o = o;
		this.#equip = readEquip(o.dataDir);
	}

	get data(): DataState {
		return this.#data;
	}
	get rev(): number {
		return this.#rev;
	}
	get appLang(): string | null {
		const l = this.#o.appLang;
		return l && /^[a-z]{2}$/.test(l) ? l : null;
	}

	/** Télécharge (ou reprend la copie locale). Deux appels en même temps n'en font qu'un. */
	load(): Promise<void> {
		this.#loading ??= loadData(this.#o.dataDir, this.#o.download)
			.then((d) => {
				// Un nouvel échec ne fait pas oublier des données déjà chargées.
				if (d.catalog || !this.#data.catalog) this.#data = d;
				else this.#data = { ...this.#data, error: d.error };
				this.#rev++;
			})
			.finally(() => {
				this.#loading = null;
			});
		return this.#loading;
	}

	get loading(): boolean {
		return this.#loading !== null;
	}

	async ship(): Promise<GameShip> {
		const read = this.#o.readShip;
		if (!read || !this.#data.catalog) return NO_SHIP;
		if (Date.now() - this.#shipAt > (this.#o.shipTtlMs ?? 2000)) {
			this.#shipAt = Date.now();
			this.#ship = await read(this.#data.catalog.ships);
		}
		return this.#ship;
	}

	/** Ce que la page lit toutes les quelques secondes (petit : la réponse d'une commande est limitée à 16 Ko). */
	async view(): Promise<{ rev: number; source: DataState["source"]; loading: boolean; error: string | null; game: boolean; ship: GameShip; equip: Equip; mining: MiningView | null }> {
		return {
			rev: this.#rev,
			source: this.#data.source,
			loading: this.loading,
			error: this.#data.error,
			game: this.#o.readShip !== undefined,
			ship: await this.ship(),
			equip: this.#equip,
			mining: this.#o.mining?.view() ?? null,
		};
	}

	#write(): { ok: boolean } {
		return { ok: writeEquip(this.#o.dataDir, this.#equip) };
	}

	/** Ajoute ou met à jour un vaisseau de « Mes vaisseaux » ; il devient le vaisseau affiché. */
	saveShip(l: Omit<Loadout, "used">): { ok: boolean } {
		const fleet = this.#equip.fleet;
		const i = fleet.findIndex((f) => f.id === l.id);
		if (i < 0 && l.id !== ALL_ID && counted(fleet) >= MAX_FLEET) throw new Error(`${MAX_FLEET} vaisseaux au plus`);
		// « Toutes les têtes » : jamais de modèle ni de nom (la page lui donne son libellé).
		const entry: Loadout = { ...l, ...(l.id === ALL_ID ? { ship: null, name: "" } : {}), used: Date.now() };
		this.#equip = { ...this.#equip, fleet: i < 0 ? [...fleet, entry] : fleet.map((f, j) => (j === i ? entry : f)), current: l.id };
		return this.#write();
	}

	/** Retire un vaisseau (son équipement est oublié). Inconnu, ou « Toutes les têtes » (fixe) : rien à faire. */
	removeShip(id: string): { ok: boolean } {
		if (id === ALL_ID) return { ok: true };
		const fleet = this.#equip.fleet.filter((f) => f.id !== id);
		this.#equip = { ...this.#equip, fleet, current: this.#equip.current === id ? null : this.#equip.current };
		return this.#write();
	}

	/** Réglages de la page ; un champ absent (`undefined`) ne change pas. */
	setPrefs(p: { lang?: Equip["lang"] | undefined; shipAuto?: boolean | undefined; current?: string | null | undefined }): { ok: boolean } {
		const e = { ...this.#equip };
		if (p.lang !== undefined) e.lang = p.lang;
		if (p.shipAuto !== undefined) e.shipAuto = p.shipAuto;
		if (p.current !== undefined) {
			e.current = p.current && e.fleet.some((f) => f.id === p.current) ? p.current : null;
			if (e.current) e.fleet = e.fleet.map((f) => (f.id === e.current ? { ...f, used: Date.now() } : f));
		}
		this.#equip = e;
		return this.#write();
	}

	/** Option « Boutons de minage » : mémorisée ; allumée sans le droit, la demande part vers l'appli. */
	async setMining(on: boolean): Promise<{ ok: boolean; mining: MiningView | null }> {
		this.#equip = { ...this.#equip, mining: on };
		const saved = this.#write();
		const m = this.#o.mining;
		return { ...saved, mining: m ? (on ? await m.ask() : m.view()) : null };
	}

	press(key: Parameters<Mining["press"]>[0]): ReturnType<Mining["press"]> {
		return this.#o.mining ? this.#o.mining.press(key) : Promise.resolve({ ok: false, why: "right" });
	}

	async retry(): Promise<{ source: DataState["source"] }> {
		await this.load();
		return { source: this.#data.source };
	}
}
