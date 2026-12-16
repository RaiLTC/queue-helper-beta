// The XP page: a quick overview (the XP rate, over the look-ahead, per loop, medals and genetics), then a
// breakdown per skill or per map. Every rate follows the Per hour / minute / second choice.

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import type { MapXp, SkillXp, XpSummary } from '../../core/scan.js';
import type { RateUnit, Settings, XpView } from '../../settings.js';
import { TEXT } from '../../text.js';
import { Segmented } from '../components/controls.js';
import { Icon, Times, isIcon } from '../components/Icon.js';
import { Xp } from '../components/Xp.js';
import { MapDetail } from '../components/MapDetail.js';
import { SkillName, colorOf, nameOf } from '../skills.js';
import { backdrop, useBackground } from '../background.js';
import { durText, mapParts, xpText } from '../format.js';
import { useCountUp, useCounting, useFoldList, useLinger, useStepScroll } from '../motion.js';
import { type Store, useStore } from '../store.js';
import { LEARNED_PLAYS } from '../../core/forecast.js';

const T = TEXT.xp;
const SECONDS: Record<RateUnit, number> = { h: 3600, m: 60, s: 1 };
const RATE_LABEL: Record<RateUnit, string> = { h: T.perHour, m: T.perMinute, s: T.perSecond };
/** Above this far apart, the simulator and your plays disagree (amber). */
const OFF_LIMIT = 0.25;
/** A number that counts up to its value when it appears or changes. */
const Count = ({ value, format, animate }: { value: number, format: (v: number) => string, animate: boolean }) => <>{format(useCountUp(value, animate))}</>;

/** XP as a rate: small rates per second keep a decimal. */
const rateText = (xp: number, span: number, unit: RateUnit) => {
	const v = (xp / span) * SECONDS[unit];
	return v >= 1000 ? xpText(v) : v >= 10 ? String(Math.round(v)) : v.toFixed(1);
};
const xpLabel = (v: number) => <><Times />{v.toFixed(2)}</>;

const Stat = ({ label, children }: { label: string, children: ReactNode }) => (
	<div className="card stat"><div className="muted">{label}</div><div className="stat-value">{children}</div></div>
);

const SkillTable = ({ xp, unit, hours }: { xp: XpSummary, unit: RateUnit, hours: number }) => {
	const all = xp.skills.reduce((t, s) => t + s.total, 0) || 1;
	const top = Math.max(...xp.skills.map((s) => s.total), 1);
	const order = [...xp.skills].sort((a, b) => b.total - a.total);
	return (
		<div className="card">
			<div className="xp-row xp-skill xp-head"><span>{T.skill}</span><span /><span>{RATE_LABEL[unit]}</span><span>{T.inH(hours)}</span><span>{T.share}</span></div>
			{order.map((s, k) => (
				<div className="xp-row xp-skill" key={s.id} style={{ '--i': k } as CSSProperties}>
					<SkillName id={s.id} />
					<span className="xp-bar"><i style={{ transform: `scaleX(${s.total / top})`, background: colorOf(s.id) }} /></span>
					<span><Xp value={(s.total / xp.span) * SECONDS[unit]}>{rateText(s.total, xp.span, unit)}</Xp></span>
					<span><Xp value={s.total} /></span>
					<span className="muted">{Math.round((s.total / all) * 100)}%</span>
				</div>
			))}
		</div>
	);
};

/** Below this far under the queue's XP a minute, a map is dead weight. */
const DEAD_WEIGHT = -0.25;

/** One map: its song over its difficulty with the skills it trains most, its numbers, and its XP by skill as a strip
 *  along the bottom. Its background sits behind it, like in Queue Forecast. */
/** "2.5m", "989k", "2,500,000": a number of XP; null when it isn't one. */
const parseXp = (text: string): number | null => {
	const m = text.trim().toLowerCase().replace(/[\s,]/g, '').match(/^(\d+(?:\.\d+)?)([kmb]?)$/);
	if (!m) return null;
	const v = Number(m[1]) * ({ '': 1, k: 1e3, m: 1e6, b: 1e9 } as Record<string, number>)[m[2]!]!;
	return v > 0 ? v : null;
};

/** Manual Input: a map's XP a play, typed in place of the number (empty: Automatic's, shown greyed). Kept on Enter or
 *  leaving the field; clicks and keys stay in it, so the row doesn't open. */
