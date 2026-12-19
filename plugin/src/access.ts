// SPDX-License-Identifier: MPL-2.0
// Le plugin vérifie lui-même qu'il n'a pas plus de droits que demandé (`GET /api/v1/access/me`, clé `can`).
// Clés inconnues ignorées, sauf un droit en trop accordé (`true`), refusé par prudence.

/**
 * Droits obligatoires (plugin.json) :
 * - `read.ship` : présélectionner le vaisseau ;
 * - `read.events` : recevoir les commandes de la page (`page.command` sur `/api/v1/events`, seul chemin par lequel
 *   l'appli remet au plugin ce que la page demande), et la réponse du joueur à une demande de droit.
 */
export const REQUIRED_RIGHTS = ["read.ship", "read.events"] as const;

/** Droit facultatif : les boutons de minage (modules, fracture ⇄ extraction). Sans lui, WingRock ne fait que lire. */
export const MINING_RIGHT = "actions.spaceship_mining";

export const ALLOWED_RIGHTS = new Set<string>([...REQUIRED_RIGHTS, MINING_RIGHT]);

/** Niveaux acceptés : Lecture, ou Pilotage (plafond du droit facultatif). Jamais Pilotage complet. */
const LEVELS = new Set(["read", "pilot"]);

/** `null` si les droits sont acceptables, sinon la raison du refus. */
export function checkAccess(me: unknown): string | null {
	if (typeof me !== "object" || me === null) return "réponse de l'appli illisible";
	const m = me as { kind?: unknown; level?: unknown; can?: unknown };
	if (m.kind !== "plugin") return "ce programme doit être lancé par l'appli, comme plugin";
	if (typeof m.level !== "string" || !LEVELS.has(m.level)) return `niveau d'accès « ${String(m.level)} » : seuls « read » et « pilot » sont acceptés`;
	if (typeof m.can !== "object" || m.can === null) return "droits illisibles";
	const can = m.can as Record<string, unknown>;
	for (const r of REQUIRED_RIGHTS) if (can[r] !== true) return `droit manquant : ${r}`;
	const extra = Object.entries(can).filter(([k, v]) => v === true && !ALLOWED_RIGHTS.has(k)).map(([k]) => k);
	if (extra.length) return `droits en trop, refusés par prudence : ${extra.join(", ")}`;
	return null;
}

/** Le joueur a-t-il accordé les boutons de minage ? */
export function canMine(me: unknown): boolean {
	if (typeof me !== "object" || me === null) return false;
	const can = (me as { can?: unknown }).can;
	return typeof can === "object" && can !== null && (can as Record<string, unknown>)[MINING_RIGHT] === true;
}
