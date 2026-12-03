// SPDX-License-Identifier: MPL-2.0
// Port de la page locale. Contrat 1.16.0 : `plugin.json` déclare `"page": {}` et l'appli choisit un port libre à chaque
// lancement, donné dans `SC_TELEMETRY_PAGE_PORT` (seul ce port est accepté à l'annonce). Sans l'appli (démo) : le
// port passé en argument, sinon 8811.

export const DEFAULT_PORT = 8811;

const valid = (n: number) => Number.isInteger(n) && n >= 1024 && n <= 65535;

/** Port à ouvrir, ou `null` si la valeur donnée (variable ou argument) n'est pas un port utilisable. */
export function pagePort(env: Record<string, string | undefined>, argv: readonly string[]): number | null {
	const fromEnv = env.SC_TELEMETRY_PAGE_PORT;
	if (fromEnv !== undefined && fromEnv !== "") return /^\d+$/.test(fromEnv) && valid(Number(fromEnv)) ? Number(fromEnv) : null;
	const arg = argv.find((a) => /^\d+$/.test(a));
	const port = arg === undefined ? DEFAULT_PORT : Number(arg);
	return valid(port) ? port : null;
}
