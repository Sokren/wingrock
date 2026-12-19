// SPDX-License-Identifier: MPL-2.0
// Boutons de minage (facultatifs) : modules 1 à 3, module permanent, fracture ⇄ extraction.
// - Liste fermée : la page envoie une clé (`m1`…`mode`), jamais un nom d'action. Pas de largage de la cargaison
//   volatile (action dangereuse : elle reste dans la vue Minage de l'appli).
// - Droit `actions.spaceship_mining` demandé seulement quand le joueur allume l'option sur la page
//   (`POST /api/v1/plugins/self/rights-request`) ; il répond dans l'appli, sur le PC (`rights.answer` sur le flux).
// - Le jeu ne dit pas le mode du laser : la bascule n'affiche aucun état.

import { MINING_RIGHT, canMine } from "./access.ts";

export const MINING_ACTIONS = {
	m1: "v_mining_use_consumable1",
	m2: "v_mining_use_consumable2",
	m3: "v_mining_use_consumable3",
	perm: "v_mining_use_permanent_modifier",
	mode: "v_toggle_mining_laser_type",
} as const;
export type MiningKey = keyof typeof MINING_ACTIONS;
export const isMiningKey = (k: unknown): k is MiningKey => typeof k === "string" && Object.hasOwn(MINING_ACTIONS, k);

/**
 * Où en est le droit :
 * - `none` : rien de demandé (ou accordé) ;
 * - `pending` : demande envoyée, le joueur doit répondre sur le PC ;
 * - `refused` : refusé, nouvelle demande possible à `retryAt` ;
 * - `blocked` : refusé jusqu'à la prochaine version (« ne plus demander ») ;
 * - `error` : la demande n'a pas pu partir.
 */
export type RequestState = "none" | "pending" | "refused" | "blocked" | "error";

export interface MiningView {
	granted: boolean;
	request: RequestState;
	/** Heure (ms) à partir de laquelle redemander, si refusé. */
	retryAt: number | null;
}

/** Résultat d'un appui : `game` jeu non joignable, `right` droit absent, `app` appli injoignable ou autre refus. */
export type PressResult = { ok: true } | { ok: false; why: "game" | "right" | "app" };

const REFUSE_WAIT_MS = 30 * 60_000;
const REASON = {
	fr: "Boutons de minage sur la page WingRock (modules, fracture ⇄ extraction). Rien ne part sans appui de ta part.",
	en: "Mining buttons on the WingRock page (modules, fracture ⇄ extraction). Nothing is sent unless you press one.",
};

export interface MiningOptions {
	/** Absents : mode démo (accord simulé, actions écrites dans la console). */
	readonly appUrl?: string | undefined;
	readonly token?: string | undefined;
	readonly lang?: string | null | undefined;
	readonly granted?: boolean;
	readonly fetch?: typeof fetch;
	/** Mode démo : le joueur refuse (`--mining=refuse`). */
	readonly demoRefuse?: boolean;
	readonly log?: (line: string) => void;
}

export class Mining {
	readonly #o: MiningOptions;
	readonly #f: typeof fetch;
	#granted: boolean;
	#request: RequestState = "none";
	#retryAt: number | null = null;

	constructor(o: MiningOptions = {}) {
		this.#o = o;
		this.#f = o.fetch ?? fetch;
		this.#granted = o.granted === true;
	}

	get #demo(): boolean {
		return !this.#o.appUrl || !this.#o.token;
	}

	view(): MiningView {
		if (this.#request === "refused" && this.#retryAt !== null && Date.now() >= this.#retryAt) {
			this.#request = "none";
			this.#retryAt = null;
		}
		return { granted: this.#granted, request: this.#granted ? "none" : this.#request, retryAt: this.#granted ? null : this.#retryAt };
	}

	#call(path: string, init: RequestInit = {}): Promise<Response | null> {
		const headers = { authorization: `Bearer ${this.#o.token}`, ...(init.body ? { "content-type": "application/json" } : {}) };
		return this.#f(new URL(path, this.#o.appUrl), { ...init, headers, signal: AbortSignal.timeout(10_000) }).catch(() => null);
	}

	/** Relit les droits (après un événement `access` du flux, ou un 403). */
	async refresh(): Promise<void> {
		if (this.#demo) return;
		const r = await this.#call("/api/v1/access/me");
		if (!r?.ok) return;
		this.#granted = canMine(await r.json().catch(() => null));
		if (this.#granted) this.#request = "none";
	}

	/** Réponse du joueur (`rights.answer` : `{ granted: […], refused: […] }`). */
	answer(data: unknown): void {
		if (typeof data !== "object" || data === null) return;
		const d = data as { granted?: unknown; refused?: unknown };
		if (Array.isArray(d.granted) && d.granted.includes(MINING_RIGHT)) {
			this.#granted = true;
			this.#request = "none";
			this.#retryAt = null;
		} else if (Array.isArray(d.refused) && d.refused.includes(MINING_RIGHT)) {
			this.#request = "refused";
			this.#retryAt = Date.now() + REFUSE_WAIT_MS;
		}
	}

	/** Demande le droit (le joueur a allumé l'option). Déjà accordé ou déjà demandé : rien. */
	async ask(): Promise<MiningView> {
		if (this.#granted || this.#request === "pending" || this.#request === "blocked") return this.view();
		if (this.#request === "refused" && this.#retryAt !== null && Date.now() < this.#retryAt) return this.view();
		if (this.#demo) {
			this.#request = "pending";
			setTimeout(() => this.answer(this.#o.demoRefuse ? { granted: [], refused: [MINING_RIGHT] } : { granted: [MINING_RIGHT], refused: [] }), 2500).unref();
			return this.view();
		}
		const reason = this.#o.lang?.slice(0, 2).toLowerCase() === "fr" ? REASON.fr : REASON.en;
		const r = await this.#call("/api/v1/plugins/self/rights-request", { method: "POST", body: JSON.stringify({ rights: [MINING_RIGHT], reason }) });
		const j = r ? ((await r.json().catch(() => ({}))) as { error?: unknown; retryAfter?: unknown }) : {};
		if (r && (r.status === 202 || r.status === 409)) this.#request = "pending";
		else if (r?.status === 429 && j.error === "refused_until_update") this.#request = "blocked";
		else if (r?.status === 429) {
			this.#request = "refused";
			const s = Number(j.retryAfter);
			this.#retryAt = Date.now() + (Number.isFinite(s) && s > 0 ? s * 1000 : REFUSE_WAIT_MS);
		} else {
			// Déjà accordé entre-temps (ou autre refus) : on relit les droits.
			await this.refresh();
			if (!this.#granted) this.#request = "error";
		}
		return this.view();
	}

	/** Envoie une action de la liste fermée au jeu. */
	async press(key: MiningKey): Promise<PressResult> {
		if (!this.#granted) return { ok: false, why: "right" };
		const action = MINING_ACTIONS[key];
		if (this.#demo) {
			(this.#o.log ?? ((l) => process.stdout.write(`${l}\n`)))(`Démo : action ${action} (pas de jeu).`);
			return { ok: true };
		}
		const r = await this.#call(`/api/v1/actions/${action}/trigger`, { method: "POST", body: "{}" });
		if (r?.ok) return { ok: true };
		if (r?.status === 403) {
			await this.refresh();
			return { ok: false, why: "right" };
		}
		return { ok: false, why: r?.status === 502 ? "game" : "app" };
	}
}
