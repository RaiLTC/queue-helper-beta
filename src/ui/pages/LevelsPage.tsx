// The Levels page: the overall level and its rebirth on top, then each skill's level, its XP an hour from this queue,
// when it can prestige and a bar to it. The bar fills to the level now and, lighter, to where the queue takes it in
// the look-ahead; under each piece its end level, with the time it's reached. A skill's row opens to where its level
// will be, its XP, and the maps it comes from.

import { type CSSProperties, Fragment, useState } from 'react';
import { type Progress, progressOf, rebirthLevel } from '../../core/levels.js';
import { gainLevels } from '../../core/rules/fatigue.js';
import { readRoutes, routeFor, simulateRoute } from '../../core/rules/routes.js';
import type { Forecast, Play } from '../../core/scan.js';
import type { Settings } from '../../settings.js';
import { TEXT } from '../../text.js';
import { backdrop, useBackground } from '../background.js';
import { Switch } from '../components/controls.js';
import { HotTime } from '../components/HotTime.js';
import { durShort, mapParts, xpText } from '../format.js';
import { Xp } from '../components/Xp.js';
import { SkillIcon, colorOf, nameOf } from '../skills.js';
import { type Store, useStore } from '../store.js';

const T = TEXT.levels;
/** The times the opened row tells the level at, as far as the look-ahead goes. */
const PACE_HOURS = [1, 3, 6, 12, 24];

/** A long wait: up to the look-ahead as it is, past it with a ~ (it assumes the queue keeps going); past a day in days
 *  and hours, past a month in months and days, past a year in years and months (a month 30 days, a year 365). */
const waitText = (sec: number, span: number): string => {
	if (!Number.isFinite(sec)) return '–';
	if (sec < 86400) return `${sec > span + 1 ? '~' : ''}${durShort(sec)}`;
	const h = Math.round(sec / 3600), d = Math.floor(h / 24);
	if (d < 30) return `~${d}d${h - d * 24 ? ` ${h - d * 24}h` : ''}`;
	if (d < 365) { const mo = Math.floor(d / 30); return `~${mo}mo${d - mo * 30 ? ` ${d - mo * 30}d` : ''}`; }
	const y = Math.floor(d / 365), mo = Math.floor((d - y * 365) / 30);
	return `~${y}y${mo ? ` ${mo}mo` : ''}`;
};

/** The bar: a piece between each pair of marks, filled to the level now and, lighter, to where the queue takes it. */
/** A route's purchase: upgrade #k, at which level, when (seconds from now). */
type Upgrade = { k: number, level: number, at: number };

const LevelBar = ({ p, color, soon, upgrade, span }: { p: Progress, color: string, soon: boolean, upgrade?: Upgrade, span?: number }) => {
	const n = p.marks.length - 1;
	// times only where they fit: on the furthest mark the queue reaches and on the goal; the other marks it reaches
	// just light up, their time on hover
	// where a level sits along the whole bar (0-1), and as a CSS left (the pieces have 3px gaps between them)
	const along = (lv: number) => { for (let k = 0; k < n; k++) if (lv < p.marks[k + 1]! || k === n - 1) return Math.max(0, Math.min(1, (k + Math.max(0, Math.min(1, (lv - p.marks[k]!) / (p.marks[k + 1]! - p.marks[k]!)))) / n)); return 1; };
	const leftAt = (x: number) => `calc((100% - ${(n - 1) * 3}px) * ${x.toFixed(4)} + ${Math.min(n - 1, Math.floor(x * n))* 3}px)`;
	const reached = p.marks.filter((m) => p.markAt[m] !== undefined);
	const timed = new Set([reached[reached.length - 1], p.need]);
	return (
		<div className={upgrade ? 'lv-bar has-up' : 'lv-bar'} style={{ '--c': color } as CSSProperties}>
			<span className="lv-mark first">{p.marks[0]}</span>
			{/* reaching prestige in the look-ahead: one glowing outline round the whole forecast, from now to the prestige */}
			{soon && <span className="lv-span" style={{ left: leftAt(along(p.start)), right: 0 }} />}
			{Array.from({ length: n }, (_, k) => {
				const a = p.marks[k]!, b = p.marks[k + 1]!;
				const now = Math.max(0, Math.min(1, (p.start - a) / (b - a)));
				// filled (lighter) to the highest level the queue takes it to: with a route, upgrades take levels off later on
				const end = Math.max(0, Math.min(1, (Math.min(p.peak, b) - a) / (b - a)));
				const at = p.markAt[b];
				const last = k === n - 1;
				// a piece this queue completes within the look-ahead shines; the prestige piece glows pink
				// a level the queue reaches in the look-ahead (its time is known) pulses, even if an upgrade takes it back off
				const reached = now < 1 && (end >= 1 || p.markAt[b] !== undefined);
				// reaching prestige in the look-ahead: its whole forecast is striped, the prestige piece outlined too
				const cls = last && soon ? ' goal' : soon && end > now ? ' path' : reached ? ' done' : '';
				return (
					<div className="lv-cell" key={b}>
						{/* the route's next upgrade, if it falls in this piece (a mark between two pieces belongs to the one it ends): a white
						    tick, its number and when above it */}
						{upgrade && (k === 0 ? upgrade.level >= a - 1e-9 : upgrade.level > a + 1e-9) && upgrade.level <= b + 1e-9 && (
							<span className="lv-up" style={{ left: `${((upgrade.level - a) / (b - a)) * 100}%` }} title={`${T.upgradeAt(upgrade.k, upgrade.level.toFixed(2))} · ${waitText(upgrade.at, span ?? 0)}`}>
								<span className="lv-up-label">#{upgrade.k} · {upgrade.at <= 0 ? T.ready : waitText(upgrade.at, span ?? 0)}</span>
							</span>
						)}
						<div className={`lv-seg${cls}`} style={{ '--k': k } as CSSProperties}>
							{end > now && <i className="gain" style={{ left: `${now * 100}%`, width: `${(end - now) * 100}%` }} />}
							<i className="now" style={{ width: `${now * 100}%` }} />
						</div>
						<span className={`lv-mark${at !== undefined ? ' when' : ''}${last && b === p.need ? ' goal' : ''}`} title={at !== undefined ? durShort(at) : undefined}>
							{b}{at !== undefined && timed.has(b) && <span className={last && soon && b === p.need ? 'lv-t-goal' : 'lv-t-up'}> · <HotTime text={durShort(at)} /></span>}
						</span>
					</div>
				);
			})}
		</div>
	);
};

