// Suggest: builds a better queue, step by step (STEPS). It ranks maps by their XP a second with the cooldown they
// force counted in ("paired": a heater's minute also pays for the cooler minutes that bring the strain back), picks
// coolers (the most XP while cooling, or the fastest cooldown), builds a queue from the best, starts it the way the
// strain now needs (heaters first when Cold, coolers first past Peak), tries every repeat count for every map, then
// the order, and checks the winner with real simulator answers. The judge is always the whole forecast: the XP the
// queue gives over the look-ahead, strain and all (the simulator's XP already has the fatigue cut in it).
//
// Modes: Playlist holds the zone the strain is in now (Steady: for good, each loop ending no higher than it started;
// Steady within the look-ahead: till it ends), then the most XP. Cooldown / Warm-up go into Peak (Max Cooldown / Max
// Warm-up: soonest, then the XP on the way; Max XP: within the look-ahead, then the most XP). Deadweight keeps to the
// queue's own maps and order: it only drops the ones giving least and finds each one's repeats (Max XP: the most XP;
// Steady / Steady within: holding the zone too, as Playlist does).
//
// Speed: the search forecasts with stored answers where it has them (quick mode borrows the nearest one), and only
// the last step asks the simulator for every play.

import { SKILLS, allowedRate, historyMaps, libraryMaps, num, queueKey, rateAllowed } from './game.js';
import { forecast, knownMaps, officialLibraryFor, ownerOf, saveCache, sharedPlaysFor } from './forecast.js';
import { gainsOf, prepareScan } from './scan.js';
import { BAR_ZONES, stageOf } from './rules/fatigue.js';

/** The steps, in order, as the progress bar shows them. */
export const STEPS = ['read', 'now', 'rank', 'coolers', 'build', 'repeats', 'order', 'exact'];
/** The goal that stands for the skills your queue trains now, and the share of its XP a skill needs to count. */
export const CURRENT = 'current';
const CURRENT_SHARE = 0.05;
/** Repeats tried for each map: 0 (dropped) up to this. */
const MAX_REPEAT = 4;
/** Top performers taken from the whole map catalog (split between the goals). */
const LIBRARY_MAPS = 30;
/** Playlists confirmed with exact answers at the end (the winner and the best from other starts). */
const FINALISTS = 3;
/** Balanced: a skill is measured against your queue's XP in it, or this share of its best map's over the look-ahead
 *  when that's more (a skill your queue hardly trains would otherwise look like a huge gain from any XP at all). */
const NEW_SKILL_BAR = 0.2;
/** Balanced: a skill's growth counts in full up to this (×2 your queue's; Suggest's setting, 0 off), and GROWTH_PAST as much past it. */
const GROWTH_KNEE = 2;
const GROWTH_PAST = 0.1;
/** Maps in a built queue besides its coolers. */
const BUILD_MAPS = 4;
/** Playlist and New playlist: the size of a playlist the price sweep fills (as the official sim's). */
const SWEEP_SIZE = 8;
/** The prices the sweep tries on a minute of drift, in seconds of the loop's XP: positive to bring cooling maps in,
 *  negative heating ones (the official sim's, every other one). */
const PRICES = [0, ...Array.from({ length: 25 }, (_, i) => 2 ** (i / 2 - 4)).flatMap((p) => [p, -p])];
/** Passes over the repeats (each map's best count changes the strain the others play at). */
const REPEAT_PASSES = 3;
/** Playlist leaving its zone: the best ranked maps tried in place of each map, or added; and how many passes. */
const FIX_MAPS = 25;
const FIX_PASSES = 3;
/** Still leaving it after those: the best heating and the best cooling maps tried (by paired XP), each this many. */
const FIX_MOVERS = 15;
/** Playlist and Deadweight's Steady ones: the share of your queue's XP a queue must keep to count as holding. */
const KEEP_XP = 0.7;
/** Steady checks the strain this much further than the look-ahead (1.25: a quarter further). */
const STEADY_PAST = 1.25;
/** Steady: a drift that leaves the zone within this many hours counts against it; and how close to a zone's edge
 *  counts as out (the bar, 0 to 1). */
