// SPDX-License-Identifier: MPL-2.0
// Calcul du verdict (seul, avec un gadget ou à plusieurs). Script classique (la page est dans un cadre d'origine opaque : pas de module ES),
// chargé aussi par les tests (node --test, via `vm`). Aucune donnée ici : tout vient du catalogue du wiki.
//
// MODÈLE COMMUNAUTAIRE, NON OFFICIEL (voir docs/formule.md) :
//   résistance effective  R' = R × (1 + r_tête) × Π(1 + r_module) × (1 + r_gadget)      (r en %, ex. −30 % → × 0,70)
//   puissance d'un laser  P  = P_max × Π(1 + p_module)                                  (ex. Rieger +15 % → × 1,15)
//   puissance envoyée     P_tot = P × nombre de lasers sur la roche
//   seuil de la roche     S  = masse ÷ (5 × (1 − R'))
//   rapport               P_tot ÷ S ; masse max cassable = 5 × P_tot × (1 − R')
// CIG n'a pas publié cette formule : elle vient d'essais de joueurs. Les bandes 115 % / 70 % sont une convention.
"use strict";
(function (root) {
	/** Bandes du verdict (convention, à vérifier en jeu). */
	const BANDS = { solo: 1.15, gadget: 0.7 };
	/** Diviseur du modèle communautaire (masse ÷ 5). */
	const DIVISOR = 5;
	/** Résistance effective plafonnée : au-delà, la roche est réputée incassable. */
	const MAX_RES = 0.99;

	const pct = (m, key) => (m && m.mods && typeof m.mods[key] === "number" ? m.mods[key] : 0);
	const finite = (x, d) => (typeof x === "number" && Number.isFinite(x) ? x : d);

	/** Produit des facteurs (1 + v/100) pour une clé de modificateur, sur la tête, les modules et le gadget. */
	function factor(key, head, modules, gadget) {
		let f = 1 + pct(head, key) / 100;
		for (const m of modules) f *= 1 + pct(m, key) / 100;
		if (gadget) f *= 1 + pct(gadget, key) / 100;
		return Math.max(0, f);
	}

	/** Puissance d'un laser avec ses modules (modules actifs comptés allumés). */
	function laserPower(head, modules) {
		let p = finite(head && head.power, 0);
		for (const m of modules) p *= 1 + finite(m.power, 0);
		return Math.max(0, p);
	}

	function band(ratio) {
		if (ratio >= BANDS.solo) return "solo";
		if (ratio >= BANDS.gadget) return "gadget";
		return "group";
	}

	/**
	 * Évalue une roche. `rock` : { mass (kg), res (0–100 %), inst (%, facultatif) }.
	 * Rend aussi les valeurs intermédiaires, affichées sur la page pour qu'on puisse refaire le calcul.
	 */
	function evaluate(o) {
		const modules = (o.modules || []).filter(Boolean);
		const lasers = Math.max(1, Math.floor(finite(o.lasers, 1)));
		const mass = Math.max(0, finite(o.rock && o.rock.mass, 0));
		const res = Math.min(100, Math.max(0, finite(o.rock && o.rock.res, 0))) / 100;
		const inst = Math.max(0, finite(o.rock && o.rock.inst, 0));
		const resFactor = factor("resistance", o.head, modules, o.gadget);
		const resEff = Math.min(MAX_RES, res * resFactor);
		const instEff = inst * factor("laser_instability", o.head, modules, o.gadget);
		const perLaser = laserPower(o.head, modules);
		const power = perLaser * lasers;
		const threshold = mass / (DIVISOR * (1 - resEff));
		const ratio = threshold > 0 ? power / threshold : power > 0 ? Infinity : 0;
		const maxMass = DIVISOR * power * (1 - resEff);
		/** Lasers identiques nécessaires pour la bande « seul ». */
		const lasersNeeded = perLaser > 0 && threshold > 0 ? Math.ceil((BANDS.solo * threshold) / perLaser) : null;
		return { perLaser, lasers, power, resFactor, resEff, instEff, threshold, ratio, maxMass, lasersNeeded, band: band(ratio) };
	}

	/** Gadget qui donne le meilleur rapport (aucun s'il n'en améliore aucun). */
	function bestGadget(o, gadgets) {
		let best = null;
		let bestRatio = evaluate({ ...o, gadget: null }).ratio;
		for (const g of gadgets || []) {
			const r = evaluate({ ...o, gadget: g }).ratio;
			if (r > bestRatio) {
				best = g;
				bestRatio = r;
			}
		}
		return best ? { gadget: best, ratio: bestRatio } : null;
	}

	root.WingRockCalc = Object.freeze({ BANDS, DIVISOR, MAX_RES, factor, laserPower, band, evaluate, bestGadget });
})(typeof window !== "undefined" ? window : globalThis);
