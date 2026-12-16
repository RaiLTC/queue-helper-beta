// A scan: reads the character and the queue, runs the forecast, and returns what the Overview shows.
// No DOM: everything here can run in a test.

import { bonusFrom, forecast, getXpSource, initCache, localPlaysOf, mapKey, saveCache, sourceOf } from './forecast.js';
import { MODES } from './modes/index.js';
import { MINDBLOCK, SKILLS, gameRows, geneticsFor, isLnMap, mapNames, num, playlistQueue, queueKey, readQueue, serverProfile, setting } from './game.js';
import { barKnots, barOf, restedFatigue, stageOf } from './rules/fatigue.js';
import { fatigueGenesOf } from './rules/genes.js';
import { SETTINGS } from './settings.js';

/** A scan that can't go on, with a message for the player. */
export class ScanError extends Error {}

/**
 * @typedef {{ done: number, text: 'reading' | 'simulating' | 'waiting', waitSec?: number }} ScanProgress
 * @typedef {{ t: number, bar: number, minutes: number }} Sample
 * @typedef {{ id: string, level: number, xp: number, prestige: number, upgrades: number, overdrive: number, lifetime: number, odPct: number }} SkillLevel
 * @typedef {{ plays: number, ratio: Record<string, number> }} Measured  a map played enough: how its real XP compares, by skill
 * @typedef {{ id: number, name: string, inGame: boolean, strainFrom: 'game' | 'rested' | 'unknown', generation: number, skills: SkillLevel[] }} Character
 * @typedef {{ start: number, end: number, entry: number, beatmapId: number, gains: Record<string, number>, title: string, xp: number, strained: number, lengthMin: number, bar: number, trend: number, passed: boolean }} Play
 * @typedef {{ id: string, total: number, sim: number, same: number, real: number, checked: boolean }} SkillXp
 * @typedef {{ entry: number, beatmapId: number, key: string, title: string, plays: number, minutes: number, xp: number, autoXp: number, skills: Record<string, number>, source: { from: string, n: number } | null }} MapXp
 * @typedef {{ span: number, skills: SkillXp[], maps: MapXp[], perLoop: number, medals: number | null, genetics: { min: number, max: number } | null, mapsPlayed: number, mapsTotal: number }} XpSummary
 * @typedef {{ xp: XpSummary, hours: number, now: Sample & { stage: string }, samples: Sample[], plays: Play[], character: Character, measured: Record<number, Measured>, loop: { plays: number, sec: number }, scannedAt: number, queueKey: string[], knots: number[] }} Forecast
 */

/**
 * What a forecast needs, read once: the character (the game's, or `characterId`), its strain now, the queue, and the
 * simulator's settings. A scan forecasts the queue with it; Suggest forecasts many queues with the same one.
 * @param {{ api: any, hours: number, runs: number, quick?: boolean, characterId?: number, playlistId?: number, onProgress: (p: ScanProgress) => void }} o
 */
/** The longest queue (one pass, in hours) a scan reads. */
export const MAX_QUEUE_HOURS = 3;

