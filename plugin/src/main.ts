// SPDX-License-Identifier: MPL-2.0
// Point d'entrée, lancé par l'appli (`plugin.json`) : vérifie Node ≥ 24 et ses droits, sert la page, télécharge les
// données du wiki (ou reprend la copie locale), lit le vaisseau sur demande de la page.
//
// Port de la page : `SC_TELEMETRY_PAGE_PORT` donné par l'appli (voir `port.ts`).
// Mode démo, sans l'appli : `node plugin/src/main.ts --demo [port] [--offline] [--ship=ARGO_MOLE] [--mining=refuse]`
// (8811 par défaut ; boutons de minage : accord simulé après 2,5 s, ou refus avec `--mining=refuse`)
// (données gardées dans `.demo-data/` à la racine du dépôt, ou dans `SC_TELEMETRY_DATA_DIR`).

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { canMine, checkAccess } from "./access.ts";
import { reasonOf, runCommand } from "./commands.ts";
import { Engine } from "./engine.ts";
import { Mining } from "./mining.ts";
import { pagePort } from "./port.ts";
import { matchShip, readGameShip } from "./ship.ts";
import { AppStream } from "./sse.ts";
import { appOrigins, startUiServer } from "./ui-server.ts";
import { downloadCatalog } from "./wiki.ts";

const here = dirname(fileURLToPath(import.meta.url));

function quit(message: string): never {
	process.stderr.write(`${message}\n`);
	process.exit(0); // arrêt voulu : l'appli ne relance pas
}

async function main(): Promise<void> {
	const major = Number(process.versions.node.split(".")[0]);
	if (!(major >= 24)) quit(`Node ${process.versions.node} : il faut Node 24 ou plus.`);
	const argv = process.argv.slice(2);
	const demo = argv.includes("--demo");
	const offline = argv.includes("--offline");
	const demoShip = argv.find((a) => a.startsWith("--ship="))?.slice(7) ?? null;
	const port = pagePort(process.env, argv);
	if (port === null) quit("Port de la page locale invalide (SC_TELEMETRY_PAGE_PORT ou argument).");

	const url = process.env.SC_TELEMETRY_URL;
	const token = process.env.SC_TELEMETRY_TOKEN;
	let dataDir = process.env.SC_TELEMETRY_DATA_DIR;
	let mayMine = false;

	if (!demo) {
		if (!url || !token) quit("Lancé hors de l'appli : SC_TELEMETRY_URL et SC_TELEMETRY_TOKEN manquent (essai sans l'appli : --demo).");
		const r = await fetch(new URL("/api/v1/access/me", url), { headers: { authorization: `Bearer ${token}` } }).catch(() => null);
		if (!r || !r.ok) quit("L'appli ne répond pas à /api/v1/access/me.");
		const me: unknown = await r.json().catch(() => null);
		const refusal = checkAccess(me);
		if (refusal) quit(`Droits refusés : ${refusal}.`);
		mayMine = canMine(me);
	} else if (!dataDir) {
		dataDir = join(here, "..", "..", ".demo-data");
		mkdirSync(dataDir, { recursive: true });
	}

	const appLang = process.env.SC_TELEMETRY_LANG;
	const mining = demo
		? new Mining({ demoRefuse: argv.includes("--mining=refuse") })
		: new Mining({ appUrl: url, token, lang: appLang, granted: mayMine });
	const engine = new Engine({
		mining,
		dataDir,
		download: offline ? () => Promise.reject(new Error("mode hors ligne (--offline)")) : () => downloadCatalog(),
		appLang,
		...(!demo && url && token
			? { readShip: (ships) => readGameShip(url, token, ships) }
			: demoShip
				? { readShip: async (ships) => ({ code: demoShip, label: demoShip.replace(/_/g, " "), match: matchShip(demoShip, ships) }) }
				: {}),
	});

	const ui = await startUiServer(engine, { port, uiDir: join(here, "..", "ui"), frameAncestors: appOrigins(url) }).catch((e: Error) =>
		quit(`Page locale impossible sur le port ${port} : ${e.message}`),
	);
	process.stdout.write(`Page WingRock : http://127.0.0.1:${ui.port}\n`);

	let stream: AppStream | null = null;
	if (!demo && url && token) {
		stream = new AppStream({
			baseUrl: url,
			token,
			onCommand: ({ id, command, args }) => {
				void runCommand(engine, command, args).then(
					(result) => reply(url, token, { id, result }),
					(e: unknown) => reply(url, token, { id, error: reasonOf(e) }),
				);
			},
			onRefused: () => process.stderr.write("Flux de l'appli refusé : la page ne pourra pas envoyer de commandes.\n"),
			onAccess: () => void mining.refresh(),
			onRightsAnswer: (data) => mining.answer(data),
		});
		stream.start();
		await announcePage(url, token, ui.port);
	}

	await engine.load();
	const d = engine.data;
	const n = d.catalog ? `${d.catalog.heads.length} têtes, ${d.catalog.modules.length} modules, ${d.catalog.gadgets.length} gadgets, ${d.catalog.ships.length} vaisseaux` : "aucune donnée";
	process.stdout.write(`Données (${d.source}) : ${n}${d.error ? ` — ${d.error}` : ""}\n`);

	const stop = () => {
		stream?.stop();
		void ui.close().then(() => process.exit(0));
	};
	process.on("SIGINT", stop);
	process.on("SIGTERM", stop);
}

/** Annonce la page à l'appli (`POST /api/v1/plugins/self/page`), à refaire à chaque lancement. */
async function announcePage(appUrl: string, token: string, port: number): Promise<void> {
	const r = await fetch(new URL("/api/v1/plugins/self/page", appUrl), {
		method: "POST",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify({ port }),
	}).catch(() => null);
	if (r?.ok) return void process.stdout.write("Page annoncée à l'appli (onglet et tablette).\n");
	const why = r ? `${r.status} ${String(((await r.json().catch(() => ({}))) as { error?: unknown }).error ?? "")}`.trim() : "appli injoignable";
	process.stderr.write(`Page non annoncée à l'appli (${why}) : pas d'onglet ni de tablette, la page reste ouverte sur ce PC.\n`);
}

/** Réponse à une commande de la page (`POST /api/v1/plugins/self/reply`). */
async function reply(appUrl: string, token: string, body: { id: string; result: unknown } | { id: string; error: string }): Promise<void> {
	await fetch(new URL("/api/v1/plugins/self/reply", appUrl), {
		method: "POST",
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify(body),
	}).catch(() => null);
}

void main();
