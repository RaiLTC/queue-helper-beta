// Suggest: what to build and its Mode, a goal, then Suggest (its steps run on the scan bar). The result: your queue's XP over
// the look-ahead against the suggested one's, the suggested queue (what's new, what's repeated more or less, what's
// dropped), saved as a playlist in one click, and the maps as they were ranked.

import { useMemo, useState } from 'react';
import { writePlaylist } from '../../core/game.js';
import { SKILLS } from '../../core/game.js';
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

/** A row of the suggested queue: its map's background, song over difficulty, what it does to strain, its repeats and
 *  what changed. */
const QueueRow = ({ store, e, role, change }: { store: Store, e: Entry, role?: string, change?: string }) => {
	const { title, difficulty } = mapParts(e.title);
	return (
		<div {...backdrop(useBackground(store, e.beatmapId), 'sg-row')}>
			<span className="map-cell"><span className="ellipsis" title={e.title}>{title}</span>{difficulty && <span className="ellipsis muted">{difficulty}</span>}</span>
			<span className={`sg-role ${role ?? ''}`}>{role ? T.roles[role] : ''}</span>
			<span className="sg-rep">×{e.repeat}</span>
			<span className="sg-change">{change}</span>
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
	const roleOf = (e: Entry) => ranked.find((r: Ranked) => keyOf(r.entry) === keyOf(e))?.role;
	const before = new Map(base.entries.map((e) => [keyOf(e), e.repeat]));
	const after = new Set(best.entries.map(keyOf));
	const dropped = base.entries.filter((e) => !after.has(keyOf(e)));
	const save = async () => {
		try { await writePlaylist(s.result.row, name.trim() || T.defaultName, best.entries); setSaved(Date.now()); } catch { setSaved(-1); }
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
					<div className="card-head"><span className="card-title">{T.queue}</span><span className="muted">{T.tried(s.result.tried)}</span></div>
					<div className="sg-list">
						{best.entries.map((e, i) => {
							const was = before.get(keyOf(e));
							const change = was === undefined ? T.added : was !== e.repeat ? T.repeat(was, e.repeat) : '';
							return <QueueRow key={`${keyOf(e)}:${i}`} store={store} e={e} role={roleOf(e)} change={change} />;
						})}
					</div>
					{dropped.length > 0 && <div className="sg-dropped muted">{T.dropped}: {dropped.map((e) => mapParts(e.title).title).join(', ')}</div>}
					<div className="sg-save">
						<label className="field"><span className="field-label">{T.name}</span><input value={name} onChange={(e) => setName(e.currentTarget.value)} /></label>
						<button type="button" className="btn" onClick={() => void save()}>{saved > 0 ? T.saved : T.save}</button>
						{saved < 0 && <span className="error">{TEXT.errors.unknown as string}</span>}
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
