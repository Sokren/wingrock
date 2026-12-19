// SPDX-License-Identifier: MPL-2.0
// Page locale et contrat avec l'appli : CSP, Host strict, `data.js` sans échappée possible, commandes, droits, flux.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { canMine, checkAccess } from "../src/access.ts";
import { buildCatalog } from "../src/catalog.ts";
import { COMMAND_NAMES } from "../src/commands.ts";
import { Engine } from "../src/engine.ts";
import { DEFAULT_PORT, pagePort } from "../src/port.ts";
import { commandsIn } from "../src/sse.ts";
import { CSP, type UiServer, appOrigins, cspFor, startUiServer } from "../src/ui-server.ts";
import { HEADS, MODIFIERS, SHIPS } from "./fixtures.ts";

const uiDir = fileURLToPath(new URL("../ui/", import.meta.url));
let ui: UiServer;
let engine: Engine;
before(async () => {
	const cat = buildCatalog({ heads: HEADS, modifiers: MODIFIERS, ships: SHIPS, fetchedAt: new Date() })!;
	// Nom piégé glissé après coup : `data.js` doit rester un script sûr quoi qu'il contienne.
	cat.heads[0]!.name = "</script><script>alert(1)</script>\u2028";
	engine = new Engine({ dataDir: undefined, download: async () => cat });
	await engine.load();
	ui = await startUiServer(engine, { port: 0, uiDir });
});
after(() => ui.close());