const ManualField = ({ value, auto, onSet }: { value: number | undefined, auto: number, onSet: (v: number | null) => void }) => {
	const [text, setText] = useState(value ? xpText(value) : '');
	useEffect(() => setText(value ? xpText(value) : ''), [value]);
	const keep = () => { const v = text.trim() ? parseXp(text) : null; if (v !== (value ?? null)) onSet(v); else setText(value ? xpText(value) : ''); };
	return (
		<input className={value ? 'pp-field set' : 'pp-field'} inputMode="decimal" aria-label={T.manualLabel} placeholder={xpText(auto)} value={text}
			onChange={(e) => setText(e.currentTarget.value)} onBlur={keep} onClick={(e) => e.stopPropagation()}
			onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(value ? xpText(value) : ''); e.currentTarget.blur(); } }} />
	);
};

type Manual = { mode: Settings['xpSource'], manual: Record<string, number>, onSet: (key: string, v: number | null) => void };

const MapRow = ({ store, m, i, unit, avg, all, picked, onPick, src }: { store: Store, m: MapXp, i: number, unit: RateUnit, avg: number, all: number, picked: boolean, onPick: () => void, src: Manual }) => {
	const { title, difficulty } = mapParts(m.title);
	const rate = m.minutes > 0 ? m.xp / m.minutes : 0;
	const vs = avg > 0 ? rate / avg - 1 : 0;
	const dead = vs <= DEAD_WEIGHT;
	const skills = Object.entries(m.skills).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
	// the map's own rate while it plays: XP a minute of it, shown in the page's unit
	const shown = rate * (SECONDS[unit] / 60);
	const bg = backdrop(useBackground(store, m.beatmapId), 'map-row');
	return (
		<div className={`${bg.className}${picked ? ' picked' : ''}`} style={{ ...bg.style, '--i': i } as CSSProperties} role="button" tabIndex={0} aria-expanded={picked}
			onClick={onPick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } }}>
			<span className="map-cell">
				<span className="ellipsis" title={m.title}>{title}</span>
				<span className="map-sub">
					{difficulty && <span className="ellipsis muted">{difficulty}</span>}
					{dead && <span className="tag dead" title={T.deadWeightHelp}>{T.deadWeight}</span>}
				</span>
			</span>
			<span className="map-skills" title={`${T.topSkills}: ${skills.slice(0, 3).map(([id]) => nameOf(id)).join(', ')}`}>
				{skills.slice(0, 3).map(([id]) => isIcon(id) && <span key={id} className="skill-icon" style={{ color: colorOf(id) }}><Icon name={id} /></span>)}
			</span>
			<span>{m.plays}</span>
			<span>{src.mode === 'manual'
				? <ManualField value={src.manual[m.key]} auto={m.autoXp / Math.max(1, m.plays)} onSet={(v) => src.onSet(m.key, v)} />
				: <span className="pp" title={m.source ? (m.source.from === 'plays' ? T.fromPlays(m.source.n) : m.source.from === 'sim' ? T.fromSim(m.source.n, LEARNED_PLAYS) : T.fromEstimate) : undefined}>
					{m.source && <span className={`pp-dot ${m.source.from}`} aria-hidden="true" />}<Xp value={m.xp / Math.max(1, m.plays)} />
				</span>}</span>
			<span><Xp value={shown}>{shown >= 1000 ? xpText(shown) : shown >= 10 ? String(Math.round(shown)) : shown.toFixed(1)}</Xp></span>
			<span className="muted">{Math.round((m.xp / (all || 1)) * 100)}%</span>
			<span className={dead ? 'error' : vs >= 0.05 ? 'good' : vs <= -0.05 ? 'warn' : 'muted'} title={T.vsQueueHelp}>{`${vs >= 0 ? '+' : '−'}${Math.round(Math.abs(vs) * 100)}%`}</span>
			<span className="map-strip" aria-hidden="true">{skills.map(([id, v]) => <i key={id} style={{ flexGrow: v, background: colorOf(id) }} />)}</span>
		</div>
	);
};

