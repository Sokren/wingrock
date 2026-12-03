// SPDX-License-Identifier: MPL-2.0
// Vaisseau actuel, lu dans l'appli (`GET /api/v1/ship/status`, droit `read.ship`) : seul usage du jeu. Le jeu ne
// dit rien de la roche ni des lasers montés ; on ne s'en sert que pour présélectionner le vaisseau.

import type { Ship } from "./catalog.ts";

/** Ce que la page reçoit : le nom affiché et, s'il est connu, le vaisseau de minage correspondant. */
export interface GameShip {
	/** `class_name` reconstitué (ex. `ARGO_MOLE`) ; `null` hors vaisseau ou jeu fermé. */
	code: string | null;
	/** Nom lisible (ex. « Argo MOLE »). */
	label: string | null;
	/** Identifiant du vaisseau du catalogue, si c'est un vaisseau de minage connu. */
	match: string | null;
}

export const NO_SHIP: GameShip = { code: null, label: null, match: null };

/** Lit la réponse de `/api/v1/ship/status` : `model.code` (constructeur) + `model.name` → `class_name` du jeu. */
export function shipFromStatus(json: unknown): { code: string; label: string } | null {
	if (typeof json !== "object" || json === null) return null;
	const s = json as { available?: unknown; model?: unknown };
	if (s.available !== true || typeof s.model !== "object" || s.model === null) return null;
	const m = s.model as { code?: unknown; name?: unknown; manufacturerShort?: unknown };
	if (typeof m.name !== "string" || !m.name) return null;
	const code = [typeof m.code === "string" ? m.code : "", m.name.replace(/\s+/g, "_")].filter(Boolean).join("_");
	if (!/^[A-Za-z0-9_-]{1,80}$/.test(code)) return null;
	const short = typeof m.manufacturerShort === "string" ? m.manufacturerShort : "";
	return { code, label: `${short} ${m.name}`.trim().slice(0, 60) };
}

/**
 * Vaisseau du catalogue qui correspond au code du jeu : égalité (sans la casse), sinon le plus long `class_name` du
 * catalogue dont le code est une variante (ex. `ARGO_MOLE_Teach` → `ARGO_MOLE`).
 */
export function matchShip(code: string, ships: readonly Ship[]): string | null {
	const c = code.toLowerCase();
	const exact = ships.find((s) => s.id.toLowerCase() === c);
	if (exact) return exact.id;
	let best: Ship | null = null;
	for (const s of ships) if (c.startsWith(`${s.id.toLowerCase()}_`) && (!best || s.id.length > best.id.length)) best = s;
	return best?.id ?? null;
}

/** Interroge l'appli ; `NO_SHIP` si elle ne répond pas ou refuse. */
export async function readGameShip(appUrl: string, token: string, ships: readonly Ship[], f: typeof fetch = fetch): Promise<GameShip> {
	try {
		const r = await f(new URL("/api/v1/ship/status", appUrl), { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(3000) });
		if (!r.ok) return NO_SHIP;
		const s = shipFromStatus(await r.json());
		return s ? { ...s, match: matchShip(s.code, ships) } : NO_SHIP;
	} catch {
		return NO_SHIP;
	}
}
