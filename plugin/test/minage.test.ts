// SPDX-License-Identifier: MPL-2.0
// Boutons de minage : liste fermée, demande de droit et ses réponses, actions envoyées à l'appli, événements du flux.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runCommand } from "../src/commands.ts";
import { Engine } from "../src/engine.ts";
import { MINING_ACTIONS, Mining } from "../src/mining.ts";
import { eventsIn } from "../src/sse.ts";

type Call = { method: string; path: string; body: unknown };

/** Fausse appli : répond selon le chemin, garde les appels. */
function fakeApp(answer: (c: Call) => { status: number; json?: unknown }) {
	const calls: Call[] = [];
	const f = (async (url: URL | string, init?: RequestInit) => {
		const c = { method: init?.method ?? "GET", path: new URL(String(url)).pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined };
		calls.push(c);
		const r = answer(c);
		return new Response(JSON.stringify(r.json ?? {}), { status: r.status, headers: { "content-type": "application/json" } });
	}) as typeof fetch;
	return { calls, f };
}
const opts = (f: typeof fetch, granted = false) => ({ appUrl: "http://127.0.0.1:8743", token: "sct_plg_x", lang: "fr", granted, fetch: f });

test("liste fermée : 5 actions de minage, jamais le largage de la cargaison volatile", () => {
	assert.deepEqual(Object.keys(MINING_ACTIONS), ["m1", "m2", "m3", "perm", "mode"]);
	assert.ok(Object.values(MINING_ACTIONS).every((a) => /^v_(mining|toggle_mining)_/.test(a)));
	assert.ok(!Object.values(MINING_ACTIONS).includes("v_jettison_volatile_cargo" as never));
});

test("appui : l'action de la liste part vers l'appli ; sans droit, rien ne part", async () => {
	const app = fakeApp(() => ({ status: 200, json: { ok: true } }));
	assert.deepEqual(await new Mining(opts(app.f)).press("m1"), { ok: false, why: "right" });
	assert.equal(app.calls.length, 0);
	const m = new Mining(opts(app.f, true));
	assert.deepEqual(await m.press("mode"), { ok: true });
	assert.deepEqual(app.calls.map((c) => `${c.method} ${c.path}`), ["POST /api/v1/actions/v_toggle_mining_laser_type/trigger"]);
});

test("appui : jeu absent (502), droit retiré (403, droits relus), appli injoignable", async () => {
	const game = new Mining(opts(fakeApp(() => ({ status: 502, json: { ok: false } })).f, true));
	assert.deepEqual(await game.press("m2"), { ok: false, why: "game" });
	const removed = fakeApp((c) => (c.path.endsWith("/trigger") ? { status: 403 } : { status: 200, json: { can: { "actions.spaceship_mining": false } } }));
	const m = new Mining(opts(removed.f, true));
	assert.deepEqual(await m.press("perm"), { ok: false, why: "right" });
	assert.equal(m.view().granted, false);
	const down = new Mining(opts((async () => Promise.reject(new Error("ECONNREFUSED"))) as typeof fetch, true));
	assert.deepEqual(await down.press("m3"), { ok: false, why: "app" });
});

test("demande de droit : motif court, puis en attente ; réponse du joueur sur le flux", async () => {
	const app = fakeApp(() => ({ status: 202, json: { request: "pending" } }));
	const m = new Mining(opts(app.f));
	assert.equal((await m.ask()).request, "pending");
	const sent = app.calls[0]!;
	assert.equal(sent.path, "/api/v1/plugins/self/rights-request");
	const body = sent.body as { rights: string[]; reason: string };
	assert.deepEqual(body.rights, ["actions.spaceship_mining"]);
	assert.ok(body.reason.length <= 140 && !body.reason.includes("\n"), "une ligne, 140 caractères au plus");
	await m.ask();
	assert.equal(app.calls.length, 1, "une seule demande à la fois");
	m.answer({ granted: ["actions.spaceship_mining"], refused: [] });
	assert.deepEqual(m.view(), { granted: true, request: "none", retryAt: null });
});

test("demande de droit : refus (30 min ou « ne plus demander »), déjà en attente, refus du joueur", async () => {
	const later = new Mining(opts(fakeApp(() => ({ status: 429, json: { error: "refused_recently", retryAfter: 600 } })).f));
	const v = await later.ask();
	assert.equal(v.request, "refused");
	assert.ok(v.retryAt! > Date.now() + 590_000 && v.retryAt! <= Date.now() + 600_000);
	const never = new Mining(opts(fakeApp(() => ({ status: 429, json: { error: "refused_until_update" } })).f));
	assert.equal((await never.ask()).request, "blocked");
	const busy = new Mining(opts(fakeApp(() => ({ status: 409, json: { error: "already_pending" } })).f));
	assert.equal((await busy.ask()).request, "pending");
	busy.answer({ granted: [], refused: ["actions.spaceship_mining"] });
	assert.equal(busy.view().request, "refused");
	assert.equal(busy.view().granted, false);
});

test("commandes : option mémorisée, clé hors liste refusée", async () => {
	const engine = new Engine({ dataDir: undefined, download: async () => Promise.reject(new Error("x")), mining: new Mining() });
	await assert.rejects(runCommand(engine, "mine", { action: "v_jettison_volatile_cargo" }), /action invalide/);
	await assert.rejects(runCommand(engine, "mine", { action: "toString" }), /action invalide/);
	await assert.rejects(runCommand(engine, "mining", { on: "oui" }), /on invalide/);
	const r = (await runCommand(engine, "mining", { on: true })) as { mining: { request: string } };
	assert.equal(r.mining.request, "pending", "démo : demande simulée");
	const v = await engine.view();
	assert.equal(v.equip.mining, true);
	assert.deepEqual(await runCommand(engine, "mine", { action: "m1" }), { ok: false, why: "right" }, "pas encore accordé");
});

test("flux : droits changés et réponse du joueur reconnus, le reste ignoré", () => {
	const buf = { text: `event: access\ndata: {"rev":"abc"}\n\nevent: rights.answer\ndata: {"granted":["actions.spaceship_mining"],"refused":[]}\n\nevent: rights.answer\ndata: pas du json\n\nevent: state\ndata: {}\n\n` };
	assert.deepEqual([...eventsIn(buf)], [{ kind: "access" }, { kind: "rights", data: { granted: ["actions.spaceship_mining"], refused: [] } }]);
});