const MapTable = ({ store, xp, unit, hours, onSettings }: { store: Store, xp: XpSummary, unit: RateUnit, hours: number, onSettings: (patch: Partial<Settings>) => void }) => {
	const mode = useStore(store, (s) => s.settings.xpSource ?? 'auto');
	const manual = useStore(store, (s) => s.settings.manualXp ?? {});
	const src: Manual = { mode, manual, onSet: (key, v) => { const next = { ...manual }; if (v) next[key] = v; else delete next[key]; onSettings({ manualXp: next }); } };
	// a map picked: the others fold away and its breakdown opens; picked again (or All maps), everything comes back
	const listRef = useRef<HTMLDivElement>(null);
	const { picked, pick, gone, open } = useFoldList<number>(listRef);
	useStepScroll(listRef, xp.maps.length > 0);
	// the breakdown stays drawn while it folds shut
	const shownDetail = useLinger(picked);
	const maps = xp.maps.filter((m) => m.xp > 0);
	if (!maps.length) return <div className="card empty">{T.mapsNone}</div>;
	const all = maps.reduce((t, m) => t + m.xp, 0);
	const avg = all / Math.max(1e-9, maps.reduce((t, m) => t + m.minutes, 0));
	const order = [...maps].sort((a, b) => b.xp / Math.max(1e-9, b.minutes) - a.xp / Math.max(1e-9, a.minutes));
	return (
		<div className="card maps">
			<div className="xp-from">
				<Segmented<Settings['xpSource']> label={T.xpFrom} value={mode} options={(['auto', 'sim', 'learned', 'manual'] as const).map((k) => [k, T.sources[k]!])} onChange={(v) => onSettings({ xpSource: v })} />
				{T.sourceHelp[mode] && <span className="muted xp-from-help">{T.sourceHelp[mode]}</span>}
			</div>
			<div className="map-row map-head">
				<span>{T.map}</span><span /><span>{T.plays}</span><span>{T.perPlay}</span><span>{RATE_LABEL[unit]}</span><span>{T.share}</span><span>{T.vsQueue}</span>
			</div>
			<div className={open ? 'map-list one' : 'map-list'} ref={listRef}>
				{order.map((m, i) => {
					const on = picked === m.entry;
					return (
						<div key={m.entry} data-key={m.entry} className={(on ? 'map-item on' : picked === null ? 'map-item' : 'map-item off') + gone(m.entry)} style={{ '--i': i } as CSSProperties}>
							<div className="map-fold"><div>
								<MapRow store={store} m={m} i={i} unit={unit} avg={avg} all={all} picked={on} onPick={() => pick(on ? null : m.entry)} src={src} />
							</div></div>
							<div className="map-fold detail"><div>
								{shownDetail === m.entry && <MapDetail m={m} unit={unit} hours={hours} all={all} avg={avg} />}
							</div></div>
						</div>
					);
				})}
			</div>
			{picked !== null && <button type="button" className="btn-outline map-back" onClick={() => pick(null)}>← {T.allMaps}</button>}
		</div>
	);
};

const offOf = (s: SkillXp) => (s.checked && s.real > 0 && s.same > 0 ? s.real / s.same - 1 : null);

