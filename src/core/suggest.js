// Suggest: builds a better queue in STEPS. It reads your character and your queue's forecast (the number to beat);
// finds maps (for each goal skill the top performers other players got at your levels, the ones near them simulated at
// yours), coolers and heaters; ranks them for the mode (XP a second with the cooldown a heater forces counted in);
// builds a queue, finds each map's repeats, drops the dead weight, forecasts it; no better than your queue: back to
// the maps for the next ones. Then it adds coolers or heaters to keep the strain where the mode wants it, orders it
// and forecasts it again. The judge is always the whole forecast: the XP the queue gives over the look-ahead.
//
// Modes: Playlist holds the zone the strain is in now (Steady: for good, each loop ending no higher than it started;
// Steady within the look-ahead: till it ends), then the most XP. Cooldown / Warm-up go into Peak (Max Cooldown / Max
// Warm-up: soonest, then the XP on the way; Max XP: within the look-ahead, then the most XP). Deadweight keeps to the
// queue's own maps and order: it only drops the ones giving least and finds each one's repeats.
//
// Speed: every forecast takes its answers from the zone samples (forecast.js: past the warm-up, each map is simulated
// a few times per strain zone, as many as the runs setting, and kept until a level-up, upgrade or prestige). So a map
// costs a few calls per zone and level once, and every queue after that is free.

import { SKILLS, allowedRate, historyMaps, libraryMaps, num, queueKey, rateAllowed, rateRange } from './game.js';
import { forecast, knownMaps, officialLibraryFor, ownerOf, saveCache, sharedPlaysFor } from './forecast.js';
import { gainsOf, prepareScan } from './scan.js';
import { BAR_ZONES, minutesOfBar, stageOf } from './rules/fatigue.js';

/** The steps, in order, as the progress bar shows them. */
export const STEPS = ['read', 'maps', 'coolers', 'heaters', 'rank', 'repeats', 'deadweight', 'forecast', 'balance', 'order', 'final'];
/** The goal that stands for the skills your queue trains now, and the share of its XP a skill needs to count. */
export const CURRENT = 'current';
const CURRENT_SHARE = 0.05;
/** Repeats tried for each map: 1 up to this (the Deadweight step tries 0). */
const MAX_REPEAT = 4;
/** Top performers taken for each goal skill (or all XP); going back takes the next ones, at most MAX_BACK times. */
const TOP_MAPS = 25;
const MAX_BACK = 2;
/** Of each rate tried, at least this many maps are kept among the TOP_MAPS for a goal (the rest go by known XP a minute). */
const RATE_MIN = 3;
/** Coolers and heaters kept for balancing. */
const MOVERS = 5;
/** Passes of swaps over a queue (each gain changes what the others are worth). */
const SWAP_PASSES = 3;
/** A map that moves the strain this much a minute (strain minutes) cools or heats; less is steady. */
const MOVES = 0.05;
/** Balanced: a skill is measured against your queue's XP in it, or this share of its best map's over the look-ahead
 *  when that's more (a skill your queue hardly trains would otherwise look like a huge gain from any XP at all). */
const NEW_SKILL_BAR = 0.2;
/** Balanced (Diminishing returns on): each skill's share of the most it could get, combined as a power mean with this
 *  exponent, so the skill furthest behind counts most (0 would be a geometric mean, lower leans more on the worst one;
 *  -1 to -4 picked the same queues in tests on real forecasts) */
const FAIR_P = -2;
/** A cooler or heater this short (seconds) evens out a swap that tips the strain without taking much of the queue's time. */
const SHORT_MOVER = 130;
/** Maps in a built queue besides its cooler. */
const BUILD_MAPS = 4;
/** Passes over the repeats (each map's best count changes the strain the others play at). */
const REPEAT_PASSES = 3;
/** Playlist and Deadweight's Steady ones: the share of your queue's XP a queue must keep to count as holding. */
const KEEP_XP = 0.7;
/** Steady checks the strain this much further than the look-ahead (1.25: a quarter further). */
const STEADY_PAST = 1.25;
/** Steady: a drift that leaves the zone within this many hours counts against it; and how close to a zone's edge
 *  counts as out (the bar, 0 to 1). */
