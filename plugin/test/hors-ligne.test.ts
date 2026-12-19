// SPDX-License-Identifier: MPL-2.0
// Téléchargement (pages, vaisseaux) et repli hors ligne sur la copie locale du dossier de données.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Engine } from "../src/engine.ts";
import { loadData, readCachedCatalog, readEquip, writeEquip } from "../src/store.ts";
import { downloadCatalog } from "../src/wiki.ts";
import { HEADS, MODIFIERS, SHIPS } from "./fixtures.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "wingrock-"));

/** Faux wiki : têtes sur deux pages, modules sur une, vaisseaux par `class_name`. Garde les adresses demandées. */
function fakeWiki(fail = false) {
	const urls: string[] = [];
	const f = (async (input: string | URL | Request) => {
		const url = String(input);
		urls.push(url);
		if (fail) throw new Error("hors ligne");
		const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
		if (url.includes("WeaponMining")) {
			const page = Number(new URL(url).searchParams.get("page[number]"));
			return json({ data: page === 1 ? HEADS.slice(0, 4) : HEADS.slice(4), meta: { last_page: 2 } });
		}
		if (url.includes("mining-modifiers")) return json({ data: MODIFIERS, meta: { last_page: 1 } });
		const m = /\/vehicles\/([^/?]+)$/.exec(url);
		const s = m && SHIPS.find((x) => x.data.class_name === decodeURIComponent(m[1]!));
		return s ? json(s) : new Response("{}", { status: 404 });
	}) as typeof fetch;
	return { f, urls };
}

test("téléchargement : toutes les pages, filtres de l'API, un vaisseau introuvable n'arrête rien", async () => {
	const w = fakeWiki();
	const cat = await downloadCatalog({ base: "https://wiki.test/api", fetch: w.f, pauseMs: 0 });
	assert.equal(cat.heads.length, 3);
	assert.equal(cat.modules.length, 2);
	assert.deepEqual(cat.ships.map((s) => s.id), ["MISC_Prospector", "ARGO_MOLE"]);
	assert.ok(w.urls.some((u) => u.includes("filter%5Btype%5D=WeaponMining") && u.includes("include=vehicles") && u.includes("page%5Bnumber%5D=2")));
	assert.ok(w.urls.some((u) => u.includes("filter%5Bcategory%5D=mining-modifiers")));
	assert.ok(w.urls.every((u) => u.startsWith("https://wiki.test/api/")));
});

test("en ligne : copie gardée dans le dossier de données ; hors ligne : copie reprise ; jamais rien : « none »", async () => {
	const dir = tmp();
	try {
		const live = await loadData(dir, () => downloadCatalog({ fetch: fakeWiki().f, pauseMs: 0 }));
		assert.equal(live.source, "live");
		assert.deepEqual(readCachedCatalog(dir), live.catalog);

		const off = await loadData(dir, () => downloadCatalog({ fetch: fakeWiki(true).f, pauseMs: 0 }));
		assert.equal(off.source, "cache");
		assert.match(off.error ?? "", /hors ligne/);
		assert.deepEqual(off.catalog, live.catalog);

		const empty = tmp();
		const none = await loadData(empty, () => Promise.reject(new Error("pas d'internet")));
		assert.deepEqual(none, { catalog: null, source: "none", error: "pas d'internet" });
		rmSync(empty, { recursive: true });
	} finally {
		rmSync(dir, { recursive: true });
	}
});

test("copie locale abîmée : ignorée, sans planter", async () => {
	const dir = tmp();
	try {
		writeFileSync(join(dir, "catalog.json"), "{ pas du json");
		assert.equal(readCachedCatalog(dir), null);
		const r = await loadData(dir, () => Promise.reject(new Error("x")));
		assert.equal(r.source, "none");
	} finally {
		rmSync(dir, { recursive: true });
	}
});

test("moteur : un nouvel échec garde les données déjà chargées ; « réessayer » recharge", async () => {
	let online = true;
	const w = fakeWiki();
	const e = new Engine({ dataDir: undefined, download: () => (online ? downloadCatalog({ fetch: w.f, pauseMs: 0 }) : Promise.reject(new Error("coupé"))) });
	await e.load();
	assert.equal(e.data.source, "live");
	const rev = e.rev;
	online = false;
	await e.retry();
	assert.equal(e.data.source, "live");
	assert.equal(e.data.error, "coupé");
	assert.ok(e.rev > rev);
});

test("Mes vaisseaux : relus tels quels, entrées douteuses écartées, nom nettoyé", () => {
	const dir = tmp();
	try {
		const fleet = [
			{ id: "s1", ship: "ARGO_MOLE", name: "Quantanium", head: "Mining_Laser_THCN_Helix_S2", modules: ["A", "B"], gadget: null, lasers: 2, used: 5 },
			{ id: "s2", ship: null, name: "", head: null, modules: [], gadget: "G", lasers: null, used: 1 },
		];
		writeEquip(dir, { fleet, current: "s1", lang: "en", shipAuto: false, mining: true });
		// Ancien « Autre (toutes les têtes) » sans nom (s2) : repris comme carte fixe « Toutes les têtes ».
		assert.deepEqual(readEquip(dir), { fleet: [fleet[0], { ...fleet[1], id: "all" }], current: "s1", lang: "en", shipAuto: false, mining: true });
		writeFileSync(join(dir, "equip.json"), JSON.stringify({
			fleet: [
				{ id: "../x", ship: "ARGO_MOLE" },
				{ id: "ok", ship: "../../x", name: "  Mon\u0007   <b>MOLE</b>\u202e qui a un nom bien trop long ", head: 5, modules: ["ok", "<x>"], lasers: 99, used: -3 },
				{ id: "ok", ship: "ARGO_MOLE" },
			],
			current: "absent",
			lang: "de",
			shipAuto: "non",
		}));
		assert.deepEqual(readEquip(dir), {
			fleet: [{ id: "ok", ship: null, name: "Mon <b>MOLE</b> qui a un nom b", head: null, modules: ["ok"], gadget: null, lasers: null, used: 0 }],
			current: null,
			lang: null,
			shipAuto: true,
			mining: false,
		});
		assert.equal(readFileSync(join(dir, "equip.json"), "utf8").includes("../"), true); // fichier laissé tel quel, juste ignoré
	} finally {
		rmSync(dir, { recursive: true });
	}
});

test("ancien équipement (un seul) : repris comme premier vaisseau, rien n'est perdu", () => {
	const dir = tmp();
	try {
		writeFileSync(join(dir, "equip.json"), JSON.stringify({ ship: "ARGO_MOLE", head: "H", modules: ["A"], gadget: "G", lasers: 2, lang: "fr", shipAuto: false }));
		assert.deepEqual(readEquip(dir), {
			fleet: [{ id: "s1", ship: "ARGO_MOLE", name: "", head: "H", modules: ["A"], gadget: "G", lasers: 2, used: 1 }],
			current: "s1",
			lang: "fr",
			shipAuto: false,
			mining: false,
		});
		writeFileSync(join(dir, "equip.json"), JSON.stringify({ ship: null, head: null, lang: "en" }));
		assert.deepEqual(readEquip(dir), { fleet: [], current: null, lang: "en", shipAuto: true, mining: false });
	} finally {
		rmSync(dir, { recursive: true });
	}
});