function call(method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<{ status: number; headers: Record<string, unknown>; body: string }> {
	return new Promise((ok, ko) => {
		const req = request({ host: "127.0.0.1", port: ui.port, method, path, headers: { host: `127.0.0.1:${ui.port}`, ...headers } }, (res) => {
			let b = "";
			res.on("data", (c) => (b += c));
			res.on("end", () => ok({ status: res.statusCode!, headers: res.headers, body: b }));
		});
		req.on("error", ko);
		if (body) req.write(body);
		req.end();
	});
}
const SELF = () => ({ "content-type": "application/json", origin: `http://127.0.0.1:${ui.port}` });

test("fichiers servis avec CSP stricte, sans CORS", async () => {
	for (const p of ["/", "/style.css", "/i18n.js", "/calc.js", "/app.js", "/logo.svg", "/favicon.ico", "/data.js", "/data.js?r=3"]) {
		const r = await call("GET", p);
		assert.equal(r.status, 200, p);
		assert.equal(r.headers["content-security-policy"], CSP);
		assert.equal(r.headers["access-control-allow-origin"], undefined);
		assert.equal(r.headers["x-content-type-options"], "nosniff");
	}
	assert.doesNotMatch(CSP, /unsafe/);
	assert.equal((await call("GET", "/../package.json")).status, 404);
	assert.equal((await call("GET", "/", { host: "evil.example:80" })).status, 403);
});

test("data.js : une seule affectation, texte du wiki échappé (ni balise, ni fin de ligne JS)", async () => {
	const r = await call("GET", "/data.js");
	assert.doesNotMatch(r.body, /<|>|\u2028/);
	const win: { WINGROCK_DATA?: { source: string; catalog: { heads: { name: string }[] } } } = {};
	runInNewContext(r.body, { window: win });
	assert.equal(win.WINGROCK_DATA!.source, "live");
	assert.equal(win.WINGROCK_DATA!.catalog.heads[0]!.name, "</script><script>alert(1)</script>\u2028");
});

test("commandes en direct : même origine et JSON seulement ; save validé", async () => {
	const v = await call("POST", "/_sct/cmd", SELF(), JSON.stringify({ command: "view", args: {} }));
	assert.equal(v.status, 200);
	assert.equal(JSON.parse(v.body).result.source, "live");
	assert.equal((await call("POST", "/_sct/cmd", { "content-type": "application/json", origin: "http://evil.example" }, "{}")).status, 403);
	assert.equal((await call("POST", "/_sct/cmd", { ...SELF(), "content-type": "text/plain" }, "{}")).status, 415);
	assert.equal((await call("POST", "/_sct/cmd", SELF(), JSON.stringify({ command: "rm" }))).status, 400);
	const cmdCall = (command: string, args: Record<string, unknown>) => call("POST", "/_sct/cmd", SELF(), JSON.stringify({ command, args }));
	assert.equal((await cmdCall("ship", { id: "s1", head: "../../etc" })).status, 422);
	assert.equal((await cmdCall("ship", { model: "ARGO_MOLE" })).status, 422, "id obligatoire");
	assert.equal((await cmdCall("ship", { id: "s1", name: 5 })).status, 422);
	assert.equal((await cmdCall("prefs", { lang: "de" })).status, 422);
	assert.equal((await cmdCall("prefs", { shipAuto: "oui" })).status, 422);
	assert.equal((await cmdCall("ship", { id: "s1", model: "ARGO_MOLE", name: " Quanta\u0000nium ", m1: "A", m3: "C", lasers: 2 })).status, 200);
	assert.equal((await cmdCall("ship", { id: "s2", model: "MISC_Prospector" })).status, 200);
	assert.equal((await cmdCall("prefs", { lang: "en", shipAuto: false, current: "s1" })).status, 200);
	assert.equal((await cmdCall("prefs", { current: "inconnu" })).status, 200);
	assert.equal((await cmdCall("unship", { id: "s2" })).status, 200);
	const after = JSON.parse((await call("POST", "/_sct/cmd", SELF(), JSON.stringify({ command: "view" }))).body).result;
	assert.equal(after.equip.fleet.length, 1);
	const { used, ...s1 } = after.equip.fleet[0];
	assert.ok(used > 0);
	assert.deepEqual(s1, { id: "s1", ship: "ARGO_MOLE", name: "Quanta nium", head: null, modules: ["A", "C"], gadget: null, lasers: 2 });
	assert.deepEqual([after.equip.current, after.equip.lang, after.equip.shipAuto], [null, "en", false]);
	for (let i = 0; i < 11; i++) assert.equal((await cmdCall("ship", { id: `x${i}`, model: "ARGO_MOLE", name: "un nom de trente caractères !!" })).status, 200);
	assert.equal((await cmdCall("ship", { id: "trop", model: "ARGO_MOLE" })).status, 422, "12 vaisseaux au plus");
	// « Toutes les têtes » : hors limite, sans modèle ni nom, jamais retirée.
	assert.equal((await cmdCall("ship", { id: "all", model: "ARGO_MOLE", name: "x", head: "H" })).status, 200);
	assert.equal((await cmdCall("unship", { id: "all" })).status, 200);
	const full = JSON.parse((await call("POST", "/_sct/cmd", SELF(), JSON.stringify({ command: "view" }))).body).result;
	const all = full.equip.fleet.find((f: { id: string }) => f.id === "all");
	assert.deepEqual([all?.ship, all?.name, all?.head, full.equip.fleet.length], [null, "", "H", 13]);
	assert.ok(JSON.stringify(full).length < 16 * 1024, "12 vaisseaux tiennent dans une réponse (≤ 16 Ko)");
	assert.ok(JSON.stringify(after).length < 16 * 1024, "réponse d'une commande ≤ 16 Ko (limite de l'appli)");
});

test("plugin.json : contrat 1.20.0, pilotage plafonné au minage, droits exacts, port de page choisi par l'appli, commandes concordantes", () => {
	const m = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8"));
	assert.equal(m.contract, "1.20.0", "droit Minage et demande de droit : appli 0.5.0");
	assert.deepEqual(m.updates, { github: "Sokren/wingrock" }, "mises à jour annoncées par l'appli (releases GitHub)");
	assert.equal(m.access, "pilot", "plafond du droit Minage (jamais pilot_full)");
	assert.deepEqual(m.rights, ["read.ship", "read.events", "actions.spaceship_mining"]);
	assert.deepEqual(m.page, {}, "page sans port : l'appli en choisit un libre à chaque lancement");
	assert.ok(m.run.args.every((a: string) => !/^\d+$/.test(a)), "aucun port fixe dans les arguments");
	assert.doesNotMatch(m.description, /127\.0\.0\.1/);
	assert.deepEqual(Object.keys(m.commands).sort(), [...COMMAND_NAMES].sort());
	// Règles de l'appli (src/web/plugins/manifest.ts) : sinon « plugin.json incomplet ou mal formé ».
	for (const name of Object.keys(m.commands)) assert.match(name, /^[a-z][a-z0-9_.-]{0,39}$/, `nom de commande refusé par l'appli : ${name}`);
	for (const c of Object.values<{ args?: Record<string, string> }>(m.commands))
		for (const arg of Object.keys(c.args ?? {})) assert.match(arg, /^[A-Za-z][A-Za-z0-9_]{0,31}$/, `nom de paramètre refusé : ${arg}`);
	assert.match(m.version, /^\d+\.\d+\.\d+$/);
	assert.ok([...m.name].length <= 40 && [...m.description].length <= 200, "nom ≤ 40 et description ≤ 200 caractères");
	for (const [, c] of Object.entries<{ args?: Record<string, string> }>(m.commands))
		for (const type of Object.values(c.args ?? {})) assert.match(type, /^(string|integer|boolean|number)\??$/);
});

test("port de la page : celui de l'appli d'abord, sinon l'argument, sinon 8811 ; valeur douteuse refusée", () => {
	assert.equal(pagePort({ SC_TELEMETRY_PAGE_PORT: "27431" }, ["--demo", "8812"]), 27431);
	assert.equal(pagePort({}, ["--demo", "8812"]), 8812);
	assert.equal(pagePort({ SC_TELEMETRY_PAGE_PORT: "" }, []), DEFAULT_PORT);
	assert.equal(DEFAULT_PORT, 8811);
	for (const bad of ["80", "70000", "12a", " 2000", "-1"]) assert.equal(pagePort({ SC_TELEMETRY_PAGE_PORT: bad }, ["8812"]), null, bad);
	assert.equal(pagePort({}, ["99"]), null);
});

test("droits : read.ship et read.events obligatoires, Minage facultatif, rien d'autre, clés inconnues ignorées", () => {
	const me = (can: Record<string, unknown>, level = "read") => ({ kind: "plugin", level, can });
	const base = { "read.ship": true, "read.events": true };
	assert.equal(checkAccess(me({ ...base, "futur.truc": false })), null);
	assert.equal(checkAccess(me({ ...base, "actions.spaceship_mining": false }, "pilot")), null, "Minage décoché");
	assert.equal(checkAccess(me({ ...base, "actions.spaceship_mining": true }, "pilot")), null, "Minage accordé");
	assert.equal(canMine(me({ ...base, "actions.spaceship_mining": true }, "pilot")), true);
	assert.equal(canMine(me(base)), false);
	assert.match(checkAccess(me({ "read.ship": true }))!, /read\.events/);
	assert.match(checkAccess(me({ ...base, "read.character": true }))!, /en trop/);
	assert.match(checkAccess(me({ ...base, "actions.spaceship_power": true }, "pilot"))!, /en trop/);
	assert.match(checkAccess(me({ ...base, "actions.dangerous": true }, "pilot"))!, /en trop/);
	assert.match(checkAccess(me(base, "pilot_full"))!, /pilot/);
	assert.match(checkAccess({ kind: "plugin", level: "control", can: {} })!, /read/);
	assert.match(checkAccess(null)!, /illisible/);
});

test("cadre : seule l'appli de ce PC peut afficher la page", () => {
	assert.deepEqual(appOrigins("http://127.0.0.1:8743"), ["http://127.0.0.1:8743", "http://localhost:8743"]);
	for (const u of ["http://192.168.0.10:8743", "https://127.0.0.1:8743", "pas une url", undefined]) assert.deepEqual(appOrigins(u), []);
	assert.match(cspFor(appOrigins("http://127.0.0.1:8743")), /frame-ancestors http:\/\/127\.0\.0\.1:8743 http:\/\/localhost:8743/);
});

test("flux de l'appli : seules les commandes de page bien formées passent", () => {
	const id = "0123456789abcdef0123456789abcdef";
	const buf = {
		text: `event: state\ndata: {"x":1}\n\nevent: page.command\ndata: {"id":"${id}","command":"view","args":{}}\n\nevent: page.command\ndata: {"id":"court","command":"view"}\n\nevent: page.command\ndata: pas du json\n\nevent: page.command\ndata: {"id":"${id}",`,
	};
	assert.deepEqual([...commandsIn(buf)], [{ id, command: "view", args: {} }]);
	assert.equal(buf.text, `event: page.command\ndata: {"id":"${id}",`); // reste gardé pour la suite du flux
});

test("page : aucun innerHTML, aucun script en ligne, aucune fenêtre surgissante", () => {
	for (const f of readdirSync(uiDir)) {
		const s = readFileSync(new URL(f, `file:///${uiDir.replace(/\\/g, "/")}`), "utf8");
		assert.doesNotMatch(s, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|window\.open|eval\(/, f);
	}
	const html = readFileSync(new URL("../ui/index.html", import.meta.url), "utf8");
	assert.doesNotMatch(html, /<script>|<script [^>]*>[^<]/);
	assert.doesNotMatch(html, / on[a-z]+=/);
});

test("mention de la source sur la page, dans les deux langues", () => {
	const i18n = readFileSync(new URL("../ui/i18n.js", import.meta.url), "utf8");
	assert.equal(i18n.match(/api\.star-citizen\.wiki/g)?.length, 2);
});
