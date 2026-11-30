// Suggest's change list: your queue in its order, each map with what the suggestion did to it.

/**
 * @typedef {{ beatmapId: number, lockedRate?: number, repeat: number, title: string }} Entry
 * @typedef {{ kind: 'same' | 'moved' | 'swap' | 'dropped' | 'new', from?: Entry, to?: Entry, now?: number }} Change
 *   `from`: the map in your queue; `to`: the map in the suggestion (the same one, or the one taking its place);
 *   `now`: its place in the suggestion (1 first)
 */

const keyOf = (e) => `${e.beatmapId}@${e.lockedRate ?? ''}`;

/**
 * Your queue in its order, each map with what the suggestion did to it: kept as it was (its repeats may change), moved,
 * swapped for a new map, dropped; then any new maps. A map kept is matched to the same map (and rate) in the
 * suggestion; the fewest kept maps that explain the new order are marked moved (the rest only shifted). Going down
 * your queue, each dropped map is paired with the next new map as a swap; drops or new maps left over stand alone.
 * @param {Entry[]} base  your queue
 * @param {Entry[]} best  the suggestion
 * @returns {Change[]}
 */
export function changesOf(base, best) {
  const used = new Set();
  const match = base.map((e) => {
    const j = best.findIndex((x, k) => !used.has(k) && keyOf(x) === keyOf(e));
    if (j >= 0) used.add(j);
    return j;
  });
  // kept maps in your order: the longest run already in the suggestion's order stays, the others moved
  const kept = match.map((j, i) => ({ i, j })).filter((x) => x.j >= 0);
  const tails = [], prev = [];
  kept.forEach((x, k) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (kept[tails[mid]].j < x.j) lo = mid + 1; else hi = mid; }
    prev[k] = lo ? tails[lo - 1] : -1;
    tails[lo] = k;
  });
  const inOrder = new Set();
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) inOrder.add(kept[k].i);
  const added = best.filter((_, k) => !used.has(k));
  /** @type {Change[]} */
  const out = base.map((e, i) => {
    const j = match[i];
    if (j < 0) { const to = added.shift(); return to ? { kind: 'swap', from: e, to } : { kind: 'dropped', from: e }; }
    return { kind: inOrder.has(i) ? 'same' : 'moved', from: e, to: best[j], now: j + 1 };
  });
  return [...out, ...added.map((to) => ({ kind: 'new', to }))];
}