export async function prepareScan({ api, hours, runs, quick = false, characterId = 0, playlistId = 0, onProgress }) {
	if (!api || typeof api.simulate !== 'function') throw new ScanError('noSimulator');
	onProgress({ done: 0, text: 'reading' });
	await initCache();

	let me = null;
	// the API answers for the mode picked in game unless told: the forecast is 4K's, so it asks for 4K
	try { me = await api.me({ ruleset: MODES['4k'].id }); } catch { me = null; }
	if (!me) throw new ScanError('noCharacter');
	const gameId = num(me.character_id), id = characterId || gameId;
	const rows = await gameRows('SELECT * FROM character WHERE id = ? LIMIT 1', [id]);
	if (rows === null) throw new ScanError('noDatabase');
	const row = rows[0];
	if (!row) throw new ScanError('noCharacter');
	// the rates you can play come from your Speed upgrades and prestige: the server's (as 7K Score Tracker reads them),
	// since this computer's copy can lag behind a prestige (which resets the upgrades, and their rates with them)
	const speed = id === gameId && me.skills && me.skills.speed;
	if (speed && typeof speed.upgrades === 'number') { row.speedUpgrades = num(speed.upgrades); row.speedPrestige = num(speed.prestige); }

	// the game's own character plays the dock's queue; another one, the playlist picked for it (the game hands add-ons
	// only the queue of the character it plays)
	const other = id !== gameId;
	const queue = other ? (playlistId ? await playlistQueue(playlistId) : undefined) : readQueue();
	if (!queue) throw new ScanError(other ? 'pickPlaylist' : 'noQueue');
	if (!queue.entries.length) throw new ScanError('emptyQueue');
	// a queue longer than MAX_QUEUE_HOURS a pass (a long playlist picked by mistake) is not read: every map in it is
	// looked up and calibrated, which takes far too long
	const passSec = queue.entries.reduce((t, e) => t + num(e.lengthSec) * Math.max(1, num(e.repeat)), 0) / (num(setting('rate', 1)) || 1);
	if (passSec > MAX_QUEUE_HOURS * 3600) throw new ScanError('queueTooLong');

	const geneSource = await geneticsFor(row);
	const genes = fatigueGenesOf(geneSource.genetics);
	const gear = num(row.staminaUpgrades);
	const knots = barKnots(gear, genes);
	// strain now: the game's API knows it for the character it's on (remembered, for when another is picked). Another
	// character has rested since it was last seen here, by the game's rest rule; one never seen starts Cold
	let startMinutes, strainFrom;
	if (id === gameId) {
		startMinutes = num(me.fatigue && me.fatigue.minutes);
		rememberStrain(id, startMinutes);
		strainFrom = 'game';
	} else {
		const seen = strainSeen(id);
		startMinutes = seen ? restedFatigue(seen, Date.now(), genes, gear) : 0;
		strainFrom = seen ? 'rested' : 'unknown';
	}
	// the bar now: the server's for the character the game is on (read fresh: it moves), else from the strain minutes
	const server = id === gameId && !row.local ? await serverProfile(id, 0) : null;
	const nowBar = server && server.bar !== undefined ? server.bar : barOf(startMinutes, knots);
	const mods = setting('mods', []);

	const ctx = {
		api, row, genes, geneSource, gear, startMinutes, nowBar, hours,
		runs: runs || SETTINGS.runsPerPlay,
		quick,
		delaySec: Math.max(0, num(setting('autopilotDelay', 30))),
		rate: num(setting('rate', 1)) || 1,
		mods: Array.isArray(mods) ? mods : [],
		onRetry: (_n, _of, pauseMs) => onProgress({ done: 0, text: 'waiting', waitSec: Math.round(pauseMs / 1000) }),
	};
	return { api, me, row, queue, ctx, id, gameId, startMinutes, strainFrom, knots, nowBar };
}

/**
 * Forecasts the queue the game is playing.
 * @param {{ api: any, hours: number, runs: number, quick?: boolean, characterId?: number, playlistId?: number, signal: AbortSignal, onProgress: (p: ScanProgress) => void }} options
 * @returns {Promise<Forecast>}
 */
