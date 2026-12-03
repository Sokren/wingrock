// SPDX-License-Identifier: MPL-2.0
// Lecture des données du wiki : choix des variantes, modules et gadgets, vaisseaux, copie locale relue.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCatalog, parseHeads, parseModifiers, parseShip, reviveCatalog, shipIdsFromHeads } from "../src/catalog.ts";
import { matchShip, shipFromStatus } from "../src/ship.ts";
import { HEADS, MODIFIERS, SHIPS, ship } from "./fixtures.ts";

test("têtes : tailles 1 et 2, sans objet de test ni nom non traduit ; doublon de nom → celle qui a des modificateurs", () => {
	const heads = parseHeads(HEADS);
	assert.deepEqual(
		heads.map((h) => h.id),
		["Mining_Laser_GRIN_Arbor_S1", "Mining_Laser_SHIN_Klein_S1", "Mining_Laser_THCN_Helix_S2"],
	);
	const arbor = heads[0]!;
	assert.equal(arbor.name, "Arbor MH1");
	assert.equal(arbor.power, 2340);
	assert.deepEqual(arbor.mods, { resistance: 25, laser_instability: -35 });
	assert.equal(heads[1]!.slots, 0); // `module_slots: null` → 0
});

test("modules et gadgets : objets génériques ou de véhicule écartés, jeux d'échecs ignorés", () => {
	const { modules, gadgets } = parseModifiers(MODIFIERS);
	assert.deepEqual(modules.map((m) => m.name), ["Rieger", "Surge"]);
	assert.deepEqual(gadgets.map((g) => g.name), ["Sabir"]);
	const surge = modules[1]!;
	assert.equal(surge.kind, "Active");
	assert.equal(surge.power, 0.5);
	assert.equal(surge.charges, 7);
	assert.deepEqual(surge.mods, { resistance: -15.5, laser_instability: 10 });
});

test("vaisseaux : lasers trouvés à toute profondeur, éditions spéciales rattachées au modèle de base", () => {
	assert.deepEqual(shipIdsFromHeads(HEADS), ["ARGO_MOLE", "MISC_Prospector", "MISC_Prospector_BTALA"]);
	assert.deepEqual(parseShip(SHIPS[2]), { id: "ARGO_MOLE", name: "MOLE", size: 2, lasers: 3, defaultHead: "Mining_Laser_GRIN_Arbor_S2" });
	assert.equal(parseShip(SHIPS[3]), null); // ROC : laser de taille 0
	assert.equal(parseShip({ data: { class_name: "X", name: "X", ports: "pas une liste" } }), null);
	const cat = buildCatalog({ heads: HEADS, modifiers: MODIFIERS, ships: [...SHIPS, null], fetchedAt: new Date("2026-11-29T12:00:00Z") })!;
	assert.deepEqual(cat.ships.map((s) => s.id), ["MISC_Prospector", "ARGO_MOLE"]);
	assert.equal(cat.gameVersion, "4.10.3-LIVE.1");
	assert.equal(cat.fetchedAt, "2026-11-29T12:00:00.000Z");
});

test("catalogue vide (aucune tête) : refusé", () => {
	assert.equal(buildCatalog({ heads: [], modifiers: MODIFIERS, ships: [], fetchedAt: new Date() }), null);
});

test("copie locale relue et revalidée ; texte piégé ou valeurs fausses écartés", () => {
	const cat = buildCatalog({ heads: HEADS, modifiers: MODIFIERS, ships: SHIPS, fetchedAt: new Date() })!;
	assert.deepEqual(reviveCatalog(JSON.parse(JSON.stringify(cat))), cat);
	const evil = JSON.parse(JSON.stringify(cat));
	evil.heads.push({ id: "Bad", name: "<img src=x onerror=alert(1)>", size: 1, power: 1, slots: 0, mods: {} });
	evil.heads.push({ id: "Bad id!", name: "Ok", size: 1, power: 1, slots: 0, mods: {} });
	evil.heads.push({ id: "Neg", name: "Neg", size: 1, power: -5, slots: 0, mods: {} });
	assert.equal(reviveCatalog(evil)!.heads.length, cat.heads.length);
	assert.equal(reviveCatalog({ fetchedAt: "hier", heads: cat.heads }), null);
	assert.equal(reviveCatalog("n'importe quoi"), null);
	// Un nom piégé venu du wiki n'entre même pas au téléchargement.
	assert.equal(parseHeads([{ ...HEADS[0], name: "<b>Arbor</b>" }]).length, 0);
});

test("vaisseau du jeu : code reconstitué, variante rattachée à sa base, autre vaisseau sans correspondance", () => {
	const ships = buildCatalog({ heads: HEADS, modifiers: MODIFIERS, ships: SHIPS, fetchedAt: new Date() })!.ships;
	const s = shipFromStatus({ available: true, model: { code: "ARGO", manufacturerShort: "Argo", name: "MOLE Teach" } });
	assert.deepEqual(s, { code: "ARGO_MOLE_Teach", label: "Argo MOLE Teach" });
	assert.equal(matchShip(s!.code, ships), "ARGO_MOLE");
	assert.equal(matchShip("misc_prospector", ships), "MISC_Prospector");
	assert.equal(matchShip("ANVL_Arrow", ships), null);
	assert.equal(matchShip("ARGO_MOLEX", ships), null);
	assert.equal(shipFromStatus({ available: false, model: null }), null);
	assert.equal(parseShip(ship("A_B", "A B", [])), null);
});
