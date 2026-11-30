// The plays ahead, one row each (repeats and loops included): the map's number in the queue, its song over its
// difficulty, its XP, how much of it strains you, and the bar after it with the game's arrows (‹ cools on the
// left, › warms on the right). Behind each row, its map's background, blurred and dimmed (Map backgrounds setting).
// A row clicked: the others fold away and its map's XP breakdown opens under it, as on the XP page's Per Map.

import { type CSSProperties, type ReactNode, useRef } from 'react';
import { TEXT } from '../../text.js';
import { backdrop, useBackground } from '../background.js';
import { MapDetail, queueTotals } from './MapDetail.js';
import { Xp } from './Xp.js';
import { durText, lengthText, mapParts, pctText } from '../format.js';
import { useFitRows, useFoldList, useLinger, useStepScroll } from '../motion.js';
import { type Store, useStore } from '../store.js';
import { zoneOf } from '../zones.js';

/** A row's height (QueueForecast.css --row). */
const ROW = 46;

const Row = ({ store, children, beatmapId, on, onPick }: { store: Store, children: ReactNode, beatmapId?: number, on: boolean, onPick: () => void }) => {
	const bg = backdrop(useBackground(store, beatmapId), on ? 'row picked' : 'row');
	return (
		<div {...bg} role="button" tabIndex={0} aria-expanded={on} onClick={onPick}
			onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } }}>{children}</div>
	);
};

export const QueueForecast = ({ store }: { store: Store }) => {
	const f = useStore(store, (s) => s.forecast);
	const unit = useStore(store, (s) => s.settings.rateUnit);
	const list = useRef<HTMLDivElement>(null);
	const { picked, pick: choose, gone, open } = useFoldList<number>(list);
	useStepScroll(list, !!f);
	// the list fills the window below it, in whole rows
	useFitRows(list, ROW, 5, !!f);
	// the breakdown stays drawn while it folds shut
	const shownDetail = useLinger(picked);
	if (!f) return null;
	const maps = f.xp.maps.filter((m) => m.xp > 0);
	const totals = queueTotals(maps);
	const pick = (i: number) => choose(picked === i ? null : i);
	const shown = f.plays.slice(0, Math.min(200, Math.max(20, f.loop.plays * 2 + 5)));
	const cols = TEXT.overview.cols;

	return (
		<div className="card queue">
			<div className="card-head">
				<span className="card-title">{TEXT.overview.queue}</span>
				{f.loop.sec > 0 && <span className="muted">{TEXT.overview.loop(f.loop.plays, durText(f.loop.sec))}</span>}
			</div>
			<div className="row row-head">
				<span>{cols.number}</span><span>{cols.map}</span><span>{cols.xp}</span><span>{cols.strain}</span><span className="bar-head">{cols.bar}</span>
			</div>
			<div className={open ? 'rows one' : 'rows'} ref={list}>
				{shown.map((p, i) => {
					const warm = p.trend > 0, cool = p.trend < 0;
					const { title, difficulty } = mapParts(p.title);
					const on = picked === i;
					const m = shownDetail === i ? maps.find((x) => x.entry === p.entry) : undefined;
					return (
						<div key={i} data-key={i} className={(on ? 'map-item on' : picked === null ? 'map-item' : 'map-item off') + gone(i)} style={{ '--i': i } as CSSProperties}>
						<div className="map-fold"><div>
						<Row store={store} beatmapId={p.beatmapId} on={on} onPick={() => pick(i)}>
							<span className="muted">{p.entry + 1}</span>
							<span className="map-cell" title={p.title}>
								<span className="ellipsis">{title}{p.passed ? '' : <span className="error"> · {TEXT.overview.failed}</span>}</span>
								{difficulty && <span className="ellipsis muted">{difficulty}</span>}
							</span>
							<span><Xp value={p.xp} /></span>
							<span>{lengthText(p.strained)} <span className="muted">/ {lengthText(p.lengthMin)}</span></span>
							<span className="bar-cell" title={warm ? TEXT.overview.heats : cool ? TEXT.overview.cools : undefined}>
								<span className="arrows cool">{cool ? '‹'.repeat(-p.trend) : ''}</span>
								<span style={{ color: zoneOf(p.bar).color }}>{pctText(p.bar)}</span>
								<span className="arrows warm">{warm ? '›'.repeat(p.trend) : ''}</span>
							</span>
						</Row>
						</div></div>
						<div className="map-fold detail"><div>{m && <MapDetail m={m} unit={unit} hours={f.hours} all={totals.all} avg={totals.avg} />}</div></div>
						</div>
					);
				})}
			</div>
			{picked !== null && <button type="button" className="btn-outline map-back" onClick={() => choose(null)}>← {TEXT.xp.allMaps}</button>}
		</div>
	);
};