export async function runScan({ api, hours, runs, quick = false, characterId = 0, playlistId = 0, signal, onProgress }) {
	const { me, row, queue, ctx, id, gameId, startMinutes, strainFrom, knots, nowBar } = await prepareScan({ api, hours, runs, quick, characterId, playlistId, onProgress });
	const endSec = hours * 3600;
	let result;
	try {
		// a scan samples each map per strain zone past the warm-up (forecast.js ZONE_SAMPLES); Suggest and Jam don't
		result = await forecast(queue, { ...ctx, zoneSamples: true }, (p) => {
			if (p.t !== undefined) onProgress({ done: Math.min(1, p.t / endSec), text: 'simulating' });
		}, signal);
	} finally {
		saveCache();
	}

	const gainOf = await gainsOf(result, queue);
	const xpOf = (p) => SKILLS.reduce((sum, sk) => sum + gainOf(p, sk), 0);

	const local = await localPlaysOf(row, queue, ctx.rate, SETTINGS.localPlays, ctx.mods);
	const xp = await xpSummary(result, queue, gainOf, local, await gainsOf(result, queue, { manual: false }));

	// maps played enough (MEASURED_PLAYS times in the last 24 hours, at the queue's rate and mods): how their real XP
	// compares with the forecast's, skill by skill. The Levels page uses it in place of the simulator for those maps.
	// Speed Jam and Memory follow each map's Tries, so past plays say nothing about them: they stay the simulator's
	/** @type {Record<number, Measured>} */
	const measured = {};
	for (const id of new Set(queue.entries.map((e) => e.beatmapId))) {
		const real = local.filter((d) => d.beatmapId === id);
		const mine = result.plays.filter((p) => queue.entries[p.entry].beatmapId === id);
		if (real.length < MEASURED_PLAYS || !mine.length) continue;
		const ratio = {};
		for (const sk of SKILLS) {
			if (NO_LOCAL.has(sk)) continue;
			const sim = mine.reduce((t, p) => t + gainOf(p, sk), 0) / mine.length;
			const got = real.reduce((t, d) => t + num(d.real[sk]), 0) / real.length;
			// far off means something else changed (a level-up, a new upgrade): those stay the simulator's
			if (sim > 0 && got > 0) { const r = got / sim; if (r > 0.33 && r < 3) ratio[sk] = r; }
		}
		measured[id] = { plays: real.length, ratio };
	}

	return {
		xp,
		hours,
		now: { t: 0, minutes: startMinutes, bar: nowBar, stage: stageOf(nowBar) },
		samples: result.samples,
		plays: result.plays.map((p) => ({
			start: p.start,
			end: p.end,
			// the XP each skill gets from the play, bonuses in (the Levels page adds them up)
			gains: Object.fromEntries(SKILLS.map((sk) => [sk, gainOf(p, sk)]).filter(([, v]) => v > 0)),
			// the map's place in the queue (0-based)
			entry: p.entry,
			beatmapId: queue.entries[p.entry].beatmapId,
			title: queue.entries[p.entry].title,
			xp: xpOf(p),
			strained: p.strained,
			lengthMin: p.lengthMin,
			bar: p.bar,
			trend: p.trend,
			passed: p.passed,
		})),
		// where the character is now: each skill's level and the XP into it, its prestige, upgrades and lifetime XP
		character: {
			id, name: String(row.name ?? ''), inGame: id === gameId, strainFrom,
			generation: num(row.generation) || 1,
			skills: SKILLS.map((id) => ({
				id, level: Math.floor(num(row[id])), xp: num(row[`${id}XP`]), prestige: num(row[`${id}Prestige`]),
				upgrades: num(row[`${id}Upgrades`]), overdrive: num(row[`${id}Overdrive`]), lifetime: num(row[`${id}LifetimeXp`]),
				// the overdrive gene: each upgrade bought adds this much more overdrive (the routes need it)
				odPct: result.genetics[id] ? 5 * num(result.genetics[id].odGene) * num(result.genetics[id].strength) : 0,
			})),
		},
		measured,
		loop: { plays: result.loopPlays, sec: result.loopSec },
		scannedAt: Date.now(),
		queueKey: queueKey(queue.entries),
		// the bar's turning points in minutes of strain: 0, Peak's start and end, the XP Penalty, the cap
		knots: result.knots,
	};
}

/** Speed Jam and Memory rise and fall with a map's Tries, so an average of past plays says nothing about the next. */
/**
 * Each play's XP for a skill as the server counts it: the simulator's, with mindblock, then what the real plays gave
 * over it (or the medals), genetics, and LN Specialist on LN maps (which maps are LN comes from the game's catalog).
 * @returns {Promise<(p: any, sk: string) => number>}
 */
export async function gainsOf(result, queue, { manual = true } = {}) {
	const bonusOf = (sk, id) => bonusFrom(result.medals, result.calib, sk, id)
		* (result.genetics[sk] ? result.genetics[sk].total : 1);
	await mapNames();
	const lnBonus = (p, sk) => {
		const g = result.genetics[sk];
		if (!g || !num(g.lnMaps) || !isLnMap(queue.entries[p.entry].beatmapId)) return 1;
		return (num(g.total) + num(g.lnMaps)) / Math.max(1e-9, num(g.total));
	};
	const auto = (p, sk) => num(p.xp[sk]) * (MINDBLOCK.has(sk) ? num(p.block ?? 1) : 1) * bonusOf(sk, queue.entries[p.entry].beatmapId) * lnBonus(p, sk);
	// Manual Input: a map's typed XP a play, shared out as the play's own skills are (a failed play still earns nothing)
	const typed = getXpSource();
	if (!manual || typed.mode !== 'manual') return auto;
	const scale = new Map();
	return (p, sk) => {
		const want = num(typed.manual[mapKey(queue.entries[p.entry])]);
		if (!(want > 0) || p.passed === false) return auto(p, sk);
		let k = scale.get(p);
		if (k === undefined) { const all = SKILLS.reduce((t, s) => t + auto(p, s), 0); k = all > 0 ? want / all : 1; scale.set(p, k); }
		return auto(p, sk) * k;
	};
}

const NO_LOCAL = new Set(['speedjam', 'memory']);
/** How many real plays of a map (last 24 hours) before the Levels page trusts them over the simulator. */
const MEASURED_PLAYS = 3;

/**
 * The XP page's numbers: each skill's XP over the forecast (with the bonuses, and the simulator's own before them),
 * per loop, the bonuses, and a check against the player's real plays of the same maps (last 24 hours).
 * @returns {XpSummary}
 */
