// SPDX-License-Identifier: MPL-2.0
// Page locale du plugin (modèle WingPulse) : 127.0.0.1 seulement, `Host` strict (contre le DNS rebinding), aucun
// en-tête CORS, CSP stricte. Les données du wiki partent dans un script (`data.js`) : dans l'onglet de l'appli, la page
// est dans un cadre d'origine opaque qui ne peut pas lire une réponse `fetch` du plugin, mais peut charger un script
// (et la réponse d'une commande est limitée à 16 Ko). `POST /_sct/cmd` n'est accepté qu'en accès direct (mode démo),
// avec une `Origin` égale à la sienne et du JSON.

import { readFileSync } from "node:fs";
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { join } from "node:path";
import { UnknownCommand, reasonOf, runCommand } from "./commands.ts";
import type { Engine } from "./engine.ts";

const MAX_BODY = 4096;

/** `frameAncestors` : origines qui peuvent afficher la page dans un cadre (l'appli de ce PC), et aucune autre. */
export function cspFor(frameAncestors: readonly string[] = []): string {
	return [
		"default-src 'none'",
		"script-src 'self'",
		"style-src 'self'",
		"img-src 'self'",
		"connect-src 'self'",
		"base-uri 'none'",
		"form-action 'none'",
		`frame-ancestors ${frameAncestors.length ? frameAncestors.join(" ") : "'none'"}`,
	].join("; ");
}
export const CSP = cspFor();

/** Origines de l'appli tirées de `SC_TELEMETRY_URL` : seulement une adresse de la machine elle-même. */
export function appOrigins(appUrl: string | undefined): string[] {
	if (!appUrl) return [];
	let u: URL;
	try {
		u = new URL(appUrl);
	} catch {
		return [];
	}
	if (u.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(u.hostname) || !/^\d{1,5}$/.test(u.port)) return [];
	return [`http://127.0.0.1:${u.port}`, `http://localhost:${u.port}`];
}

const COMMON = {
	"x-content-type-options": "nosniff",
	"referrer-policy": "no-referrer",
	"cache-control": "no-store",
	"cross-origin-opener-policy": "same-origin",
};

const STATIC: Record<string, [string, string]> = {
	"/": ["index.html", "text/html; charset=utf-8"],
	"/style.css": ["style.css", "text/css; charset=utf-8"],
	"/i18n.js": ["i18n.js", "text/javascript; charset=utf-8"],
	"/calc.js": ["calc.js", "text/javascript; charset=utf-8"],
	"/app.js": ["app.js", "text/javascript; charset=utf-8"],
	"/logo.svg": ["logo.svg", "image/svg+xml"],
	// Icône d'onglet : les navigateurs demandent aussi /favicon.ico ; on sert le même logo (SVG).
	"/favicon.ico": ["logo.svg", "image/svg+xml"],
};

/**
 * Texte de `data.js` : une seule affectation d'un objet JSON. `<`, `>`, `&` et les fins de ligne Unicode sont
 * échappés : le texte venu du wiki ne peut ni sortir de la chaîne ni former une balise.
 */
export function dataScript(engine: Engine): string {
	const d = engine.data;
	const json = JSON.stringify({ rev: engine.rev, source: d.source, error: d.error, appLang: engine.appLang, catalog: d.catalog })
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
	return `"use strict";\nwindow.WINGROCK_DATA = ${json};\n`;
}

export interface UiServer {
	readonly server: Server;
	readonly port: number;
	close(): Promise<void>;
}

export async function startUiServer(engine: Engine, o: { port: number; uiDir: string; frameAncestors?: readonly string[] }): Promise<UiServer> {
	const csp = cspFor(o.frameAncestors);
	const files = new Map(Object.entries(STATIC).map(([path, [file, type]]) => [path, { body: readFileSync(join(o.uiDir, file)), type }]));
	let port = o.port;

	const send = (res: ServerResponse, status: number, body: string | Buffer, type = "application/json; charset=utf-8") => {
		res.writeHead(status, { ...COMMON, "cross-origin-resource-policy": "same-origin", "content-security-policy": csp, "content-type": type, "content-length": Buffer.byteLength(body) }).end(body);
	};

	async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
		if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return send(res, 403, "{}");
		const path = (req.url ?? "/").split("?")[0] ?? "/";
		if (req.method === "GET") {
			const f = files.get(path);
			if (f) return send(res, 200, f.body, f.type);
			if (path === "/data.js") return send(res, 200, dataScript(engine), "text/javascript; charset=utf-8");
			return send(res, 404, "{}");
		}
		if (req.method !== "POST" || path !== "/_sct/cmd") return send(res, 405, "{}");
		const origin = req.headers.origin;
		if (origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) return send(res, 403, "{}");
		if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return send(res, 415, "{}");
		let raw = "";
		for await (const chunk of req) {
			raw += chunk;
			if (raw.length > MAX_BODY) return send(res, 413, "{}");
		}
		let body: { command?: unknown; args?: unknown };
		try {
			const parsed: unknown = JSON.parse(raw);
			if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
			body = parsed;
		} catch {
			return send(res, 400, JSON.stringify({ error: "bad_request" }));
		}
		try {
			send(res, 200, JSON.stringify({ result: await runCommand(engine, body.command, body.args) }));
		} catch (e) {
			if (e instanceof UnknownCommand) return send(res, 400, JSON.stringify({ error: "unknown_command" }));
			send(res, 422, JSON.stringify({ error: "command_failed", reason: reasonOf(e) }));
		}
	}

	const server = createServer((req, res) => {
		handle(req, res).catch(() => {
			if (!res.headersSent) send(res, 500, "{}");
		});
	});
	await new Promise<void>((ok, ko) => {
		server.once("error", ko);
		server.listen(o.port, "127.0.0.1", ok);
	});
	const addr = server.address();
	port = typeof addr === "object" && addr ? addr.port : o.port;
	return { server, port, close: () => new Promise<void>((ok) => server.close(() => ok())) };
}
