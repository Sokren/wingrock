// SPDX-License-Identifier: MPL-2.0
// Flux de l'appli (`GET /api/v1/events`, jeton dans l'en-tête), lu pour les commandes de la page (`page.command`),
// les droits qui changent (`access`) et la réponse du joueur à une demande de droit (`rights.answer`).
// Reconnexion avec délai croissant plafonné à 30 s.

export interface PageCommand {
	id: string;
	command: string;
	args: unknown;
}

export interface SseOptions {
	readonly baseUrl: string;
	readonly token: string;
	readonly onCommand: (msg: PageCommand) => void;
	readonly onRefused?: () => void;
	/** Droits changés (envoyé en premier à chaque ouverture du flux) : relire `GET /api/v1/access/me`. */
	readonly onAccess?: () => void;
	/** Réponse du joueur : `{ granted: […], refused: […] }`. */
	readonly onRightsAnswer?: (data: unknown) => void;
}

/** Événements du flux utiles au plugin (les autres sont ignorés). */
export type AppEvent = { kind: "command"; command: PageCommand } | { kind: "access" } | { kind: "rights"; data: unknown };

const ID = /^[0-9a-f]{32}$/;
function isCommand(x: unknown): x is PageCommand {
	if (typeof x !== "object" || x === null) return false;
	const o = x as Record<string, unknown>;
	return typeof o.id === "string" && ID.test(o.id) && typeof o.command === "string";
}

/** Découpe un flux SSE en événements utiles. Exporté pour les tests. */
export function* eventsIn(buffer: { text: string }): Generator<AppEvent> {
	let i: number;
	while ((i = buffer.text.indexOf("\n\n")) >= 0) {
		const block = buffer.text.slice(0, i);
		buffer.text = buffer.text.slice(i + 2);
		let event = "message";
		const data: string[] = [];
		for (const line of block.split(/\r?\n/)) {
			if (line.startsWith("event:")) event = line.slice(6).trim();
			else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
		}
		if (event === "access") {
			yield { kind: "access" };
			continue;
		}
		if ((event !== "page.command" && event !== "rights.answer") || data.length === 0) continue;
		let json: unknown;
		try {
			json = JSON.parse(data.join("\n"));
		} catch {
			continue; // illisible : ignoré
		}
		if (event === "rights.answer") yield { kind: "rights", data: json };
		else if (isCommand(json)) yield { kind: "command", command: json };
	}
}

/** Seulement les commandes de la page bien formées. */
export function* commandsIn(buffer: { text: string }): Generator<PageCommand> {
	for (const e of eventsIn(buffer)) if (e.kind === "command") yield e.command;
}

export class AppStream {
	readonly #o: SseOptions;
	#abort: AbortController | null = null;
	#stopped = false;
	#delay = 1000;

	constructor(o: SseOptions) {
		this.#o = o;
	}

	start(): void {
		void this.#loop();
	}

	stop(): void {
		this.#stopped = true;
		this.#abort?.abort();
	}

	async #loop(): Promise<void> {
		while (!this.#stopped) {
			this.#abort = new AbortController();
			try {
				const r = await fetch(new URL("/api/v1/events", this.#o.baseUrl), {
					headers: { authorization: `Bearer ${this.#o.token}`, accept: "text/event-stream" },
					signal: this.#abort.signal,
				});
				if (r.status === 401 || r.status === 403) {
					this.#o.onRefused?.();
					return;
				}
				if (!r.ok || !r.body) throw new Error(String(r.status));
				this.#delay = 1000;
				const dec = new TextDecoder();
				const buf = { text: "" };
				const reader = r.body.getReader();
				for (;;) {
					const { done, value } = await reader.read();
					if (done) break;
					buf.text += dec.decode(value, { stream: true });
					if (buf.text.length > 4_000_000) throw new Error("événement trop gros");
					for (const e of eventsIn(buf)) {
						if (e.kind === "command") this.#o.onCommand(e.command);
						else if (e.kind === "access") this.#o.onAccess?.();
						else this.#o.onRightsAnswer?.(e.data);
					}
				}
			} catch {
				/* coupure : on réessaie */
			}
			if (this.#stopped) return;
			await new Promise((ok) => setTimeout(ok, this.#delay));
			this.#delay = Math.min(30_000, this.#delay * 2);
		}
	}
}
