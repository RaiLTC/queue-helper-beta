// Suggest: what to build and its Mode, a goal, then Suggest (its steps run on the scan bar). The result: your queue's XP over
// the look-ahead against the suggested one's, the suggested queue (what's new, what's repeated more or less, what's
// dropped), saved as a playlist in one click, and the maps as they were ranked.

import { useMemo, useState } from 'react';
import { writePlaylist } from '../../core/game.js';
import { SKILLS } from '../../core/game.js';
import { type Change, changesOf } from '../../core/changes.js';
import type { Entry, Ranked } from '../../core/suggest.js';
import { type Settings, subOf } from '../../settings.js';
import { TEXT } from '../../text.js';
import { backdrop, useBackground } from '../background.js';
import { Segmented } from '../components/controls.js';
import { Icon } from '../components/Icon.js';
import { Gauge } from '../components/Gauge.js';
import { StrainBar } from '../components/StrainBar.js';
import { StrainGraph } from '../components/StrainGraph.js';
import { Xp } from '../components/Xp.js';
import { durShort, mapParts } from '../format.js';
import { SkillIcon, nameOf } from '../skills.js';
import { type Store, createStore, useStore } from '../store.js';

const T = TEXT.suggest;
const keyOf = (e: Entry) => `${e.beatmapId}@${e.lockedRate ?? ''}`;

/** A map in the change list: its background, song over difficulty. */
const MapCell = ({ store, e, wide }: { store: Store, e: Entry, wide?: boolean }) => {
	const { title, difficulty } = mapParts(e.title);
	return (
		<span {...backdrop(useBackground(store, e.beatmapId), wide ? 'sg-map wide' : 'sg-map')}>
			<span className="ellipsis" title={e.title}>{title}</span>{difficulty && <span className="ellipsis muted">{difficulty}</span>}
		</span>
	);
};

/** One row of the change list: your queue's place, the map (and what took its place), its repeats and the change. */
const ChangeRow = ({ store, c, place }: { store: Store, c: Change, place: number }) => {
	const was = c.from?.repeat, now = c.to?.repeat;
	const reps = c.kind === 'dropped' || c.kind === 'swap' || c.kind === 'new' || was === now ? `×${now ?? was}` : `×${was} → ×${now}`;
	const more = was !== undefined && now !== undefined && now > was, less = was !== undefined && now !== undefined && now < was;
	const label = { same: '', moved: T.moved, swap: T.swapped, dropped: T.dropped, new: T.added }[c.kind];
	return (
		<div className={`sg-row ${c.kind}`}>
			<span className="muted sg-place">{c.kind === 'new' ? '+' : place}</span>
			{c.kind === 'same' || c.kind === 'dropped' ? <MapCell store={store} e={c.from!} wide />
				: c.kind === 'new' ? <><span className="muted sg-none">–</span><span className="sg-icon add"><Icon name="plus" /></span><MapCell store={store} e={c.to!} /></>
					: c.kind === 'swap' ? <><MapCell store={store} e={c.from!} /><span className="sg-icon swap"><Icon name="swap" /></span><MapCell store={store} e={c.to!} /></>
						: <><MapCell store={store} e={c.from!} /><span className="sg-icon moved"><Icon name="moved" /></span><span className="muted">{T.nowAt(c.now!)}</span></>}
			<span className={more ? 'sg-rep good' : less ? 'sg-rep warn' : 'sg-rep'}>{reps}</span>
			<span className={`sg-change ${c.kind}`}>{label}</span>
		</div>
	);
};

