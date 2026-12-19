// SPDX-License-Identifier: MPL-2.0
// Commandes de la page. Deux chemins, un seul code (comme WingPulse) :
// - par l'appli (onglet 🧩 et tablette) : la page envoie `_sct/cmd`, l'appli vérifie la commande contre celles de
//   `plugin.json` et la remet au processus sur son flux (`page.command`) ; on répond par `self/reply` ;
// - en direct sur http://127.0.0.1:<port> (mode démo) : le serveur de la page reçoit le même `_sct/cmd`.
// Chaque paramètre est revalidé ici.

import { ID_RE } from "./catalog.ts";
import type { Engine } from "./engine.ts";
import { isMiningKey } from "./mining.ts";
import { cleanName } from "./store.ts";

type Args = Record<string, unknown>;

export class UnknownCommand extends Error {}

const optId = (a: Args, k: string): string | null => {
	const v = a[k];
	if (v === undefined || v === null || v === "") return null;
	if (typeof v !== "string" || !ID_RE.test(v)) throw new Error(`paramètre ${k} invalide`);
	return v;
};

const reqId = (a: Args, k: string): string => {
	const v = optId(a, k);
	if (v === null) throw new Error(`paramètre ${k} manquant`);
	return v;
};

/** Langue : absente → inchangée ; `app` ou vide → celle de l'appli (`null`) ; sinon `fr` ou `en` seulement. */
const lang = (a: Args): "fr" | "en" | null | undefined => {
	const v = a.lang;
	if (v === undefined) return undefined;
	if (v === null || v === "" || v === "app") return null;
	if (v !== "fr" && v !== "en") throw new Error("paramètre lang invalide");
	return v;
};

const optBool = (a: Args, k: string): boolean | undefined => {
	const v = a[k];
	if (v === undefined || v === null) return undefined;
	if (typeof v !== "boolean") throw new Error(`paramètre ${k} invalide`);
	return v;
};

const optLasers = (a: Args): number | null => {
	const v = a.lasers;
	if (v === undefined || v === null) return null;
	const n = Number(v);
	if (!(Number.isInteger(n) && n >= 1 && n <= 8)) throw new Error("paramètre lasers invalide");
	return n;
};

const optName = (a: Args): string => {
	const v = a.name;
	if (v === undefined || v === null) return "";
	if (typeof v !== "string" || v.length > 200) throw new Error("paramètre name invalide");
	return cleanName(v);
};

/** Seules ces commandes existent ; la même liste, typée, est dans `plugin.json` (un test vérifie qu'elles concordent). */
const COMMANDS: Record<string, (e: Engine, a: Args) => unknown> = {
	view: (e) => e.view(),
	/** Ajoute ou met à jour un vaisseau de « Mes vaisseaux » (et l'affiche). */
	ship: (e, a) =>
		e.saveShip({
			id: reqId(a, "id"),
			ship: optId(a, "model"),
			name: optName(a),
			head: optId(a, "head"),
			modules: ["m1", "m2", "m3"].map((k) => optId(a, k)).filter((m) => m !== null),
			gadget: optId(a, "gadget"),
			lasers: optLasers(a),
		}),
	unship: (e, a) => e.removeShip(reqId(a, "id")),
	/** Langue, mode Auto, vaisseau affiché (`current` vide : aucun). */
	prefs: (e, a) => {
		const cur = a.current;
		return e.setPrefs({ lang: lang(a), shipAuto: optBool(a, "shipAuto"), current: cur === undefined ? undefined : cur === "" || cur === null ? null : reqId(a, "current") });
	},
	retry: (e) => e.retry(),
	/** Option « Boutons de minage » (allumée : demande le droit si besoin). */
	mining: (e, a) => {
		if (typeof a.on !== "boolean") throw new Error("paramètre on invalide");
		return e.setMining(a.on);
	},
	/** Un bouton de minage : clé de la liste fermée (`m1`, `m2`, `m3`, `perm`, `mode`), jamais un nom d'action. */
	mine: (e, a) => {
		if (!isMiningKey(a.action)) throw new Error("paramètre action invalide");
		return e.press(a.action);
	},
};

export const COMMAND_NAMES = Object.keys(COMMANDS);

export async function runCommand(e: Engine, command: unknown, args: unknown): Promise<unknown> {
	if (typeof command !== "string" || !Object.hasOwn(COMMANDS, command)) throw new UnknownCommand(String(command));
	const a = typeof args === "object" && args !== null && !Array.isArray(args) ? (args as Args) : {};
	return COMMANDS[command]!(e, a);
}

export function reasonOf(e: unknown): string {
	return (e instanceof Error ? e.message : String(e)).slice(0, 200);
}
