// The Jam page's numbers: for each queue map that gives Speed Jam or Memory XP, the next plays of it (Tries now, then
// one more each), simulated one by one at the strain each play is forecast at, with the bonuses in (Speed Jam takes
// the play's mindblock, Memory never does); and the check against your real plays of it, play by play, at the Tries
// each one had (the calibration simulates each real play again as it was played).

import { forecast, saveCache } from './forecast.js';
import { num } from './game.js';
import { gainsOf, prepareScan } from './scan.js';

/**
 * @typedef {{ tries: number, speedjam: number, memory: number }} JamPlay
 * @typedef {{ tries: number, at: number, real: { speedjam: number, memory: number }, sim: { speedjam: number, memory: number } }} JamReal
 * @typedef {{ beatmapId: number, title: string, share: number, start: number, next: JamPlay[], real: JamReal[] }} JamMap
 */

/**
 * @param {{ api: any, hours: number, runs: number, characterId?: number, playlistId?: number, count: number, signal: AbortSignal,
 *   onProgress: (p: { done: number, text?: string }) => void }} o
 * @returns {Promise<JamMap[]>}
 */
export async function runJam({ api, hours, runs, characterId = 0, playlistId = 0, count, signal, onProgress }) {
	onProgress({ done: 0 });
	const { queue, ctx } = await prepareScan({ api, hours, runs, quick: true, characterId, playlistId, onProgress: () => {} });
	const r = await forecast(queue, { ...ctx, quick: true }, () => {}, signal);
	const gain = await gainsOf(r, queue);
	/** A simulator answer's Speed Jam and Memory with the bonuses in, as play `like` takes them (its mindblock). */
	const withBonus = (xp, like) => {
		const p = { xp: xp || {}, block: like.block ?? 1, entry: like.entry };
		return { speedjam: gain(p, 'speedjam'), memory: gain(p, 'memory') };
	};
	const maps = [];
	const seen = new Set();
	const todo = r.plays.filter((p) => {
		const id = queue.entries[p.entry].beatmapId;
		if (seen.has(id) || !(num(p.xp.speedjam) + num(p.xp.memory) > 0)) return false;
		seen.add(id);
		return true;
	});
	for (let m = 0; m < todo.length; m++) {
		const first = todo[m];
		const entry = queue.entries[first.entry];
		const id = entry.beatmapId;
		const own = r.plays.filter((q) => queue.entries[q.entry].beatmapId === id);
		const start = Math.max(0, Math.round(num(r.memory[id])));
		const next = [];
		for (let k = 0; k < count; k++) {
			if (signal.aborted) throw new DOMException('stopped', 'AbortError');
			onProgress({ done: (m + k / count) / todo.length, text: entry.title });
			// each play at the strain the forecast has it at (past the forecast's plays of it, the last one's)
			const q = own[Math.min(k, own.length - 1)];
			const answer = await r.simulate(entry, q.before, start + k, true);
			next.push({ tries: start + k, ...withBonus(answer && answer.xp, q) });
		}
		const total = Object.values(first.xp).reduce((t, v) => t + num(v), 0);
		// your real plays of it, as the calibration simulated them again (at the Tries each one had)
		const real = ((r.calib && r.calib.detail) || []).filter((d) => d.beatmapId === id).map((d) => ({
			tries: num(d.tries), at: num(d.playedAt),
			real: { speedjam: num(d.real.speedjam), memory: num(d.real.memory) },
			sim: withBonus(d.sim, { block: d.block, entry: first.entry }),
		})).sort((a, b) => a.tries - b.tries);
		maps.push({ beatmapId: id, title: entry.title, share: total > 0 ? (num(first.xp.speedjam) + num(first.xp.memory)) / total : 0, start, next, real });
	}
	saveCache();
	onProgress({ done: 1 });
	return maps;
}