const STEADY_HOURS = 24;
const EDGE = 0.02;
/** Strain, Assume: where on the bar each zone's middle is (Cold: the cold half below Warming). */
const ASSUME_BAR = { cold: BAR_ZONES[0] / 4, peak: (BAR_ZONES[0] + BAR_ZONES[1]) / 2, pushing: (BAR_ZONES[1] + BAR_ZONES[2]) / 2, fatigued: (BAR_ZONES[2] + 1) / 2 };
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
 * @typedef {{ base: Tried, best: Tried, ranked: Ranked[], coolers: Ranked[], row: any, tried: number, cost: { calls: number, reused: number, failed: number }, strain: StrainSetup, zone: string, holds: boolean, label: string, counted: string[], fresh: boolean }} Suggestion
 *   `holds`: the mode holds the zone the strain started in (`held` then says if it did); `label`: the playlist the queue
 *   plays (Override playlist writes to it); `counted`: the skills the goal
 *   counted (none: all; Current worked out); `cost`: simulator calls made, and plays answered without one
 */

/**
 * Finds a better queue.
 * @param {{ api: any, hours: number, runs: number, characterId?: number, playlistId?: number, goals: string[], mode: 'best' | 'new' | 'cool' | 'heat' | 'dead',
 *   sub: 'steady' | 'within' | 'xp' | 'max', fair?: boolean, assume?: 'none' | 'fatigued' | 'pushing' | 'peak' | 'cold', signal: AbortSignal, onStep: (s: { step: number, frac: number, text?: string }) => void }} o
 *   `goals`: the skills whose XP counts (none: all XP; CURRENT: the ones your queue trains now). `mode`: 'best' (Playlist), 'new' (New playlist: built from nothing for the goal), 'cool' or 'heat' (into Peak from
 *   above / below), 'dead' (Deadweight). `sub`: the mode's Mode ('steady' / 'within' for Playlist, 'xp' / 'max' for
 *   Cooldown and Warm-up, 'xp' / 'steady' / 'within' for Deadweight and New playlist)
 * @returns {Promise<Suggestion>}
 */