/** When the goal comes: Ready, a time within the look-ahead (bold), or past it at the same pace (~). */
const GoalTime = ({ p, span }: { p: Progress, span: number }) => {
	if (p.readyAt === 0) return <span className="lv-ready">{T.ready}</span>;
	if (!Number.isFinite(p.readySec)) return <span className="muted">–</span>;
	return p.readyAt !== undefined
		? <b className="lv-soon"><HotTime text={durShort(p.readySec)} /></b>
		: <span title={T.keepPlaying}><HotTime text={waitText(p.readySec, span)} /></span>;
};

/** One map's share of a skill's XP, its background behind it. */
const MapShare = ({ store, id, title, xp, of, color }: { store: Store, id: number, title: string, xp: number, of: number, color: string }) => {
	const { title: song, difficulty } = mapParts(title);
	return (
		<div {...backdrop(useBackground(store, id), 'lv-map')}>
			<span className="ellipsis" title={title}>{song}{difficulty && <span className="muted"> · {difficulty}</span>}</span>
			<span className="lv-map-bar"><i style={{ transform: `scaleX(${xp / (of || 1)})`, background: color }} /></span>
			<span className="muted">{Math.round((xp / (of || 1)) * 100)}%</span>
		</div>
	);
};

const Detail = ({ store, f, id, p, gainOf, upgrade }: { store: Store, f: Forecast, id: string, p: Progress, gainOf: (pl: Play, sk: string) => number, upgrade?: string }) => {
	const span = f.hours * 3600;
	const hours = PACE_HOURS.filter((h) => h < f.hours);
	const byMap = new Map<number, { title: string, xp: number }>();
	for (const play of f.plays) {
		const v = gainOf(play, id);
		if (!v) continue;
		const m = byMap.get(play.beatmapId) ?? { title: play.title, xp: 0 };
		m.xp += v;
		byMap.set(play.beatmapId, m);
	}
	const maps = [...byMap.entries()].sort((a, b) => b[1].xp - a[1].xp);
	const top = maps.slice(0, 4), rest = maps.slice(4);
	const plays = f.plays.filter((pl) => gainOf(pl, id) > 0).length;
	return (
		<div className="lv-detail">
			<div>
				<div className="lv-dh">{T.pace}</div>
				<div className="lv-kv">
					<span className="muted">{T.now}</span><span>{p.start.toFixed(2)}</span>
					{hours.map((h, k) => <Fragment key={h}><span className="muted">{T.after(durShort(h * 3600))}</span><span>{p.atHours[k]!.toFixed(2)}</span></Fragment>)}
					<span className="muted">{T.after(durShort(span))}</span><span>{p.end.toFixed(2)}</span>
				</div>
			</div>
			<div>
				<div className="lv-dh">{T.xp}</div>
				<div className="lv-kv">
					<span className="muted">{T.perHour}</span><span>{p.perH > 0 ? <Xp value={p.perH} /> : '–'}</span>
					<span className="muted">{T.perPlay}</span><span>{plays ? <Xp value={p.cum / plays} /> : '–'}</span>
					{f.loop.sec > 0 && <><span className="muted">{T.perLoop}</span><span><Xp value={(p.perH * f.loop.sec) / 3600} /></span></>}
					<span className="muted">{T.within(durShort(span))}</span><span><Xp value={p.cum} /></span>
					<span className="muted">{T.toGoal}</span><span>{p.toGo ? <Xp value={p.toGo} /> : '–'}</span>
					{upgrade !== undefined && upgrade !== '' && <><span className="muted">{T.nextUpgrade}</span><span>{upgrade}</span></>}
				</div>
			</div>
			<div className="lv-maps">
				<div className="lv-dh">{T.maps}</div>
				{top.length ? top.map(([mid, m]) => <MapShare key={mid} store={store} id={mid} title={m.title} xp={m.xp} of={p.cum} color={colorOf(id)} />)
					: <div className="muted">{T.none}</div>}
				{rest.length > 0 && <div className="muted lv-more">{T.other(rest.length)}</div>}
			</div>
		</div>
	);
};

