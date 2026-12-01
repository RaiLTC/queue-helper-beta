// Debug (Settings, unlocked by clicking the version 5 times): keeping every simulator answer and the game server's
// answers, and exporting them with the character's tables, the queue, the map catalog, the add-on's stored answers
// and the official sim's plays near the character's levels, as one file. The preview (qh-preview, ?data=file.json)
// plays it back: the real data, without the game.

import { API_URL, fetchT, gameRows, num, readQueue } from './game.js';
import { initCache, loadCache, officialNear } from './forecast.js';

/** Whether answers are being kept (Settings → Debug → Keep every simulation). */
export const debugState = { on: false };
const DB = 'queue-helper-debug';
let sims = null, api = null, dirty = false, timer = 0;
const open = () => new Promise((ok, no) => { const q = indexedDB.open(DB, 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const read = async (db, key, empty) => new Promise((ok) => { const q = db.transaction('kv', 'readonly').objectStore('kv').get(key); q.onsuccess = () => ok(q.result ?? empty); q.onerror = () => ok(empty); });
let loading = null;
const load = () => loading || (loading = (async () => {
	try { const db = await open(); sims = await read(db, 'sims', []); api = await read(db, 'api', {}); db.close(); } catch (_) { sims = []; api = {}; }
})());
const write = async () => {
	timer = 0;
	if (!dirty) return;
	dirty = false;
	try { const db = await open(); const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(sims, 'sims'); tx.objectStore('kv').put(api, 'api'); tx.oncomplete = () => db.close(); } catch (_) {}
};
const later = () => { dirty = true; if (!timer) timer = setTimeout(() => void write(), 30000); };

/** Turns keeping on or off. */
export const setDebug = (on) => { debugState.on = !!on; if (on) void load(); };
/** Keeps a simulator request and its answer. */
export const recordSim = (request, answer) => {
	if (!debugState.on) return;
	void load().then(() => { sims.push({ at: Date.now(), request, answer }); later(); });
};
/** Keeps a game server answer (medals, genetics, Tries), by its address. */
export const recordApi = (url, body) => {
	if (!debugState.on || !String(url).startsWith(API_URL)) return;
	void load().then(() => { api[url] = body; later(); });
};
/** Stores what's kept now (the add-on is closing). */
export const flushDebug = () => { if (timer) { clearTimeout(timer); void write(); } };
/** How many simulator answers are kept. */
export const keptCount = async () => { await load(); return sims.length; };
/** Forgets everything kept. */
export const clearKept = async () => { await load(); sims = []; api = {}; dirty = true; await write(); };

const SKILLS11 = ['accuracy', 'speed', 'stamina', 'jackspeed', 'coordination', 'release', 'reading', 'consistency', 'concentration', 'speedjam', 'memory'];
/** Every row of `sql`, or none. */
const rows = async (sql, params = []) => { try { return (await gameRows(sql, params)) || []; } catch (_) { return []; } };

/** What each export holds: General (the character, playlists, queue, map list, server answers, game settings), Plays
 *  (the plays and their XP), Kept simulations, and Stored answers (the add-on's own and the official sim's). */
export const EXPORTS = ['general', 'plays', 'sims', 'answers'];

/** Saves one part as a .json file (to the Downloads folder): queue-helper-<part>-<time>.json. Returns its name and size. */
export async function exportDebug(gameApi, part) {
	await load();
	await write();
	const me = await gameApi.me({ ruleset: 'mania4k' }).catch(() => null);
	const id = num(me && me.character_id);
	const tablesOf = async (names) => {
		const tables = {};
		for (const [name, sql, params] of names) tables[name] = await rows(sql, params);
		// each table's layout, so the preview builds the same tables
		const schema = Object.fromEntries((await rows("SELECT name, sql FROM sqlite_master WHERE type = 'table'")).filter((t) => t.name in tables).map((t) => [t.name, t.sql]));
		return { tables, schema };
	};
	const head = { kind: 'queue-helper-debug', part, version: 2, at: Date.now() };
	let data;
	if (part === 'general') {
		// the medals (the add-on asks at most every 10 minutes, so they may not have been kept)
		try { const res = await fetchT(`${API_URL}/v1/characters/${id}/medals`); if (res.ok) api[`${API_URL}/v1/characters/${id}/medals`] = await res.json(); } catch (_) {}
		let catalog = null;
		try { const res = await fetchT(`${API_URL}/v1/beatmap/catalog`, {}, 30000); if (res.ok) catalog = await res.json(); } catch (_) {}
		// the game's own settings the add-on reads (speed, mods, the delay between plays)
		const game = Object.fromEntries(['rate', 'mods', 'autopilotDelay'].map((k) => [k, localStorage.getItem(k)]));
		data = { ...head, me, game, queue: readQueue(), ...await tablesOf([['character', 'SELECT * FROM character'], ['playlist', 'SELECT * FROM playlist'], ['playlist_entry', 'SELECT * FROM playlist_entry']]), catalog, api };
	} else if (part === 'plays') {
		data = { ...head, ...await tablesOf([['score', 'SELECT * FROM score WHERE characterId = ?', [id]], ['score_xp', 'SELECT * FROM score_xp WHERE characterId = ?', [id]], ['memory_fail', 'SELECT * FROM memory_fail WHERE characterId = ?', [id]]]) };
	} else if (part === 'sims') {
		data = { ...head, sims };
	} else {
		// the stored answers live in IndexedDB, read at the first scan: read them now if no scan has
		await initCache();
		const row = (await rows('SELECT * FROM character WHERE id = ?', [id]))[0];
		const skills = row ? Object.fromEntries(SKILLS11.map((s) => [s, { level: Math.floor(num(row[s])), xp: num(row[`${s}XP`]), lifetime_xp: num(row[`${s}LifetimeXp`]), prestige: num(row[`${s}Prestige`]), upgrades: num(row[`${s}Upgrades`]) }])) : null;
		const official = skills ? await officialNear(skills, num(row.generation) || 1).catch(() => []) : [];
		data = { ...head, cache: [...loadCache().entries()], official };
	}
	const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
	return save(`queue-helper-${part}-${stamp}.json`, data);
}

/** Saves `data` as an indented .json file `name` (to the Downloads folder). */
const save = (name, data) => {
	// indented, so it can be read as well
	const text = JSON.stringify(data, null, 2);
	const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
	const a = document.createElement('a');
	a.href = url; a.download = name;
	document.body.appendChild(a); a.click(); a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60000);
	return { name, bytes: text.length };
};