const Check = ({ xp, unit }: { xp: XpSummary, unit: RateUnit }) => {
	const checked = xp.skills.filter((s) => s.checked);
	const same = checked.reduce((t, s) => t + s.same, 0), real = checked.reduce((t, s) => t + s.real, 0);
	const off = same > 0 && real > 0 ? real / same - 1 : null;
	const status = !xp.mapsPlayed ? T.checkNone
		: off === null ? T.checkNone
			: Math.abs(off) <= OFF_LIMIT ? T.checkGood(Math.round(Math.abs(off) * 100), xp.mapsPlayed, xp.mapsTotal)
				: T.checkOff(Math.round(Math.abs(off) * 100), xp.mapsPlayed, xp.mapsTotal);
	// folded at first: its one-line result is in the header; it opens to the table. Opening scrolls the window down to
	// it; folding it again scrolls back to where the window was
	const [open, setOpen] = useState(false);
	// the table is drawn once it's first opened, then kept, so folding can slide it shut
	const [drawn, setDrawn] = useState(false);
	const card = useRef<HTMLDivElement>(null);
	const before = useRef(0);
	const smooth = (): ScrollBehavior => (card.current?.closest('.window.still') || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
	const scroller = () => card.current?.closest<HTMLElement>('.content') ?? null;
	const toggle = () => {
		const win = scroller();
		if (!open && win) before.current = win.scrollTop;
		if (!open) setDrawn(true);
		setOpen(!open);
	};
	const first = useRef(true);
	useEffect(() => {
		// not when the page first shows: only when it's opened or folded
		if (first.current) { first.current = false; return; }
		const win = scroller();
		if (!win) return;
		if (open) win.scrollTo({ top: win.scrollHeight, behavior: smooth() });
		else win.scrollTo({ top: before.current, behavior: smooth() });
	}, [open]);
	return (
		<div className={open ? 'card check open' : 'card check'} ref={card}>
			<button type="button" className="card-head check-head" aria-expanded={open} onClick={toggle}>
				<span className="card-title"><span className="check-chevron" aria-hidden="true"><Icon name="chevron" /></span>{T.check}</span>
				<span className={off !== null && Math.abs(off) > OFF_LIMIT ? 'muted warn' : 'muted'}>{status}</span>
			</button>
			{drawn && <div className="check-fold" aria-hidden={!open}><div className="check-body">
			<div className="xp-row xp-check xp-head"><span>{RATE_LABEL[unit]}</span><span>{T.simulator}</span><span>{T.withBonuses}</span><span>{T.yourPlays}</span><span>{T.offBy}</span></div>
			{xp.skills.map((s) => {
				const o = offOf(s);
				return (
					<div className="xp-row xp-check" key={s.id}>
						<SkillName id={s.id} />
						<span className="muted">{rateText(s.sim, xp.span, unit)}</span>
						<span>{rateText(s.total, xp.span, unit)}</span>
						{/* Speed Jam and Memory follow each map's Tries, so past plays can't check them: a dash */}
						<span>{!s.checked ? <span className="muted">–</span> : s.real > 0 ? rateText(s.real, xp.span, unit) : <span className="muted">{T.notPlayed}</span>}</span>
						<span className={o === null ? 'muted' : Math.abs(o) > OFF_LIMIT ? 'warn' : 'good'}>{o === null ? '–' : `${o >= 0 ? '+' : '−'}${Math.round(Math.abs(o) * 100)}%`}</span>
					</div>
				);
			})}
			</div></div>}
		</div>
	);
};

export const XpPage = ({ store, onSettings }: { store: Store, onSettings: (patch: Partial<Settings>) => void }) => {
	const f = useStore(store, (s) => s.forecast);
	const unit = useStore(store, (s) => s.settings.rateUnit);
	const view = useStore(store, (s) => s.settings.xpView);
	const unsupported = useStore(store, (s) => s.unsupported);
	const animate = useCounting(store);
	if (unsupported) return <div className="card empty">{(TEXT.errors.noForecast as (m: string) => string)(unsupported)}</div>;
	if (!f) return <div className="card empty">{TEXT.overview.start}</div>;
	const { xp } = f;
	const total = xp.skills.reduce((t, s) => t + s.total, 0);

	return (
		<>
			<div className="xp-stats">
				<Stat label={RATE_LABEL[unit]}><Xp value={(total / xp.span) * SECONDS[unit]}><Count value={(total / xp.span) * SECONDS[unit]} format={(v) => rateText(v * xp.span / SECONDS[unit], xp.span, unit)} animate={animate} /></Xp></Stat>
				<Stat label={T.inHours(f.hours)}><Xp value={total}><Count value={total} format={xpText} animate={animate} /></Xp></Stat>
				<Stat label={T.perLoop}>{xp.perLoop ? <Xp value={xp.perLoop}><Count value={xp.perLoop} format={xpText} animate={animate} /></Xp> : '–'}</Stat>
				<Stat label={T.medals}>{xp.medals ? xpLabel(xp.medals) : T.none}</Stat>
				<Stat label={T.genetics}>{xp.genetics ? (xp.genetics.min === xp.genetics.max ? xpLabel(xp.genetics.max) : <>{xpLabel(xp.genetics.min)}–{xp.genetics.max.toFixed(2)}</>) : T.none}</Stat>
			</div>
			<div className="card xp-switch">
				<Segmented<XpView> label={T.views} value={view} options={[['skill', T.bySkill], ['map', T.byMap]]} onChange={(v) => onSettings({ xpView: v })} />
				<Segmented<RateUnit> label={T.units} value={unit} options={[['h', T.perHour], ['m', T.perMinute], ['s', T.perSecond]]} onChange={(v) => onSettings({ rateUnit: v })} />
			</div>
			{view === 'skill'
				? (<><SkillTable xp={xp} unit={unit} hours={f.hours} /><Check xp={xp} unit={unit} /></>)
				: <MapTable store={store} xp={xp} unit={unit} hours={f.hours} onSettings={onSettings} />}
		</>
	);
};