export const LevelsPage = ({ store, onSettings }: { store: Store, onSettings: (patch: Partial<Settings>) => void }) => {
	const f = useStore(store, (s) => s.forecast);
	const unsupported = useStore(store, (s) => s.unsupported);
	const follow = useStore(store, (s) => s.settings.followRoutes);
	const [open, setOpen] = useState<string | null>(null);
	if (unsupported) return <div className="card empty">{(TEXT.errors.noForecast as (m: string) => string)(unsupported)}</div>;
	if (!f || !f.character) return <div className="card empty">{TEXT.overview.start}</div>;

	const span = f.hours * 3600;
	const hours = PACE_HOURS.filter((h) => h < f.hours);
	// a play's XP for a skill: the simulator's, or, for a map played enough lately, scaled to what it really gives
	const measured = f.measured ?? {};
	const gainOf = (pl: Play, sk: string) => (pl.gains[sk] ?? 0) * (measured[pl.beatmapId]?.ratio[sk] ?? 1);
	const mapIds = [...new Set(f.plays.map((pl) => pl.beatmapId))];
	const fromPlays = mapIds.filter((id) => measured[id] && Object.keys(measured[id]!.ratio).length).length;
	// the route add-on's routes: null when it isn't installed (then there's no switch)
	const routes = readRoutes();
	const useRoutes = !!routes && follow;

	const rows = f.character.skills.map((s) => {
		const need = 100 + s.prestige;
		const base = (pl: Play) => gainOf(pl, s.id);
		const route = useRoutes ? routeFor(routes, s.id, s.prestige) : [];
		// following the route: upgrades bought on the way (the level drops, the XP comes faster)
		const sim = useRoutes && route.length ? simulateRoute({
			plays: f.plays, gainOf: base, L0: s.level, x0: s.xp, upgrades: s.upgrades, overdrive: s.overdrive, prestige: s.prestige,
			route, odPct: s.odPct, need, basePerH: (f.plays.reduce((t, pl) => t + base(pl), 0) / span) * 3600, spanSec: span,
		}) : null;
		const steps = f.plays.map((pl) => ({ t: pl.end, xp: base(pl) * (sim?.ratioOf.get(pl) ?? 1) }));
		const p = progressOf({ level: s.level, xp: s.xp, need, steps, spanSec: span, hours });
		if (sim) {
			// the level drops at each upgrade, so where it is and when it gets somewhere come from the route's run
			const samples = sim.samples as { t: number, level: number }[];
			p.end = sim.endLevel; p.peak = Math.max(p.start, ...samples.map((q) => q.level)); p.readyAt = sim.readyAt; p.readySec = sim.readySec ?? Infinity; p.toGo = 0;
			p.markAt = {};
			for (const m of p.marks) { const hit = m > p.start ? samples.find((q) => q.t > 0 && q.level >= m) : undefined; if (hit) p.markAt[m] = hit.t; }
			p.atHours = hours.map((h) => { let lv = samples[0]!.level; for (const q of samples) { if (q.t <= h * 3600 + 1e-6) lv = q.level; else break; } return lv; });
		}
		const next = sim?.events[0] as Upgrade | undefined;
		return { s, p, next, sim, route };
	});
	const total = rows.reduce((t, r) => t + r.p.perH, 0);
	// the overall level: every skill's lifetime XP together
	const lifetime = f.character.skills.reduce((t, s) => t + s.lifetime, 0);
	const ov = gainLevels(0, 0, lifetime);
	const rebirth = rebirthLevel(f.character.generation);
	const allSteps = f.plays.map((pl) => ({ t: pl.end, xp: f.character.skills.reduce((t, s) => t + gainOf(pl, s.id), 0) }));
	const overall = progressOf({ level: ov.level, xp: ov.xp, need: rebirth, steps: allSteps, spanSec: span, hours, overall: true });

	return (
		<>
			<div className="card lv-overall">
				<div className="lv-ov-line">
					<span className="lv-ov-level"><span className="muted">{T.overall}</span> <b>{T.lv} {overall.start.toFixed(2)}</b></span>
					<span><b>{overall.perH > 0 ? <Xp value={overall.perH} /> : '–'}</b> <span className="muted">{T.perHour}</span></span>
					<span title={T.keepPlaying}><span className="muted">{T.nextLevel}</span> {Number.isFinite(overall.nextSec) ? (overall.nextSec <= span ? <b className="lv-t-up"><HotTime text={durShort(overall.nextSec)} /></b> : <HotTime text={waitText(overall.nextSec, span)} />) : '–'}</span>
					<span title={`${T.rebirthAt(rebirth)}${overall.toGo ? ` · ${T.xpToGo(xpText(overall.toGo))}` : ''}`}>
						{overall.start >= rebirth ? <span className="lv-ready">{T.pastRebirth}</span> : <><span className="muted">{T.rebirth}</span> <GoalTime p={overall} span={span} /></>}
					</span>
				</div>
				<LevelBar p={overall} color="var(--a)" soon={overall.readyAt !== undefined && overall.readyAt > 0} />
			</div>
			<div className="card lv-skills">
				<div className="lv-tools">
					<span className="muted" title={T.sourceHelp}>{fromPlays ? T.source(fromPlays, mapIds.length) : T.sourceSim}</span>
					{routes && (
						<label className="lv-routes" title={T.routesHelp}>
							<span>{T.routes}</span>
							<Switch label={T.routes} on={follow} onChange={(v) => onSettings({ followRoutes: v })} />
						</label>
					)}
				</div>
				<div className="lv-row lv-head"><span>{T.skill}</span><span>{T.perHour}</span><span>{T.prestige}</span><span>{T.bar}</span></div>
				{rows.map(({ s, p, next, sim, route }, i) => {
					const isOpen = open === s.id;
					const soon = p.readyAt !== undefined && p.readyAt > 0;
					return (
						<div key={s.id} className={isOpen ? 'lv-item open' : 'lv-item'} style={{ '--i': i } as CSSProperties}>
							<button type="button" className="lv-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)}
								title={`${T.prestigeAt(p.need)}${p.toGo ? ` · ${T.xpToGo(xpText(p.toGo))}` : ''}`}>
								<span className="lv-skill"><SkillIcon id={s.id} /><span className="lv-name"><span className="ellipsis">{nameOf(s.id)}</span><span className="muted">{T.lv} {p.start.toFixed(2)}</span></span></span>
								<span>{p.perH > 0 ? <><b><Xp value={p.perH} /></b> <span className="muted">{Math.round((p.perH / (total || 1)) * 100)}%</span></> : <span className="muted">–</span>}</span>
								<span><GoalTime p={p} span={span} /></span>
								<LevelBar p={p} color={colorOf(s.id)} soon={soon} upgrade={next} span={span} />
							</button>
							{isOpen && <Detail store={store} f={f} id={s.id} p={p} gainOf={gainOf}
								upgrade={useRoutes ? (next ? `${T.upgradeAt(next.k, next.level.toFixed(2))} · ${next.at <= 0 ? T.ready : waitText(next.at, span)}` : sim ? T.routeDone : route.length ? '' : T.noRoute(s.prestige)) : undefined} />}
						</div>
					);
				})}
			</div>
			<div className="lv-legend muted">
				<span><i className="sw now" />{T.legendNow}</span><span><i className="sw gain" />{T.legendGain}</span><span><i className="sw level" />{T.legendLevel}</span><span><i className="sw goal" />{T.legendSoon}</span>
				{useRoutes && <span><i className="sw up" />{T.legendUpgrade}</span>}
			</div>
		</>
	);
};