export const SuggestPage = ({ store, onSettings, onSuggest }: { store: Store, onSettings: (patch: Partial<Settings>) => void, onSuggest: () => void }) => {
	const s = useStore(store, (st) => st.suggest);
	const goals = useStore(store, (st) => (Array.isArray(st.settings.suggestGoals) ? st.settings.suggestGoals : []));
	// a skill picked or unpicked; All XP clears the picks
	const pick = (sk: string) => onSettings({ suggestGoals: goals.includes(sk) ? goals.filter((g) => g !== sk) : [...goals, sk] });
	const mode = useStore(store, (st) => st.settings.suggestMode ?? 'best');
	const sub = useStore(store, (st) => subOf(st.settings));
	const hours = useStore(store, (st) => st.lookAhead);
	// each kind's Mode: its options, and the setting it's kept in
	const subs: Record<Settings['suggestMode'], { key: 'suggestSteady' | 'suggestCool' | 'suggestHeat' | 'suggestDead', options: [string, string][] }> = {
		best: { key: 'suggestSteady', options: [['steady', T.steady], ['within', T.steadyWithin(hours)]] },
		cool: { key: 'suggestCool', options: [['xp', T.maxXp], ['max', T.maxCool]] },
		heat: { key: 'suggestHeat', options: [['xp', T.maxXp], ['max', T.maxHeat]] },
		dead: { key: 'suggestDead', options: [['xp', T.maxXp], ['steady', T.steady], ['within', T.steadyWithin(hours)]] },
	};
	const unsupported = useStore(store, (st) => st.unsupported);
	const [name, setName] = useState<string>(T.defaultName);
	const [saved, setSaved] = useState<number>(0);
	const [overridden, setOverridden] = useState<number>(0);
	// Maps ranked: folded at first
	const [rankOpen, setRankOpen] = useState(false);
	const running = s.status === 'running';
	const display = useStore(store, (st) => st.settings.strainDisplay);
	// the strain with the suggested queue: the Overview's gauge (or bar) and graph, drawn from a store of their own
	// holding the suggestion's forecast (hovering its graph moves its gauge's needle, as on the Overview)
	const preview = useMemo(() => {
		if (s.status !== 'done' || !s.result.strain) return null;
		const { strain, best } = s.result;
		const base = store.get();
		return createStore({
			...base, view: 'overview', hoverT: null, unsupported: null, strainNow: null,
			forecast: { ...(base.forecast ?? {}), hours: strain.hours, knots: strain.knots, now: strain.now, samples: best.samples, plays: [], scannedAt: s.at } as never,
		});
	}, [s, store]);
	if (unsupported) return <div className="card empty">{(TEXT.errors.noForecast as (m: string) => string)(unsupported)}</div>;

	const controls = (
		<div className="card sg-controls">
			<span className="sg-field"><span className="muted">{T.kind}</span>
				<Segmented<Settings['suggestMode']> label={T.kind} value={mode} options={Object.entries(T.kinds) as [Settings['suggestMode'], string][]} onChange={(v) => onSettings({ suggestMode: v })} />
			</span>
			<span className="sg-field"><span className="muted">{T.mode}</span>
				<Segmented<string> label={T.mode} value={sub} options={subs[mode].options} onChange={(v) => onSettings({ [subs[mode].key]: v } as Partial<Settings>)} />
			</span>
			<div className="sg-goals" role="group" aria-label={T.goal}>
				<span className="muted">{T.goal}</span>
				<button type="button" className="chip" aria-pressed={!goals.length} disabled={running} onClick={() => onSettings({ suggestGoals: [] })}>{T.allXp}</button>
				{SKILLS.map((sk: string) => (
					<button key={sk} type="button" className="chip" aria-pressed={goals.includes(sk)} disabled={running} title={nameOf(sk)} onClick={() => pick(sk)}>
						<SkillIcon id={sk} /><span>{nameOf(sk)}</span>
					</button>
				))}
			</div>
			<button type="button" className="btn sg-find" disabled={running} onClick={onSuggest}>{s.status === 'done' ? T.again : T.find}</button>
		</div>
	);
	if (s.status === 'idle' || s.status === 'running') return <>{controls}{s.status === 'idle' && <div className="card empty">{T.start}</div>}</>;
	if (s.status === 'error') return <>{controls}<div className="card error">{s.message}</div></>;

	const { base, best, ranked } = s.result;
	const same = base.entries.map(keyOf).join('|') === best.entries.map(keyOf).join('|') && base.entries.every((e, i) => e.repeat === best.entries[i]!.repeat);
	// Cool down / Warm up: compared by when Peak comes, then the XP on the way
	const peakMode = mode === 'cool' || mode === 'heat';
	const peakText = (t: number) => (t <= 0 ? T.peakNow : Number.isFinite(t) ? durShort(t) : T.peakNever);
	const gain = peakMode ? (Number.isFinite(base.peakAt) && base.peakAt > 0 ? 1 - best.peakAt / base.peakAt : 0) : base.score > 0 ? best.score / base.score - 1 : 0;
	const changes = changesOf(base.entries, best.entries);
	const changed = changes.filter((c) => c.kind !== 'same' || c.from!.repeat !== c.to!.repeat).length;
	const save = async () => {
		try { await writePlaylist(s.result.row, name.trim() || T.defaultName, best.entries); setSaved(Date.now()); } catch { setSaved(-1); }
	};
	// the playlist the queue plays, rewritten with the suggestion (the game rebuilds the queue from it)
	const override = async () => {
		try { await writePlaylist(s.result.row, s.result.label, best.entries, { mustExist: true }); setOverridden(Date.now()); } catch { setOverridden(-1); }
	};

	return (
		<>
			{controls}
			<div className="card sg-summary">
				{peakMode ? (
					<>
						<div><div className="muted">{T.yours} · {T.peakIn}</div><div className="stat-value">{peakText(base.peakAt)}</div><div className="muted">{T.xpOnTheWay} <Xp value={base.xpToPeak} /></div></div>
						<div className="sg-arrow" aria-hidden="true">→</div>
						<div><div className="muted">{T.suggested}</div><div className="stat-value">{peakText(best.peakAt)}</div><div className="muted">{T.xpOnTheWay} <Xp value={best.xpToPeak} /></div></div>
					</>
				) : (
					<>
						<div><div className="muted">{T.yours} · {T.inLookAhead(hours)}</div><div className="stat-value"><Xp value={base.score} /></div></div>
						<div className="sg-arrow" aria-hidden="true">→</div>
						<div><div className="muted">{T.suggested}</div><div className="stat-value"><Xp value={best.score} /></div>{s.result.holds && !best.held && <div className="warn">{T.cantHold(TEXT.stages[s.result.zone]?.[0] ?? s.result.zone)}</div>}</div>
					</>
				)}
				<div className={gain > 0.002 ? 'sg-gain good' : 'sg-gain muted'}>{same ? T.noBetter : peakMode ? (Number.isFinite(base.peakAt) && Number.isFinite(best.peakAt) && best.peakAt < base.peakAt ? T.sooner(durShort(base.peakAt - best.peakAt)) : '') : `${gain >= 0 ? '+' : '−'}${(Math.abs(gain) * 100).toFixed(1)}%`}</div>
			</div>
			{preview && (
				<div className={display === 'bar' ? 'sg-strain bar' : 'sg-strain overview-top'}>
					{display === 'bar' ? <StrainBar store={preview} /> : <Gauge store={preview} />}
					<StrainGraph store={preview} wide={display === 'bar'} />
				</div>
			)}
			{!same && (
				<div className="card sg-queue">
					<div className="card-head"><span className="card-title">{T.queue}</span><span className="muted">{T.fromYours} · {T.changes(changed)}</span></div>
					<div className="sg-list">
						{changes.map((c, i) => <ChangeRow key={i} store={store} c={c} place={i + 1} />)}
					</div>
					<div className="sg-save">
						<label className="field"><span className="field-label">{T.name}</span><input value={name} onChange={(e) => setName(e.currentTarget.value)} /></label>
						<button type="button" className="btn" onClick={() => void save()}>{saved > 0 ? T.saved : T.save}</button>
						<button type="button" className="btn-outline" title={s.result.label || undefined} onClick={() => void override()}>{overridden > 0 ? T.overridden : T.override}</button>
						{saved < 0 && <span className="error">{TEXT.errors.unknown as string}</span>}
						{overridden < 0 && <span className="error">{T.noPlaylist}</span>}
					</div>
				</div>
			)}
			<div className={rankOpen ? 'card sg-ranked check open' : 'card sg-ranked check'}>
				<button type="button" className="card-head check-head" aria-expanded={rankOpen} onClick={() => setRankOpen(!rankOpen)}>
					<span className="card-title"><span className="check-chevron" aria-hidden="true"><Icon name="chevron" /></span>{T.ranked}</span>
					<span className="muted">{T.rankedHelp}</span>
				</button>
				<div className="check-fold" aria-hidden={!rankOpen}><div className="check-body">
				{ranked.map((r) => (
					<div key={keyOf(r.entry)} className="sg-rank">
						<span className="ellipsis"><span className={`sg-from ${r.from}`}>{T.from[r.from]}</span>{mapParts(r.entry.title).title}<span className="muted"> · {mapParts(r.entry.title).difficulty}</span></span>
						<span className={`sg-role ${r.role}`}>{T.roles[r.role]}</span>
						<span><Xp value={r.rate}>{r.rate >= 1000 ? `${(r.rate / 1000).toFixed(1)}K` : r.rate.toFixed(0)}</Xp> <span className="muted">{T.perSec}</span></span>
						<span><Xp value={r.paired}>{r.paired >= 1000 ? `${(r.paired / 1000).toFixed(1)}K` : r.paired.toFixed(0)}</Xp> <span className="muted">{T.paired}</span></span>
					</div>
				))}
				</div></div>
			</div>
		</>
	);
};