export async function runSuggest({ api, hours, runs, characterId = 0, playlistId = 0, goals, mode = 'best', sub = mode === 'best' ? 'steady' : 'max', fair = true, assume = 'none', signal, onStep }) {
	// within a step the bar only moves forward: some steps run several rounds (Repeats: each start, the fixes), each
	// counting from 0
	let atStep = -1, atFrac = 0;
	const at = (step, frac = 0, text) => {
		if (step !== atStep) { atStep = step; atFrac = 0; }
		atFrac = Math.max(atFrac, frac);
		onStep({ step, frac: atFrac, text });
	};
	const stop = () => { if (signal.aborted) throw new DOMException('stopped', 'AbortError'); };

	// 1. read: the character, its strain, the queue, the simulator's settings; then your queue's forecast
	at(0);
	const prep = await prepareScan({ api, hours, runs, quick: true, characterId, playlistId, onProgress: () => {} });
	const { row, queue } = prep;
	// Strain, Assume: plan from the middle of a zone, not the strain now (Cooldown and Warm-up start from now)
	if (ASSUME_BAR[assume] !== undefined && mode !== 'cool' && mode !== 'heat') {
		prep.nowBar = ASSUME_BAR[assume];
		prep.startMinutes = minutesOfBar(prep.nowBar, prep.knots);
		prep.ctx = { ...prep.ctx, startMinutes: prep.startMinutes, nowBar: prep.nowBar };
	}
	// every forecast from the zone samples, as many a zone as the runs setting (each one run). Level-ups inside a
	// forecast stay in: left out, a 6 h forecast gave 24% more XP than with them
	const ctx = { ...prep.ctx, runs: 1, zoneSamples: Math.min(5, Math.max(1, Math.round(num(runs)) || 1)) };
	stop();
	/** Simulator calls made, plays answered without one (a stored answer or sample), and calls that failed for good. */
	const cost = { calls: 0, reused: 0, failed: 0 };
	const tally = (r) => { const fresh = r.plays.filter((p) => p.fresh).length, c = r.counts(); cost.calls += c.calls; cost.reused += r.plays.length - fresh; cost.failed += c.failed || 0; };
	const baseRaw = await forecast(queue, ctx, () => {}, signal);
	tally(baseRaw);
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
	// several skills picked: balanced. Each skill's XP counts as a share (set once the maps are ranked), so a skill with
	// small numbers isn't drowned out. Diminishing returns on (fair): a share of the most the skill could get (its best
	// map's XP over the look-ahead), combined as a power mean (FAIR_P), so the skill furthest behind gets XP first, even
	// at a cost to the others. Off: a share of your queue's XP in it, combined as a geometric mean, no skill falling
	const balanced = mode !== 'dead' && goals.length > 1;
	const fairOn = balanced && fair;
	/** @type {Record<string, number>} */
	const weight = {};
	const powerMean = (xs, p) => Math.pow(xs.reduce((t, x) => t + Math.pow(x, p), 0) / xs.length, 1 / p);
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
	/** A queue's forecast and score: the goal's XP over the look-ahead. `past`: how much further Steady looks. */
	const evaluate = async (entries, { span = hours, past = holds && sub === 'steady' ? STEADY_PAST : 1 } = {}) => {
		stop();
		const q = { ...queue, entries };
		// Steady also looks STEADY_PAST further than the look-ahead: a drift that only shows after it still counts
		const r = await forecast(q, { ...ctx, hours: span * past, reuse }, () => {}, signal);
		tally(r);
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
		let tier = 0, val = fairOn ? powerMean(goals.map((sk) => (shares[sk] ?? 0) + 1e-4), FAIR_P) : balanced ? Math.exp(goals.reduce((t, sk) => t + Math.log((shares[sk] ?? 0) + 0.01), 0) / goals.length) : score;
		// holding the zone comes first, but never by giving up most of the XP: a queue under KEEP_XP of yours ranks
		// below any that keeps it (so Steady fixes a queue by adding maps, not by dropping them all)
		// Playlist, balanced: no picked skill may fall below your queue's (it improves your queue, not trades it away)
		const dropsSkill = balanced && !fair && !fresh && keepSkills && goals.some((sk) => (shares[sk] ?? 0) < keepSkills[sk] * 0.98);
		if (holds) tier = -(Math.ceil(outSec / 60) + drifting) - (val < floor || dropsSkill ? 1e6 : 0);
		else if (mode === 'dead' || fresh) tier = 0;
		else if (sub === 'max') { tier = Number.isFinite(peakAt) ? -Math.ceil(peakAt / 60) : -1e6; val = xpToPeak; }
		else tier = Number.isFinite(peakAt) ? 0 : -1;
		tried++;
		// in the zone all along but drifting: about when it leaves (hours from now)
		const leaveAt = outSec < 60 && drifting ? leaveFromNow : 0;
		// the strain's direction over the last loop: up (+1), down (-1) or level (0), for balancing
		const climb = last && r.samples.length > 1 ? Math.sign(Math.round((last.bar - r.samples[0].bar) * 50)) : 0;
		return { r, entries, score, xp, samples: shown, peakAt, xpToPeak, held: outSec < 60 && !drifting, leaveAt, tier, val, bySkill, shares, climb };
	};
	/** Whether a queue beats another: a higher tier, or the same and more XP (by 0.1%; by any, Max Cooldown / Max Warm-up). */
	const better = (a, b) => a.tier > b.tier || (a.tier === b.tier && (sub === 'max' ? a.val > b.val + 1 : a.val > b.val * 1.001));
	const order = (a, b) => b.tier - a.tier || b.val - a.val;
	let base = await evaluate(queue.entries);
	// a new playlist owes your queue's XP nothing: it isn't a fix of it
	floor = fresh ? 0 : base.val * KEEP_XP;
	stop();

	// what other players at your exact levels really got on a map (the shared cache), at the strain now; and the
	// official sim's plays within 2 levels in the skills a map gives most (forecast.js officialPlaysFor)
	const known = knownMaps(ownerOf(row));
	const now = Object.fromEntries(SKILLS.map((s) => [s, { level: Math.floor(num(row[s])), xp: num(row[`${s}XP`]), lifetime_xp: num(row[`${s}LifetimeXp`]),
		prestige: num(row[`${s}Prestige`]), upgrades: num(row[`${s}Upgrades`]), overdrive: num(row[`${s}Overdrive`]) }]));
	const peersFor = (ids, playsOf, r = num(ctx.rate) || 1) => sharedPlaysFor(now, num(row.generation) || 1, ctx.mods, prep.startMinutes, ids, [r], playsOf);
	const officialFor = (ids, playsOf, r = num(ctx.rate) || 1) => officialLibraryFor(now, num(row.generation) || 1, ctx.mods, prep.startMinutes, ids, [r], playsOf);
	// the rates new maps are tried at: yours, the slowest and fastest you can play, and halfway each way (a map can pay a
	// skill far more slowed down or sped up: the official sim picks a rate for every map)
	const baseRate = allowedRate(num(ctx.rate) || 1, row);
	const { lo: rateLo, hi: rateHi } = rateRange(row);
	const rates = [...new Set([baseRate, rateLo, rateHi, allowedRate((rateLo + baseRate) / 2, row), allowedRate((baseRate + rateHi) / 2, row)])];
	// a queue map at a rate you can't play (since a Speed prestige): offered at the nearest one you can
	const playable = (e) => (e.lockedRate !== undefined && !rateAllowed(e.lockedRate, row) ? { ...e, lockedRate: allowedRate(e.lockedRate, row) } : e);
	const own = queue.entries.some((e) => playable(e) !== e) ? await evaluate(queue.entries.map(playable)) : base;
	const keyOf = (e) => `${e.beatmapId}@${e.lockedRate ?? ''}`;
	/** @type {Ranked[]} every map simulated so far: one play of it at the strain now */
	const probes = [];
	const probed = new Set();
	/** Maps whose play fails: never suggested. A failed play adds no strain and ends early, so it would look like the
	 *  best cooler there is (unplayable 10* maps were kept to hold Peak) */
	const failing = new Set();
	/** One play of each map at the strain now (from the stored answers or samples when there are, else simulated at
	 *  your levels): its XP a second and how it moves the strain a minute. `step`: the progress step it shows under. */
	const probe = async (list, step) => {
		const todo = list.filter(({ e }) => !probed.has(keyOf(e)));
		for (const [k, { e, from }] of todo.entries()) {
			probed.add(keyOf(e));
			at(step, k / todo.length, `Simulating ${e.title} ${k + 1}/${todo.length}`);
			const one = await evaluate([{ ...e, repeat: 1 }], { past: 1, span: Math.max(0.02, (num(e.lengthSec) / (num(e.lockedRate) || num(ctx.rate) || 1) + ctx.delaySec + 5) / 3600) });
			const p = one.r.plays[0];
			if (!p) continue;
			if (p.passed === false) { failing.add(keyOf(e)); continue; }
			const sec = num(p.lengthMin) * 60 + ctx.delaySec;
			const gain = await gainsOf(one.r, { ...queue, entries: [e] });
			const goalXp = SKILLS.reduce((t, sk) => t + gain(p, sk) * worth(sk), 0);
			const perSec = Object.fromEntries(goals.map((sk) => [sk, gain(p, sk) / Math.max(1, sec)]));
			const heat = ((num(p.minutes) - num(p.before)) / Math.max(1, sec)) * 60;
			probes.push({ entry: { ...e, repeat: 1 }, rate: goalXp / Math.max(1, sec), perSec, sec, heat, paired: 0, role: heat > MOVES ? 'heater' : heat < -MOVES ? 'cooler' : 'steady', from });
		}
	};
	// your queue's maps and your best and easiest of the last week (Deadweight: the queue's own maps only)
	const history = mode === 'dead' ? [] : await historyMaps(row, queue.entries.map((e) => e.beatmapId), { days: 7, top: 8, easy: 4 }).catch(() => []);
	const firstMaps = [...queue.entries.map(playable).map((e) => ({ e, from: 'queue' })), ...history.map((e) => ({ e, from: 'history' }))];
	const skip = [...queue.entries, ...history].map((e) => e.beatmapId);

	let coolers = [], heaters = [], ranked = [], best = own, cooler = null;
	// 6. repeats: every count from 1 for every map, holding the others; again, until nothing gains
	// 7. deadweight: each map dropped where the queue does better without it; then the repeats again
	const repeats = async (from, step, label) => {
		let cur = from;
		for (let pass = 0; pass < REPEAT_PASSES; pass++) {
			let gained = false;
			for (let i = 0; i < cur.entries.length; i++) {
				for (let r = 1; r <= MAX_REPEAT; r++) {
					if (r === cur.entries[i].repeat) continue;
					at(step, (pass * cur.entries.length + i + r / (MAX_REPEAT + 1)) / (REPEAT_PASSES * cur.entries.length), `${label} · ${cur.entries[i].title} x${r}`);
					// a count that gives more but tips the strain is evened out too (as a swap is)
					const t = await evened(await evaluate(cur.entries.map((e, j) => (j === i ? { ...e, repeat: r } : e))), cur, `${label} · ${cur.entries[i].title} x${r}`);
					if (better(t, cur)) { cur = t; gained = true; }
				}
			}
			if (!gained) break;
		}
		return cur;
	};
	const deadweight = async (from, label) => {
		let cur = from;
		for (let i = 0; i < cur.entries.length && cur.entries.length > 1; i++) {
			at(6, i / cur.entries.length, `${label} · ${cur.entries[i].title}`);
			const t = await evaluate(cur.entries.filter((_, j) => j !== i));
			if (better(t, cur)) { cur = t; i--; }
		}
		return cur === from ? cur : repeats(cur, 6, label);
	};
	/** Fair: what a map's play is worth to a queue, each skill's XP weighed by how far behind the skill is there (the power
	 *  mean's slope: the lower its share, the more it counts). */
	const worthTo = (q, x) => goals.reduce((t, sk) => t + Math.pow((q.shares?.[sk] ?? 0) + 1e-4, FAIR_P - 1) * (x.perSec[sk] ?? 0) * (weight[sk] ?? 0), 0);
	/** A swap that gives more but tips the strain out of its zone: evened out with a short cooler (climbing) or heater
	 *  (sliding), then the best cooler or heater, 1 or 2 plays, so a map that pays well isn't thrown out for the strain
	 *  alone (step 9 only evens out the queue at the end). Returns the best of what it tried. */
	const evened = async (t, cur, text) => {
		if (!holds || t.tier >= cur.tier || t.val <= cur.val) return t;
		const ids = new Set(t.entries.map(keyOf));
		const right = (x) => !ids.has(keyOf(x.entry)) && (t.climb > 0 ? x.heat < -MOVES : t.climb < 0 ? x.heat > MOVES : Math.abs(x.heat) > MOVES);
		const rank = (a, b) => (fairOn ? worthTo(t, b) - worthTo(t, a) : b.rate - a.rate);
		const short = probes.filter((x) => right(x) && x.sec <= SHORT_MOVER).sort(rank).slice(0, 2);
		const long = [...coolers, ...heaters].filter((x) => right(x) && !short.includes(x)).sort(rank).slice(0, 1);
		let got = t;
		for (const x of [...short, ...long]) {
			for (let r = 1; r <= 2; r++) {
				at(6, undefined, `${text} · ${x.entry.title} x${r}`);
				const u = await evaluate([...t.entries, { ...x.entry, repeat: r }]);
				if (better(u, got)) got = u;
				if (u.tier >= cur.tier) break;
			}
			if (got.tier >= cur.tier) break;
		}
		return got;
	};
	/** Step 7's swaps for one queue (see there). */
	const swaps = async (from, label) => {
		let cur = from;
		for (let pass = 0; pass < SWAP_PASSES; pass++) {
			let gained = false;
			// fair: the maps that help the skills furthest behind in this queue most (their worth changes as the queue does)
			const pool = (fairOn ? [...probes].sort((a, b) => worthTo(cur, b) - worthTo(cur, a)) : ranked).slice(0, TOP_MAPS).map((x) => x.entry);
			const n = cur.entries.length;
			for (let i = 0; i <= n; i++) {
				for (const [k, c] of pool.entries()) {
					if (cur.entries.some((e) => keyOf(e) === keyOf(c))) continue;
					at(6, (pass * (n + 1) * pool.length + i * pool.length + k) / (SWAP_PASSES * (n + 1) * pool.length), `${label} · swap · ${c.title}`);
					// i < n: map i swapped for c (its repeats kept); i === n: c added at the end
					const entries = i < n ? cur.entries.map((e, j) => (j === i ? { ...c, repeat: e.repeat } : e)) : [...cur.entries, { ...c, repeat: 1 }];
					const t = await evened(await evaluate(entries), cur, `${label} · swap · ${c.title}`);
					if (better(t, cur)) { cur = t; gained = true; }
				}
			}
			if (!gained) break;
			cur = await repeats(cur, 6, label);
		}
		return cur;
	};
	/** Step 9 for one queue (see there). */
	const balance = async (from, label) => {
		let cur = from;
		if (!holds || cur.tier >= 0) return cur;
		const short = sub === 'steady' && zone === 'peak';
		const pool = (cur.climb > 0 ? coolers : cur.climb < 0 ? heaters : [...coolers, ...heaters]).slice().sort((a, b) => (short ? a.sec - b.sec : 0) || b.rate - a.rate);
		for (const [k, x] of pool.entries()) {
			if (cur.tier >= 0) break;
			for (let r = 1; r <= MAX_REPEAT; r++) {
				at(8, (k + r / (MAX_REPEAT + 1)) / pool.length, `${label} · ${x.entry.title} x${r}`);
				const t = await evaluate([...cur.entries.filter((e) => keyOf(e) !== keyOf(x.entry)), { ...x.entry, repeat: r }]);
				if (better(t, cur)) cur = t;
			}
		}
		return cur;
	};
	for (let back = 0; ; back++) {
		// 2. maps: for each goal skill (or all XP), the TOP_MAPS best performers (the next ones on going back)
		at(1);
		const library = [];
		for (const g of mode === 'dead' ? [] : goals.length ? goals : ['all']) {
			// each rate's best; then RATE_MIN of every rate, and the rest by the XP a minute known for them (simulated or other
			// players'), so a map pays its way at whatever rate it's best
			const byRate = [];
			for (const r of rates) byRate.push(await libraryMaps(row, skip, { goal: g, rate: r, mods: ctx.mods, limit: TOP_MAPS, offset: back * TOP_MAPS, known, peersFor, officialFor }).catch(() => []));
			const picked = byRate.flatMap((list) => list.slice(0, RATE_MIN));
			const rest = byRate.flatMap((list) => list.slice(RATE_MIN)).sort((a, b) => num(b.history?.perMin) - num(a.history?.perMin));
			const got = [...picked, ...rest].slice(0, Math.max(TOP_MAPS, picked.length));
			for (const e of got) if (!library.some((x) => keyOf(x) === keyOf(e))) library.push(e);
		}
		const found = [...(back ? [] : firstMaps), ...library.map((e) => ({ e, from: 'library' }))];
		await probe(found, 1);
		stop();
		// the queue the steps start from, without the maps you fail (they show as dropped)
		if (!back && best.entries.some((e) => failing.has(keyOf(e))) && best.entries.some((e) => !failing.has(keyOf(e)))) best = await evaluate(best.entries.filter((e) => !failing.has(keyOf(e))));
		// balanced: each skill's bar; then every rate and your queue in shares
		if (balanced) {
			// fair: the most the skill could get (its best map's XP over the look-ahead). Off: your queue's XP in it, so your
			// queue is 1 in every skill and a playlist's mean is how much they grow together; a skill your queue hardly
			// trains, against a fifth of its best map's (else any of it would be worth everything)
			for (const sk of goals) {
				// the second best map, so one simulation that came out far too high can't set it alone
				const top = fairOn ? [...probes.map((x) => x.perSec[sk] ?? 0), 0, 0].sort((a, b) => b - a)[1] : Math.max(0, ...probes.map((x) => x.perSec[sk] ?? 0));
				const bar = fairOn ? top * hours * 3600 : Math.max(base.bySkill[sk] ?? 0, top * hours * 3600 * NEW_SKILL_BAR);
				weight[sk] = bar > 0 ? 1 / bar : 0;
			}
			// a map's rank: its shares a second
			for (const x of probes) x.rate = goals.reduce((t, sk) => t + (x.perSec[sk] ?? 0) * weight[sk], 0);
			base = await evaluate(queue.entries);
			floor = fresh ? 0 : base.val * KEEP_XP;
			keepSkills = fresh ? null : base.shares;
			// and the queue the steps start from, scored in shares too (it was scored before there were any: in raw XP,
			// which no queue could beat)
			best = await evaluate(best.entries);
		}

		// 3. coolers: Max XP (and Playlist): of the ones cooling well, the most XP while they do; Max Cooldown: the most cooling
		at(2);
		const movers = (dir) => {
			const list = probes.filter((x) => (dir < 0 ? x.heat < -MOVES : x.heat > MOVES));
			const fastest = Math.max(0, ...list.map((x) => Math.abs(x.heat)));
			return sub === 'max' ? list.sort((a, b) => Math.abs(b.heat) - Math.abs(a.heat) || b.rate - a.rate).slice(0, MOVERS)
				: list.filter((x) => Math.abs(x.heat) >= fastest * 0.3).sort((a, b) => b.rate - a.rate).slice(0, MOVERS);
		};
		coolers = movers(-1);
		// 4. heaters: the same, the other way
		at(3);
		heaters = movers(1);
		stop();

		// 5. rank for the mode: XP a second, a heater's with the cooler minutes that bring its strain back counted in
		at(4);
		cooler = coolers[0] ?? null;
		for (const x of probes) {
			const t = cooler && x.heat > 0 ? x.heat / -cooler.heat : 0;
			x.paired = cooler ? (x.rate + t * cooler.rate) / (1 + t) : x.rate;
		}
		ranked = [...probes].sort((a, b) => b.paired - a.paired);
		// Cool down / Warm up: only maps that move the strain the right way, strongest first; else the best by paired XP,
		// started the way the strain now needs it (the cooler first past Peak)
		const picks = mode === 'cool' ? ranked.filter((x) => x.heat < 0).sort((a, b) => a.heat - b.heat || b.rate - a.rate).slice(0, BUILD_MAPS)
			: mode === 'heat' ? ranked.filter((x) => x.heat > 0).sort((a, b) => b.heat - a.heat || b.rate - a.rate).slice(0, BUILD_MAPS)
				: ranked.filter((x) => x !== cooler).slice(0, BUILD_MAPS);
		let built = [...picks].sort((a, b) => b.heat - a.heat).map((x) => x.entry);
		if (cooler && (mode === 'best' || fresh)) built = zone === 'pushing' || zone === 'fatigued' ? [cooler.entry, ...built] : [...built, cooler.entry];
		const starts = mode === 'dead' || !built.length ? [best] : [best, await evaluate(built)];

		const label = (k) => (k === 0 ? 'your queue' : 'built');
		// the floor (KEEP_XP of your queue's XP) is for your queue's fixes: a built queue starts far under it and has to
		// climb, so it searches without it, and is judged with it once done
		const keep = floor;
		const done = [];
		for (const [k, s] of starts.entries()) { floor = k === 0 ? keep : 0; done.push(await repeats(k === 0 ? s : await evaluate(s.entries), 5, label(k))); }
		for (const [k, s] of done.entries()) { floor = k === 0 ? keep : 0; done[k] = await deadweight(s, label(k)); }
		// and swaps: each of the best ranked maps tried in place of each map, and added at the end, judged by the whole
		// forecast (a map's one play can't show the mindblock and strain a queue of it builds up); then the repeats again
		if (mode === 'best' || fresh) for (const [k, s] of done.entries()) { floor = k === 0 ? keep : 0; done[k] = await swaps(s, label(k)); }

		// 8. forecast: each queue so far, with what holds it and what it gives
		at(7);
		// 9. balance: a queue still leaving its zone (or drifting, Steady) gets a cooler or heater added to keep it there,
		// as many plays of it as hold it best: coolers when the strain climbs, heaters when it slides. Steady at Peak: the
		// shortest first (a short one moves it least, so it evens the queue out without taking its time). Each queue is
		// balanced before they're compared: a built queue of the best maps heats too much to hold until it is
		at(8);
		for (const [k, s] of done.entries()) { floor = k === 0 ? keep : 0; done[k] = await balance(s, label(k)); }
		floor = keep;
		for (const [k, s] of done.entries()) if (k > 0) done[k] = await evaluate(s.entries);
		best = done.sort(order)[0];
		// no better than your queue: back to the maps for the next ones
		if (fresh || mode === 'dead' || better(best, base) || back >= MAX_BACK || !library.length) break;
		for (const e of library) skip.push(e.beatmapId);
	}

	// 10. order: each map moved to every place, keeping a move that gains (Deadweight keeps the queue's order)
	at(9);
	for (let i = 0; mode !== 'dead' && i < best.entries.length; i++) {
		for (let j = 0; j < best.entries.length; j++) {
			if (i === j) continue;
			at(9, (i * best.entries.length + j) / (best.entries.length ** 2), best.entries[i].title);
			const entries = [...best.entries];
			const [m] = entries.splice(i, 1);
			entries.splice(j, 0, m);
			const t = await evaluate(entries);
			if (better(t, best)) best = t;
		}
	}

	// 11. final: your queue and the winner forecast again (from the samples, now all taken)
	at(10);
	const finalBase = await evaluate(queue.entries);
	const finalBest = queueKey(best.entries).join(',') === queueKey(queue.entries).join(',') ? finalBase : await evaluate(best.entries);
	at(10, 1);
	saveCache();
	const strip = ({ entries, score, xp, samples, peakAt, xpToPeak, held, leaveAt, tier, val, bySkill }) => ({ entries, score, xp, samples, peakAt, xpToPeak, held, leaveAt, tier, val, bySkill });
	// New playlist: the one built, whatever your queue gives (the summary shows which is better)
	return { base: strip(finalBase), best: strip(fresh || order(finalBest, finalBase) <= 0 ? finalBest : finalBase), ranked, coolers, row, tried, cost, zone, holds, label: String(queue.label || ''), counted: goals, fresh,
		strain: { hours, knots: prep.knots, now: { t: 0, minutes: prep.startMinutes, bar: prep.nowBar, stage: stageOf(prep.nowBar) } } };
}
