// SPDX-License-Identifier: MPL-2.0
// Calcul de la page (ui/calc.js, script classique chargé ici dans un contexte `vm`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

type Item = { power?: number; mods: Record<string, number> };
type Result = { perLaser: number; lasers: number; power: number; resEff: number; instEff: number; threshold: number; ratio: number; maxMass: number; lasersNeeded: number | null; band: string };
interface Calc {
	BANDS: { solo: number; gadget: number };
	evaluate(o: { head: Item | null; modules?: Item[]; gadget?: Item | null; lasers?: number; rock: { mass: number; res: number; inst?: number } }): Result;
	bestGadget(o: object, gadgets: Item[]): { gadget: Item; ratio: number } | null;
	band(r: number): string;
}

const ctx: { WingRockCalc?: Calc } = {};
runInNewContext(readFileSync(new URL("../ui/calc.js", import.meta.url), "utf8"), ctx);
const C = ctx.WingRockCalc!;
const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

const arbor: Item = { power: 2340, mods: { resistance: 25, laser_instability: -35 } };
const helix: Item = { power: 3900, mods: { resistance: -30 } };
const rieger: Item = { power: 0.15, mods: {} };
const surge: Item = { power: 0.5, mods: { resistance: -15.5, laser_instability: 10 } };
const sabir: Item = { mods: { resistance: -50, laser_instability: 15 } };

test("seuil = masse ÷ (5 × (1 − R')), R' = R × (1 + modificateur de la tête)", () => {
	const r = C.evaluate({ head: arbor, rock: { mass: 12000, res: 25 } });
	close(r.resEff, 0.25 * 1.25);
	close(r.threshold, 12000 / (5 * (1 - 0.3125)));
	close(r.power, 2340);
	close(r.ratio, 2340 / r.threshold);
	close(r.maxMass, 5 * 2340 * (1 - 0.3125));
	assert.equal(r.band, "group");
});

test("modificateurs multipliés : puissance des modules, résistance tête × modules × gadget", () => {
	const r = C.evaluate({ head: helix, modules: [rieger, surge], gadget: sabir, rock: { mass: 20000, res: 40, inst: 10 } });
	close(r.perLaser, 3900 * 1.15 * 1.5);
	close(r.resEff, 0.4 * 0.7 * 0.845 * 0.5);
	close(r.instEff, 10 * 1 * 1.1 * 1.15);
});

test("plusieurs lasers : puissances additionnées ; nombre de lasers pour « seul »", () => {
	const one = C.evaluate({ head: helix, rock: { mass: 60000, res: 30 } });
	const three = C.evaluate({ head: helix, lasers: 3, rock: { mass: 60000, res: 30 } });
	close(three.power, 3 * one.power);
	close(three.ratio, 3 * one.ratio);
	assert.equal(one.lasersNeeded, Math.ceil((1.15 * one.threshold) / one.perLaser));
});

test("bandes : ≥ 115 % seul, 70–114 % gadget, < 70 % à plusieurs", () => {
	assert.equal(C.band(1.15), "solo");
	assert.equal(C.band(1.149), "gadget");
	assert.equal(C.band(0.7), "gadget");
	assert.equal(C.band(0.699), "group");
});

test("meilleur gadget : celui qui baisse le plus la résistance ; aucun s'il n'aide pas", () => {
	const boremax: Item = { mods: { resistance: 10 } };
	const best = C.bestGadget({ head: arbor, rock: { mass: 12000, res: 25 } }, [boremax, sabir]);
	assert.equal(best?.gadget, sabir);
	assert.equal(C.bestGadget({ head: arbor, rock: { mass: 12000, res: 25 } }, [boremax]), null);
	// Roche sans résistance : aucun gadget n'y change rien.
	assert.equal(C.bestGadget({ head: arbor, rock: { mass: 12000, res: 0 } }, [sabir]), null);
});

test("valeurs limites : masse nulle, résistance 100 %, entrées absurdes", () => {
	const zero = C.evaluate({ head: arbor, rock: { mass: 0, res: 25 } });
	assert.equal(zero.threshold, 0);
	assert.equal(zero.ratio, Infinity);
	const full = C.evaluate({ head: helix, gadget: { mods: { resistance: 200 } }, rock: { mass: 1000, res: 100 } });
	close(full.resEff, 0.99); // plafonnée : pas de division par zéro
	assert.ok(Number.isFinite(full.threshold));
	const bad = C.evaluate({ head: null, rock: { mass: Number.NaN, res: -5 } });
	assert.equal(bad.power, 0);
	assert.equal(bad.resEff, 0);
});
