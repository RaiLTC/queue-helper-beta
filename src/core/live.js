// Live link (the beta only, Debug → Live link): the add-on posts its Scan and Suggest runs to Claude's local server
// (qh-preview/server.mjs, on this computer only), and runs the tests it asks for: a scan, a Suggest with given
// settings, a forecast of a given queue. Nothing in the game is changed by it: no queue, playlist or upgrade.

import { forecast, saveCache } from './forecast.js';
import { SKILLS } from './game.js';
import { gainsOf, prepareScan } from './scan.js';

export const LIVE_URL = 'http://127.0.0.1:8813/live';
/** How often the add-on asks for a command while the link is on. */
const POLL_MS = 2000;

/** JSON that survives functions and Infinity (a forecast holds both). */
const safe = (v) => JSON.stringify(v, (_, x) => (typeof x === 'function' ? undefined : x === Infinity ? 'Infinity' : x === -Infinity ? '-Infinity' : x));
const post = (path, value) => fetch(`${LIVE_URL}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: safe(value) });

/** Sends an event (a run that finished); nothing happens when the server isn't there. */
export const liveEvent = (kind, data) => { void post('event', { at: Date.now(), kind, data }).catch(() => {}); };

/**
 * Starts asking for commands; returns the stop.
 * @param {{ version: string, handlers: Record<string, (args: any) => Promise<any>>, onState?: (connected: boolean) => void }} o
 */
export function startLive({ version, handlers, onState = () => {} }) {
	let stopped = false;
	const loop = async () => {
		while (!stopped) {
			try {
				const res = await fetch(`${LIVE_URL}/command?v=${encodeURIComponent(version)}`, { cache: 'no-store' });
				onState(true);
				if (res.status === 200) {
					const c = await res.json();
					const run = handlers[c.kind];
					let out;
					try { out = run ? { id: c.id, kind: c.kind, ok: true, result: await run(c.args || {}) } : { id: c.id, kind: c.kind, ok: false, error: `unknown command: ${c.kind}` }; }
					catch (e) { out = { id: c.id, kind: c.kind, ok: false, error: String((e && e.stack) || e) }; }
					await post('result', out).catch(() => {});
					continue;
				}
			} catch (_) { onState(false); }
			await new Promise((r) => setTimeout(r, POLL_MS));
		}
	};
	void loop();
	return () => { stopped = true; };
}

/**
 * A forecast of `entries` (none: the game's queue) from the strain now, as a scan makes it, without changing anything.
 * @param {{ api: any, hours: number, runs: number, characterId?: number, playlistId?: number, entries?: any[], zoneSamples?: boolean | number }} o
 */
export async function forecastOf({ api, hours, runs, characterId = 0, playlistId = 0, entries, zoneSamples = true }) {
	const prep = await prepareScan({ api, hours, runs, quick: false, characterId, playlistId, onProgress: () => {} });
	const queue = Array.isArray(entries) ? { ...prep.queue, entries } : prep.queue;
	const t0 = performance.now();
	const r = await forecast(queue, { ...prep.ctx, zoneSamples }, () => {}, new AbortController().signal);
	saveCache();
	const gain = await gainsOf(r, queue);
	const bySkill = Object.fromEntries(SKILLS.map((sk) => [sk, r.plays.reduce((t, p) => t + gain(p, sk), 0)]));
	return {
		entries: queue.entries, hours, ms: Math.round(performance.now() - t0), nowBar: prep.nowBar, startMinutes: prep.startMinutes, knots: prep.knots,
		xp: Object.values(bySkill).reduce((t, v) => t + v, 0), bySkill, counts: r.counts(), timing: r.timing,
		plays: r.plays.map((p) => ({ map: queue.entries[p.entry].beatmapId, start: Math.round(p.start), end: Math.round(p.end), before: p.before, minutes: p.minutes, bar: p.bar, passed: p.passed, fresh: p.fresh, approx: p.approx, block: p.block, ups: p.ups, xp: SKILLS.reduce((t, sk) => t + gain(p, sk), 0) })),
	};
}