async function xpSummary(result, queue, gainOf, local, autoOf) {
	const span = Math.max(1, result.samples[result.samples.length - 1].t);
	const realAvg = {};
	for (const d of local) {
		const a = realAvg[d.beatmapId] || (realAvg[d.beatmapId] = { n: 0, xp: {} });
		a.n++;
		for (const sk of SKILLS) a.xp[sk] = (a.xp[sk] || 0) + num(d.real[sk]);
	}
	const skills = SKILLS.map((id) => {
		let total = 0, sim = 0, same = 0, real = 0;
		for (const p of result.plays) {
			const gain = gainOf(p, id);
			total += gain;
			sim += num(p.xp[id]);
			const a = realAvg[queue.entries[p.entry].beatmapId];
			if (a && !NO_LOCAL.has(id)) { same += gain; real += a.xp[id] / a.n; }
		}
		return { id, total, sim, same, real, checked: !NO_LOCAL.has(id) };
	}).filter((s) => s.total > 0 || s.sim > 0 || s.real > 0);

	// each queue map's share of it: its plays in the look-ahead, how long they take (the map's length at its rate)
	// and the XP they give, per skill. A map queued twice (at two rates, say) counts as two
	/** @type {Map<number, MapXp>} */
	const byEntry = new Map();
	for (const p of result.plays) {
		const e = queue.entries[p.entry];
		let m = byEntry.get(p.entry);
		if (!m) byEntry.set(p.entry, m = { entry: p.entry, beatmapId: e.beatmapId, key: mapKey(e), title: e.title, plays: 0, minutes: 0, xp: 0, autoXp: 0, skills: {}, source: sourceOf(result.calib, e.beatmapId) });
		m.plays++;
		m.minutes += num(p.lengthMin);
		for (const sk of SKILLS) {
			m.autoXp += autoOf(p, sk);
			const gain = gainOf(p, sk);
			if (!gain) continue;
			m.skills[sk] = (m.skills[sk] || 0) + gain;
			m.xp += gain;
		}
	}

	const loopPlays = result.plays.slice(result.loopStart, result.loopStart + result.loopPlays);
	const geneBonus = SKILLS.map((sk) => (result.genetics[sk] ? result.genetics[sk].total : 1)).filter((g) => g > 1);
	const maps = [...new Set(queue.entries.map((e) => e.beatmapId))];
	return {
		span,
		skills,
		maps: [...byEntry.values()],
		perLoop: result.loopSec ? loopPlays.reduce((t, p) => t + SKILLS.reduce((s, sk) => s + gainOf(p, sk), 0), 0) : 0,
		medals: result.medals.ok ? result.medals.multiplier : null,
		genetics: geneBonus.length ? { min: Math.min(...geneBonus), max: Math.max(...geneBonus) } : null,
		mapsPlayed: maps.filter((id) => realAvg[id]).length,
		mapsTotal: maps.length,
	};
}

/**
 * Where the bar is at `t` seconds, between the samples around it.
 * @param {Sample[]} samples
 * @param {number} t
 * @returns {Sample}
 */
export const sampleAt = (samples, t) => {
	const i = samples.findIndex((s) => s.t >= t);
	if (i < 0) return samples[samples.length - 1];
	if (i === 0) return samples[0];
	const a = samples[i - 1], b = samples[i], f = (t - a.t) / Math.max(1, b.t - a.t);
	return { t, bar: a.bar + (b.bar - a.bar) * f, minutes: a.minutes + (b.minutes - a.minutes) * f };
};

/**
 * The first time (seconds) the bar meets `test`, after now, or undefined.
 * @param {Sample[]} samples
 * @param {(bar: number) => boolean} test
 * @returns {number | undefined}
 */
export const firstTime = (samples, test) => {
	const s = samples.find((x, i) => i > 0 && test(x.bar));
	return s ? s.t : undefined;
};

// ---- each character's strain, as last seen ----

const STRAIN_KEY = 'queue-helper:strain';
/** @returns {Record<string, { minutes: number, at: number }>} */
const strains = () => { try { return JSON.parse(localStorage.getItem(STRAIN_KEY) || '{}') || {}; } catch { return {}; } };
/** Notes a character's strain now (the game's character, on each scan), for when another character is picked. */
const rememberStrain = (id, minutes) => {
	try { localStorage.setItem(STRAIN_KEY, JSON.stringify({ ...strains(), [id]: { minutes, at: Date.now() } })); } catch { /* no storage: no memory */ }
};
/** A character's strain when it was last seen, or undefined. */
const strainSeen = (id) => strains()[id];