const STEADY_HOURS = 24;
const EDGE = 0.02;
/** Each zone's bar range (rules/fatigue.js stageOf). */
const ZONE_EDGES = { cold: [0, BAR_ZONES[0] / 2], warming: [BAR_ZONES[0] / 2, BAR_ZONES[0]], peak: [BAR_ZONES[0], BAR_ZONES[1]], pushing: [BAR_ZONES[1], BAR_ZONES[2]], fatigued: [BAR_ZONES[2], 1] };

/**
 * @typedef {{ beatmapId: number, title: string, lockedRate?: number, lockedMods?: string[], repeat: number, lengthSec?: number }} Entry
 * @typedef {{ entry: Entry, rate: number, perSec?: Record<string, number>, heat: number, sec: number, paired: number, role: 'heater' | 'steady' | 'cooler', from: 'queue' | 'history' | 'library' }} Ranked
 * @typedef {{ entries: Entry[], score: number, xp: number, samples: any[], peakAt: number, xpToPeak: number, held: boolean, leaveAt: number, tier: number, val: number, bySkill: Record<string, number> }} Tried
 *   `score`: the goal's XP over the look-ahead; `peakAt`: seconds until the strain is in Peak (0: it is, Infinity: never
 *   in the look-ahead); `xpToPeak`: the goal's XP till then; `held`: Playlist kept the zone it started in. A queue beats
 *   another by `tier` (what the mode must have), then by `val` (the XP it then wants)
 * @typedef {{ hours: number, knots: number[], now: { t: number, minutes: number, bar: number, stage: string } }} StrainSetup  what the gauge and graph need
 * @typedef {{ base: Tried, best: Tried, ranked: Ranked[], coolers: Ranked[], row: any, tried: number, strain: StrainSetup, zone: string, holds: boolean, label: string, counted: string[], fresh: boolean }} Suggestion
 *   `holds`: the mode holds the zone the strain started in (`held` then says if it did); `label`: the playlist the queue
 *   plays (Override playlist writes to it); `counted`: the skills the goal
 *   counted (none: all; Current worked out)
 */

/**
 * Finds a better queue.
 * @param {{ api: any, hours: number, runs: number, characterId?: number, playlistId?: number, goals: string[], mode: 'best' | 'new' | 'cool' | 'heat' | 'dead',
 *   sub: 'steady' | 'within' | 'xp' | 'max', knee?: number, signal: AbortSignal, onStep: (s: { step: number, frac: number, text?: string }) => void }} o
 *   `goals`: the skills whose XP counts (none: all XP; CURRENT: the ones your queue trains now). `mode`: 'best' (Playlist), 'new' (New playlist: built from nothing for the goal), 'cool' or 'heat' (into Peak from
 *   above / below), 'dead' (Deadweight). `sub`: the mode's Mode ('steady' / 'within' for Playlist, 'xp' / 'max' for
 *   Cooldown and Warm-up, 'xp' / 'steady' / 'within' for Deadweight and New playlist)
 * @returns {Promise<Suggestion>}
 */
