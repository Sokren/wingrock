// SPDX-License-Identifier: MPL-2.0
// Le plugin vérifie lui-même qu'il n'a pas plus de droits que demandé (`GET /api/v1/access/me`, clé `can`).
// Clés inconnues ignorées, sauf un droit en trop accordé (`true`), refusé par prudence.

/**
 * Droits demandés dans plugin.json :
 * - `read.ship` : présélectionner le vaisseau ;
 * - `read.events` : recevoir les commandes de la page (`page.command` sur `/api/v1/events`, seul chemin par lequel
 *   l'appli remet au plugin ce que la page demande).
 */
export const ALLOWED_RIGHTS = new Set(["read.ship", "read.events"]);

/** `null` si les droits sont acceptables, sinon la raison du refus. */
export function checkAccess(me: unknown): string | null {
	if (typeof me !== "object" || me === null) return "réponse de l'appli illisible";
	const m = me as { kind?: unknown; level?: unknown; can?: unknown };
	if (m.kind !== "plugin") return "ce programme doit être lancé par l'appli, comme plugin";
	if (m.level !== "read") return `niveau d'accès « ${String(m.level)} » : seul « read » est accepté`;
	if (typeof m.can !== "object" || m.can === null) return "droits illisibles";
	const can = m.can as Record<string, unknown>;
	for (const r of ALLOWED_RIGHTS) if (can[r] !== true) return `droit manquant : ${r}`;
	const extra = Object.entries(can).filter(([k, v]) => v === true && !ALLOWED_RIGHTS.has(k)).map(([k]) => k);
	if (extra.length) return `droits en trop, refusés par prudence : ${extra.join(", ")}`;
	return null;
}
