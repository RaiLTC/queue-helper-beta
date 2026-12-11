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
const post = (path, text) => fetch(`${LIVE_URL}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: text });

// --- the console (Settings → Debug → Live link): the link's state, and each thing Claude asked for and each thing sent
/** Entries kept, newest first; and how much of an entry's data is kept to show (the rest is cut). */
const LOG_KEEP = 50;
const TEXT_KEEP = 300000;
/**
 * @typedef {{ n: number, at: number, dir: 'asked' | 'sent', kind: string, args?: any, ms?: number, ok?: boolean, error?: string, bytes?: number, saved?: string, text?: string }} LiveEntry
 *   `asked`: a command from Claude (with its result sent back); `sent`: one of your runs sent on its own
 */
/** @type {LiveEntry[]} */
let log = [];
let counter = 0;
/** `state`: off, waiting (the server isn't answering) or connected; `contact`: the last time it answered. */
let status = { state: 'off', contact: 0 };
const listeners = new Set();
const changed = () => { for (const f of listeners) f(); };
/** The console's entries (newest first) and the link's state. */
export const liveLog = () => log;
export const liveStatus = () => status;
/** Calls `f` on every change; returns the stop. */
export const onLive = (f) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const clearLive = () => { log = []; changed(); };
const add = (entry) => { log = [{ n: ++counter, ...entry }, ...log].slice(0, LOG_KEEP); changed(); return log[0].n; };
const update = (n, patch) => { log = log.map((e) => (e.n === n ? { ...e, ...patch } : e)); changed(); };
const setStatus = (state) => { const contact = state === 'connected' ? Date.now() : status.contact; if (state !== status.state || contact - status.contact > 1000) { status = { state, contact }; changed(); } };
const kept = (text) => (text.length > TEXT_KEEP ? `${text.slice(0, TEXT_KEEP)}\n… cut here: ${(text.length / 1e6).toFixed(1)} MB in all` : text);

/** Sends an event (one of your runs, finished); nothing happens when the server isn't there. */
export const liveEvent = (kind, data) => {
	const text = safe({ at: Date.now(), kind, data });
	const n = add({ at: Date.now(), dir: 'sent', kind, bytes: text.length, text: kept(text) });
	const t0 = performance.now();
	// the server says which file it saved it as
	void post('event', text).then(async (r) => update(n, { ok: r.ok, ms: Math.round(performance.now() - t0), saved: r.ok ? (await r.json().catch(() => ({}))).file : undefined, error: r.ok ? undefined : `server answered ${r.status}` }), (e) => update(n, { ok: false, error: String((e && e.message) || e) }));
};

/**
 * Starts asking for commands; returns the stop.
 * @param {{ version: string, handlers: Record<string, (args: any) => Promise<any>>, onState?: (connected: boolean) => void }} o
 */
export function startLive({ version, handlers, onState = () => {} }) {
	let stopped = false;
	setStatus('waiting');
	const loop = async () => {
		while (!stopped) {
			try {
				const res = await fetch(`${LIVE_URL}/command?v=${encodeURIComponent(version)}`, { cache: 'no-store' });
				onState(true);
				setStatus('connected');
				if (res.status === 200) {
					const c = await res.json();
					const run = handlers[c.kind];
					const n = add({ at: Date.now(), dir: 'asked', kind: String(c.kind), args: c.args });
					const t0 = performance.now();
					let out;
					try { out = run ? { id: c.id, kind: c.kind, ok: true, result: await run(c.args || {}) } : { id: c.id, kind: c.kind, ok: false, error: `unknown command: ${c.kind}` }; }
					catch (e) { out = { id: c.id, kind: c.kind, ok: false, error: String((e && e.stack) || e) }; }
					const text = safe(out);
					update(n, { ms: Math.round(performance.now() - t0), ok: out.ok, error: out.error, bytes: text.length, saved: `result-${c.id}.json`, text: kept(text) });
					await post('result', text).then((r) => { if (!r.ok) update(n, { ok: false, error: `couldn't send it back: server answered ${r.status}` }); }, (e) => update(n, { ok: false, error: `couldn't send it back: ${(e && e.message) || e}` }));
					continue;
				}
			} catch (_) { if (!stopped) { onState(false); setStatus('waiting'); } }
			await new Promise((r) => setTimeout(r, POLL_MS));
		}
	};
	void loop();
	return () => { stopped = true; setStatus('off'); };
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
		calib: r.calib && { plays: r.calib.plays, factors: r.calib.factors, n: r.calib.n, ignored: r.calib.ignored, skipped: [r.calib.skippedRates || 0, r.calib.skippedRejected || 0] }, medals: r.medals,
		plays: r.plays.map((p) => ({ src: p.src, map: queue.entries[p.entry].beatmapId, start: Math.round(p.start), end: Math.round(p.end), before: p.before, minutes: p.minutes, bar: p.bar, passed: p.passed, fresh: p.fresh, approx: p.approx, block: p.block, ups: p.ups, xp: SKILLS.reduce((t, sk) => t + gain(p, sk), 0) })),
	};
}