export async function runSuggest({ api, hours, runs, characterId = 0, playlistId = 0, goals, mode = 'best', sub = mode === 'best' ? 'steady' : 'max', knee = GROWTH_KNEE, signal, onStep }) {
	// within a step the bar only moves forward: some steps run several rounds (Repeats: each start, the fixes), each
	// counting from 0
	let atStep = -1, atFrac = 0;
	const at = (step, frac = 0, text) => {
		if (step !== atStep) { atStep = step; atFrac = 0; }
		atFrac = Math.max(atFrac, frac);
		onStep({ step, frac: atFrac, text });
	};
	const stop = () => { if (signal.aborted) throw new DOMException('stopped', 'AbortError'); };

	// 1. read: the character, its strain, the queue, the simulator's settings
	at(0);
	const prep = await prepareScan({ api, hours, runs, quick: true, characterId, playlistId, onProgress: () => {} });
	const { row, queue, ctx } = prep;
	stop();

	// 2. now: the queue as it is, the number to beat
	at(1);
	const baseRaw = await forecast(queue, { ...ctx, quick: true }, () => {}, signal);
	const reuse = { memoryLocal: baseRaw.memoryLocal, memory: baseRaw.memory, triesFrom: baseRaw.triesFrom, calib: baseRaw.calib, medals: baseRaw.medals, recent: baseRaw.recentPlays };
	// the Current goal: the skills your queue trains now (each giving at least CURRENT_SHARE of its XP)
	if (goals.includes(CURRENT)) {
		const gain = await gainsOf(baseRaw, queue);
		const bySkill = Object.fromEntries(SKILLS.map((sk) => [sk, baseRaw.plays.reduce((t, p) => t + gain(p, sk), 0)]));
		const total = Object.values(bySkill).reduce((t, v) => t + v, 0);
		goals = SKILLS.filter((sk) => total > 0 && bySkill[sk] >= total * CURRENT_SHARE);
	}
	// Deadweight counts all XP: it weighs the queue's own maps, whatever the goal
	const worth = (sk) => (mode === 'dead' || !goals.length || goals.includes(sk) ? 1 : 0);
	// several skills picked: balanced. Each skill's XP counts as a share of your queue's in it (set once the maps are
	// ranked), so a skill with small numbers isn't drowned out; the shares then combine as a geometric mean (evaluate)
	const balanced = mode !== 'dead' && goals.length > 1;
	/** @type {Record<string, number>} */
	const weight = {};
	/** Balanced: what a skill's growth (its XP over your queue's) is worth, as a log: in full up to GROWTH_KNEE, a tenth
	 *  past it; a drop in full. So one skill's ×20 can't pay for the others falling: XP on all of them comes first */
	const growth = (r) => (!knee || r <= knee ? Math.log(r) : Math.log(knee) + GROWTH_PAST * Math.log(r / knee));
	/** @type {Record<string, number> | null} Playlist, balanced: each picked skill's shares in your queue, the least it may keep */
	let keepSkills = null;
	// Playlist (and Deadweight's and New playlist's Steady ones) hold the zone the strain is in now
	const zone = stageOf(prep.nowBar);
	const holds = mode === 'best' || ((mode === 'dead' || mode === 'new') && sub !== 'xp');
	// New playlist: built from nothing; your queue is a start too (so it never holds worse than yours)
	const fresh = mode === 'new';
	let tried = 0;
	// the XP a holding queue must keep (set once your queue's is known)
	let floor = 0;
	/** A queue's forecast and score: the goal's XP over the look-ahead. */
	const evaluate = async (entries, { exact = false, span = hours } = {}) => {
		stop();
		const q = { ...queue, entries };
		// Steady also looks STEADY_PAST further than the look-ahead: a drift that only shows after it still counts
		const past = holds && sub === 'steady' ? STEADY_PAST : 1;
		const r = await forecast(q, { ...ctx, hours: span * past, quick: !exact, reuse }, () => {}, signal);
		const shown = r.samples.filter((x) => x.t <= span * 3600);
		const gain = await gainsOf(r, q);
		let score = 0, xp = 0, xpToPeak = 0;
		/** @type {Record<string, number>} balanced: each picked skill's XP in shares of its potential */
		const shares = {};
		// when the strain is first in Peak: now, after some play, or never in the look-ahead
		const inPeak = (b) => b >= BAR_ZONES[0] && b < BAR_ZONES[1];
		const hit = r.samples.find((x) => inPeak(x.bar));
		const peakAt = hit ? hit.t : Infinity;
		/** @type {Record<string, number>} each skill's XP over the look-ahead, goal or not (the XP breakdown) */
		const bySkill = Object.fromEntries(SKILLS.map((sk) => [sk, 0]));
		// the XP is the look-ahead's only
		for (const p of r.plays) for (const sk of SKILLS) {
			if (p.end > span * 3600) break;
			const g = gain(p, sk) * worth(sk);
			xp += gain(p, sk); score += g; bySkill[sk] += gain(p, sk); if (balanced && g) shares[sk] = (shares[sk] ?? 0) + g * (weight[sk] ?? 1);
			if (p.end <= peakAt) xpToPeak += g;
		}
		// Playlist: the minutes out of the zone it started in, over the look-ahead; Steady also wants the strain level:
		// the last loop ending where it started, neither climbing nor sliding (either leaves the zone later)
		let outSec = 0, drift = 0;
		const end = span * past * 3600;
		// Steady also keeps off the zone's edges (where any rise or slide leaves it): EDGE of either counts as out
		const [lo, hi] = ZONE_EDGES[zone];
		const inside = (b) => stageOf(b) === zone && (sub !== 'steady' || ((lo <= 0 || b >= lo + EDGE) && (hi >= 1 || b <= hi - EDGE)));
		for (let k = 1; k < r.samples.length && r.samples[k].t <= end; k++) if (!inside(r.samples[k].bar)) outSec += r.samples[k].t - r.samples[k - 1].t;
		const last = r.samples.filter((x) => x.t <= end).pop();
		if (sub === 'steady' && last && r.loopSec > 0 && r.loopSec <= last.t) {
			const from = r.samples.find((x) => x.t >= last.t - r.loopSec);
			if (from) drift = last.bar - from.bar;
		}
		// the drift as time: how long, at the last loop's drift, till the strain leaves the zone. Leaving within
		// STEADY_HOURS counts against it, the sooner the more (ten minutes out for each hour short)
		const perHour = r.loopSec > 0 ? (drift / r.loopSec) * 3600 : 0;
		const room = last ? (perHour > 0 ? (hi >= 1 ? Infinity : hi - last.bar) : (lo <= 0 ? Infinity : last.bar - lo)) : Infinity;
		const leaveH = Math.abs(perHour) > 1e-6 ? Math.max(0, room) / Math.abs(perHour) : Infinity;
		// counted from now (the drift is measured at the end of what's simulated)
		const leaveFromNow = end / 3600 + leaveH;
		const drifting = sub === 'steady' && leaveFromNow < STEADY_HOURS ? Math.ceil((STEADY_HOURS - leaveFromNow) * 10) : 0;
		// what the mode must have (more is better), then the XP it wants
		// balanced: the geometric mean of the shares (each plus a hundredth), so no picked skill is traded away for
		// another: a skill left behind pulls the whole down, where a sum would let one skill's gain pay for another's loss
		let tier = 0, val = balanced ? Math.exp(goals.reduce((t, sk) => t + growth((shares[sk] ?? 0) + 0.01), 0) / goals.length) : score;
		// holding the zone comes first, but never by giving up most of the XP: a queue under KEEP_XP of yours ranks
		// below any that keeps it (so Steady fixes a queue by adding maps, not by dropping them all)
		// Playlist, balanced: no picked skill may fall below your queue's (it improves your queue, not trades it away)
		const dropsSkill = balanced && !fresh && keepSkills && goals.some((sk) => (shares[sk] ?? 0) < keepSkills[sk] * 0.98);
		if (holds) tier = -(Math.ceil(outSec / 60) + drifting) - (val < floor || dropsSkill ? 1e6 : 0);
		else if (mode === 'dead' || fresh) tier = 0;
		else if (sub === 'max') { tier = Number.isFinite(peakAt) ? -Math.ceil(peakAt / 60) : -1e6; val = xpToPeak; }
		else tier = Number.isFinite(peakAt) ? 0 : -1;
		tried++;
		// in the zone all along but drifting: about when it leaves (hours from now)
		const leaveAt = outSec < 60 && drifting ? leaveFromNow : 0;
		return { r, entries, score, xp, samples: shown, peakAt, xpToPeak, held: outSec < 60 && !drifting, leaveAt, tier, val, bySkill, shares };
	};
	/** Whether a queue beats another: a higher tier, or the same and more XP (by 0.1%; by any, Max Cooldown / Max Warm-up). */
	const better = (a, b) => a.tier > b.tier || (a.tier === b.tier && (sub === 'max' ? a.val > b.val + 1 : a.val > b.val * 1.001));
	const order = (a, b) => b.tier - a.tier || b.val - a.val;
	let base = await evaluate(queue.entries);
	// a new playlist owes your queue's XP nothing: it isn't a fix of it
	floor = fresh ? 0 : base.val * KEEP_XP;
	stop();

	// 3. rank: every map once (the queue's, your best and easiest of the last week, and the top performers in the whole
	// catalog for the goals), one play of each simulated for real at the strain now: its XP a second and how it moves
	// the strain a minute; then each heater's XP a second with the cooldown it forces counted in
	at(2);
	const seen = new Set(queue.entries.map((e) => `${e.beatmapId}@${e.lockedRate ?? ''}`));
	// Deadweight: the queue's own maps only
	const history = mode === 'dead' ? [] : await historyMaps(row, queue.entries.map((e) => e.beatmapId), { days: 7, top: 8, easy: 4 }).catch(() => []);
	// top performers: for each goal (or all XP), the catalog's best at the queue's rate, ranked by what the simulator
	// has said at your levels where it has, else by the chart's promise for the goal
	const known = knownMaps(ownerOf(row));
	const skip = [...queue.entries, ...history].map((e) => e.beatmapId);
	const library = [];
	// what other players at your exact levels really got on a map (the shared cache), at the strain now
	const now = Object.fromEntries(SKILLS.map((s) => [s, { level: Math.floor(num(row[s])), xp: num(row[`${s}XP`]), lifetime_xp: num(row[`${s}LifetimeXp`]),
		prestige: num(row[`${s}Prestige`]), upgrades: num(row[`${s}Upgrades`]), overdrive: num(row[`${s}Overdrive`]) }]));
	const peersFor = (ids, playsOf) => sharedPlaysFor(now, num(row.generation) || 1, ctx.mods, prep.startMinutes, ids, [num(ctx.rate) || 1], playsOf);
	const officialFor = (ids, playsOf) => officialLibraryFor(now, num(row.generation) || 1, ctx.mods, prep.startMinutes, ids, [num(ctx.rate) || 1], playsOf);
	for (const g of mode === 'dead' ? [] : goals.length ? goals : ['all']) {
		const got = await libraryMaps(row, skip, { goal: g, rate: num(ctx.rate) || 1, mods: ctx.mods, limit: Math.max(3, Math.ceil(LIBRARY_MAPS / Math.max(1, goals.length))), known, peersFor, officialFor }).catch(() => []);
		for (const e of got) if (!library.some((x) => x.beatmapId === e.beatmapId)) { library.push(e); skip.push(e.beatmapId); }
	}
	// a queue map at a rate you can't play (since a Speed prestige): offered at the nearest one you can
	const playable = (e) => (e.lockedRate !== undefined && !rateAllowed(e.lockedRate, row) ? { ...e, lockedRate: allowedRate(e.lockedRate, row) } : e);
	const pool = [
		...queue.entries.map(playable).filter((e, i, all) => all.findIndex((x) => x.beatmapId === e.beatmapId && x.lockedRate === e.lockedRate) === i).map((e) => ({ e, from: 'queue' })),
		...history.filter((e) => !seen.has(`${e.beatmapId}@${e.lockedRate ?? ''}`)).map((e) => ({ e, from: 'history' })),
		...library.map((e) => ({ e, from: 'library' })),
	];
	/** @type {Ranked[]} */
	const probes = [];
	for (let i = 0; i < pool.length; i++) {
		at(2, i / pool.length, pool[i].e.title);
		const { e, from } = pool[i];
		// one play of it, at the strain now, simulated for real (not a stored answer borrowed from another strain)
		const one = await evaluate([{ ...e, repeat: 1 }], { exact: true, span: Math.max(0.02, (num(e.lengthSec) / (num(e.lockedRate) || num(ctx.rate) || 1) + ctx.delaySec + 5) / 3600) });
		const p = one.r.plays[0];
		if (!p) continue;
		const sec = num(p.lengthMin) * 60 + ctx.delaySec;
		const gain = await gainsOf(one.r, { ...queue, entries: [e] });
		const goalXp = SKILLS.reduce((t, sk) => t + gain(p, sk) * worth(sk), 0);
		const perSec = Object.fromEntries(goals.map((sk) => [sk, gain(p, sk) / Math.max(1, sec)]));
		probes.push({ entry: { ...e, repeat: 1 }, rate: goalXp / Math.max(1, sec), perSec, sec, heat: ((num(p.minutes) - num(p.before)) / Math.max(1, sec)) * 60, paired: 0, role: 'steady', from });
	}
	stop();
	// balanced: each skill's bar (your queue's XP in it); then every rate and your queue in shares
	if (balanced) {
		// against your queue's XP in it, so your queue is 1 in every skill and a playlist's mean is how much they grow
		// together; a skill your queue hardly trains, against a fifth of its best map's (else any of it would be
		// worth everything). The best map alone sets too high a bar: a Stamina map that heats too much to use made any
		// playlist's Stamina look like nothing, and trading it all away cheap
		for (const sk of goals) {
			const top = Math.max(0, ...probes.map((x) => x.perSec[sk] ?? 0));
			const bar = Math.max(base.bySkill[sk] ?? 0, top * hours * 3600 * NEW_SKILL_BAR);
			weight[sk] = bar > 0 ? 1 / bar : 0;
		}
		// a map's rank: its shares a second, each skill's at most GROWTH_KNEE over the look-ahead (as the score caps it)
		const cap = knee ? knee / (hours * 3600) : Infinity;
		for (const x of probes) x.rate = goals.reduce((t, sk) => t + Math.min(cap, (x.perSec[sk] ?? 0) * weight[sk]), 0);
		base = await evaluate(queue.entries);
		floor = fresh ? 0 : base.val * KEEP_XP;
		keepSkills = fresh ? null : base.shares;
	}

	// 4. coolers: the maps that bring the strain down; of the ones cooling well, the one giving the most XP while it does
	at(3);
	const cooling = probes.filter((x) => x.heat < -0.05);
	const fastest = Math.min(0, ...cooling.map((x) => x.heat));
	const pickCoolers = [...cooling].filter((x) => x.heat <= fastest * 0.3).sort((a, b) => b.rate - a.rate).slice(0, 1);
	const cooler = pickCoolers[0];
	for (const x of probes) {
		x.role = x.heat > 0.05 ? 'heater' : x.heat < -0.05 ? 'cooler' : 'steady';
		// a heater's minute pays for the cooler minutes that bring its strain back
		const t = cooler && x.heat > 0 ? x.heat / -cooler.heat : 0;
		x.paired = cooler ? (x.rate + t * cooler.rate) / (1 + t) : x.rate;
	}
	const ranked = [...probes].sort((a, b) => b.paired - a.paired);

	// 5. build: the best by paired XP a second, and the cooler; started the way the strain now needs it
	at(4);
	// Cool down / Warm up: only maps that move the strain the right way, strongest first; else the best by paired XP
	const picks = mode === 'cool' ? ranked.filter((x) => x.heat < 0).sort((a, b) => a.heat - b.heat || b.rate - a.rate).slice(0, BUILD_MAPS)
		: mode === 'heat' ? ranked.filter((x) => x.heat > 0).sort((a, b) => b.heat - a.heat || b.rate - a.rate).slice(0, BUILD_MAPS)
			: ranked.filter((x) => x !== cooler).slice(0, BUILD_MAPS);
	const stage = stageOf(prep.nowBar);
	const heatFirst = (a, b) => b.heat - a.heat;
	let built = [...picks].sort(heatFirst).map((x) => x.entry);
	if (cooler && (mode === 'best' || fresh)) built = stage === 'pushing' || stage === 'fatigued' ? [cooler.entry, ...built] : [...built, cooler.entry];
	// your queue as a start, at rates you can play
	const own = queue.entries.some((e) => playable(e) !== e) ? await evaluate(queue.entries.map(playable)) : base;
	const starts = mode === 'dead' ? [own] : [own, await evaluate(built)];
	// Playlist and New playlist: the official sim's sweep. Each map's strain move gets a price; at each price the maps
	// worth most for their time less it fill a playlist; the one that holds best, then earns most, is a start
	if (mode === 'best' || fresh) {
		const top = ranked.slice().sort((a, b) => b.rate - a.rate).slice(0, SWEEP_SIZE);
		// what a second of the best maps earns: a map has to beat it for its time
		const loop = top.reduce((t, x) => t + x.rate * x.sec, 0) / Math.max(1, top.reduce((t, x) => t + x.sec, 0));
		const worthOf = (x, price) => x.rate * x.sec - loop * x.sec - price * loop * x.heat * x.sec;
		const filled = new Set();
		let sweep = null;
		for (const [k, price] of (holds ? PRICES : [0]).entries()) {
			at(4, k / PRICES.length, 'sweep');
			const pick = ranked.slice().sort((a, b) => worthOf(b, price) - worthOf(a, price)).slice(0, SWEEP_SIZE);
			const key = pick.map((x) => x.entry.beatmapId).sort().join(',');
			if (filled.has(key)) continue;
			filled.add(key);
			// the hottest first, as the build does
			const t = await evaluate(pick.sort(heatFirst).map((x) => x.entry));
			if (!sweep || better(t, sweep)) sweep = t;
		}
		if (sweep) starts.push(sweep);
	}
	// Playlist: also the best maps that barely move the strain, with the cooler to catch any rise
	const steadies = ranked.filter((x) => x.role === 'steady').sort((a, b) => b.rate - a.rate).slice(0, BUILD_MAPS).map((x) => x.entry);
	if ((mode === 'best' || fresh) && steadies.length) starts.push(await evaluate(cooler ? [...steadies, cooler.entry] : steadies));

	// 6. repeats: every count (0 drops it) for every map, holding the others; again, until nothing gains
	const improve = async (from, label) => {
		let cur = from;
		for (let pass = 0; pass < REPEAT_PASSES; pass++) {
			let gained = false;
			for (let i = 0; i < cur.entries.length; i++) {
				for (let r = 0; r <= MAX_REPEAT; r++) {
					if (r === cur.entries[i].repeat) continue;
					if (r === 0 && cur.entries.length <= 1) continue;
					at(5, (pass * cur.entries.length + i + r / (MAX_REPEAT + 1)) / (REPEAT_PASSES * cur.entries.length), `${label} · ${cur.entries[i].title} x${r}`);
					const entries = r === 0 ? cur.entries.filter((_, j) => j !== i) : cur.entries.map((e, j) => (j === i ? { ...e, repeat: r } : e));
					const t = await evaluate(entries);
					if (better(t, cur)) { cur = t; gained = true; if (r === 0) { i--; break; } }
				}
			}
			if (!gained) break;
		}
		return cur;
	};
	const improved = [];
	for (const [k, s] of starts.entries()) improved.push(await improve(s, k === 0 ? 'your queue' : 'built'));
	let best = improved.sort(order)[0];

	// Playlist, still leaving its zone (or drifting, Steady): each map swapped for each of the best ranked maps, and each
	// of those added, keeping what holds it better; then the repeats again. New playlist always: it grows this way
	const fix = async (pool, label) => {
		for (let pass = 0; pass < FIX_PASSES && (best.tier < 0 || fresh); pass++) {
			let gained = false;
			const n = best.entries.length;
			for (let i = 0; i <= n; i++) {
				for (const [k, c] of pool.entries()) {
					at(5, (i * pool.length + k) / ((n + 1) * pool.length), `${label} · ${c.title}`);
					// i < n: map i swapped for c (its repeats kept); i === n: c added at the end
					const entries = i < n ? best.entries.map((e, j) => (j === i ? { ...c, repeat: e.repeat } : e)) : [...best.entries, { ...c, repeat: 1 }];
					const t = await evaluate(entries);
					if (better(t, best)) { best = t; gained = true; }
				}
			}
			if (!gained) break;
			best = await improve(best, label);
		}
	};
	if ((mode === 'best' && best.tier < 0) || fresh) {
		const top = ranked.slice(0, FIX_MAPS);
		await fix(top.map((x) => x.entry), 'fix');
		// still leaving it: the best maps that heat and that cool, as a last resort (they give less XP a second)
		if (holds && best.tier < 0) {
			const mover = (dir) => ranked.filter((x) => !top.includes(x) && (dir > 0 ? x.heat > 0.05 : x.heat < -0.05)).slice(0, FIX_MOVERS);
			await fix([...mover(1), ...mover(-1)].map((x) => x.entry), 'balance');
		}
	}

	// 7. order: each map moved to every place, keeping a move that gains (Deadweight keeps the queue's order)
	at(6);
	for (let i = 0; mode !== 'dead' && i < best.entries.length; i++) {
		for (let j = 0; j < best.entries.length; j++) {
			if (i === j) continue;
			at(6, (i * best.entries.length + j) / (best.entries.length ** 2), best.entries[i].title);
			const entries = [...best.entries];
			const [m] = entries.splice(i, 1);
			entries.splice(j, 0, m);
			const t = await evaluate(entries);
			if (better(t, best)) best = t;
		}
	}

	// 8. exact: your queue and the finalists (the winner, and the best from each start), with real simulator answers for
	// every play. The search scored them with borrowed answers, which can rank them wrong: the best once exact wins
	at(7);
	const exactBase = await evaluate(queue.entries, { exact: true });
	const keyOf = (t) => queueKey(t.entries).join(',');
	const finalists = [best, ...improved].filter((t, i, all) => all.findIndex((x) => keyOf(x) === keyOf(t)) === i).slice(0, FINALISTS);
	let exactBest = null;
	for (const [k, t] of finalists.entries()) {
		at(7, (k + 1) / (finalists.length + 1));
		const e = keyOf(t) === keyOf({ entries: queue.entries }) ? exactBase : await evaluate(t.entries, { exact: true });
		if (!exactBest || order(e, exactBest) < 0) exactBest = e;
	}
	saveCache();
	const strip = ({ entries, score, xp, samples, peakAt, xpToPeak, held, leaveAt, tier, val, bySkill }) => ({ entries, score, xp, samples, peakAt, xpToPeak, held, leaveAt, tier, val, bySkill });
	// New playlist: the one built, whatever your queue gives (the summary shows which is better)
	return { base: strip(exactBase), best: strip(fresh || order(exactBest, exactBase) <= 0 ? exactBest : exactBase), ranked, coolers: pickCoolers, row, tried, zone, holds, label: String(queue.label || ''), counted: goals, fresh,
		strain: { hours, knots: prep.knots, now: { t: 0, minutes: prep.startMinutes, bar: prep.nowBar, stage: stageOf(prep.nowBar) } } };
}
