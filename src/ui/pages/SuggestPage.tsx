// Suggest: what to build and its Mode, a goal, then Suggest (its steps run on the scan bar). The result: your queue's XP over
// the look-ahead against the suggested one's, the suggested queue (what's new, what's repeated more or less, what's
// dropped), saved as a playlist in one click, and the maps as they were ranked.

import { useMemo, useState } from 'react';
import { writePlaylist } from '../../core/game.js';
import { SKILLS } from '../../core/game.js';
import { type Change, changesOf } from '../../core/changes.js';
import { CURRENT, type Entry, type Ranked } from '../../core/suggest.js';
import { type RateUnit, type Settings, subOf } from '../../settings.js';
import { TEXT } from '../../text.js';
import { backdrop, useBackground } from '../background.js';
import { Segmented, Switch } from '../components/controls.js';
import { Icon } from '../components/Icon.js';
import { Gauge } from '../components/Gauge.js';
import { StrainBar } from '../components/StrainBar.js';
import { StrainGraph } from '../components/StrainGraph.js';
import { Xp } from '../components/Xp.js';
import { durShort, mapParts, xpText } from '../format.js';
import { SkillIcon, nameOf } from '../skills.js';
import { type Store, createStore, useStore } from '../store.js';

const T = TEXT.suggest;
const keyOf = (e: Entry) => `${e.beatmapId}@${e.lockedRate ?? ''}`;
/** The page's rate unit (shared with the XP page): seconds in one, its label, and a rate in it as text. */
const SECONDS: Record<RateUnit, number> = { h: 3600, m: 60, s: 1 };
const UNIT_LABEL: Record<RateUnit, string> = { h: TEXT.xp.perHour, m: TEXT.xp.perMinute, s: TEXT.xp.perSecond };
const rateShown = (v: number) => (v >= 1000 ? xpText(v) : v >= 10 ? String(Math.round(v)) : v.toFixed(1));

/** The XP breakdown: each skill's XP over the look-ahead in your queue and the suggested one, and the difference; the
 *  goal's skills bright, the others dimmed; then the total. */
const Breakdown = ({ base, best, counted, per }: { base: Record<string, number>, best: Record<string, number>, counted: string[], per: { k: number, label: string } }) => {
	const skills = SKILLS.filter((sk: string) => (base[sk] ?? 0) > 0 || (best[sk] ?? 0) > 0).sort((a: string, b: string) => (best[b] ?? 0) - (best[a] ?? 0));
	const sum = (x: Record<string, number>) => SKILLS.reduce((t: number, sk: string) => t + (x[sk] ?? 0), 0);
	const diff = (a: number, b: number) => {
		const d = b - a;
		return <span className={d > 0.5 ? 'good' : d < -0.5 ? 'warn' : 'muted'}>{d >= 0 ? '+' : '−'}{rateShown(Math.abs(d) * per.k)}{a > 0 ? ` (${d >= 0 ? '+' : '−'}${Math.round((Math.abs(d) / a) * 100)}%)` : ''}</span>;
	};
	return (
		<div className="sg-bd">
			<div className="sg-bd-row head muted"><span>{T.breakdownSkill} · {per.label}</span><span>{T.yours}</span><span>{T.suggested}</span><span>{T.breakdownDiff}</span></div>
			{skills.map((sk: string) => (
				<div key={sk} className={!counted.length || counted.includes(sk) ? 'sg-bd-row' : 'sg-bd-row off'}>
					<span className="sg-bd-skill"><SkillIcon id={sk} />{nameOf(sk)}</span>
					<span><Xp value={(base[sk] ?? 0) * per.k}>{rateShown((base[sk] ?? 0) * per.k)}</Xp></span>
					<span><Xp value={(best[sk] ?? 0) * per.k}>{rateShown((best[sk] ?? 0) * per.k)}</Xp></span>
					{diff(base[sk] ?? 0, best[sk] ?? 0)}
				</div>
			))}
			<div className="sg-bd-row total"><span>{T.total}</span><span><Xp value={sum(base) * per.k}>{rateShown(sum(base) * per.k)}</Xp></span><span><Xp value={sum(best) * per.k}>{rateShown(sum(best) * per.k)}</Xp></span>{diff(sum(base), sum(best))}</div>
		</div>
	);
};

/** Under a side of the summary: its XP over the look-ahead, its maps and its plays a loop. */
const QueueFacts = ({ q, hours }: { q: { score: number, entries: Entry[] }, hours: number }) => {
	const plays = q.entries.reduce((t, e) => t + Math.max(1, e.repeat), 0);
	return <div className="muted sg-facts"><Xp value={q.score} /> {T.inHours(hours)} · {T.maps(q.entries.length)} · {T.plays(plays)}</div>;
};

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
	const reps = c.kind === 'dropped' || c.kind === 'swap' || c.kind === 'new' || was === now ? `${now ?? was}` : `${was} → ${now}`;
	const more = was !== undefined && now !== undefined && now > was, less = was !== undefined && now !== undefined && now < was;
	const label = { same: '', moved: T.moved, swap: T.swapped, dropped: T.dropped, new: T.added }[c.kind];
	return (
		<div className={`sg-row ${c.kind}`}>
			<span className="muted sg-place">{c.kind === 'new' ? '+' : place}</span>
			{c.kind === 'same' || c.kind === 'dropped' ? <MapCell store={store} e={c.from!} wide />
				: c.kind === 'new' ? <><span className="muted sg-none">–</span><span className="sg-icon add"><Icon name="plus" /></span><MapCell store={store} e={c.to!} /></>
					: c.kind === 'swap' ? <><MapCell store={store} e={c.from!} /><span className="sg-icon swap"><Icon name="swap" /></span><MapCell store={store} e={c.to!} /></>
						: <><MapCell store={store} e={c.from!} /><span className="sg-icon moved"><Icon name="moved" /></span><span className="muted">{T.nowAt(c.now!)}</span></>}
			<span className={more ? 'sg-rep good' : less ? 'sg-rep warn' : 'sg-rep'}><Icon name="repeat" />{reps}</span>
			<span className={`sg-change ${c.kind}`}>{label}</span>
		</div>
	);
};

export const SuggestPage = ({ store, onSettings, onSuggest }: { store: Store, onSettings: (patch: Partial<Settings>) => void, onSuggest: () => void }) => {
	const s = useStore(store, (st) => st.suggest);
	const goals = useStore(store, (st) => (Array.isArray(st.settings.suggestGoals) ? st.settings.suggestGoals : []));
	// a skill picked or unpicked; All XP clears the picks
	const pick = (sk: string) => {
		const skills = goals.filter((g) => g !== CURRENT);
		onSettings({ suggestGoals: skills.includes(sk) ? skills.filter((g) => g !== sk) : [...skills, sk] });
	};
	const mode = useStore(store, (st) => st.settings.suggestMode ?? 'best');
	const sub = useStore(store, (st) => subOf(st.settings));
	const hours = useStore(store, (st) => st.lookAhead);
	const diminish = useStore(store, (st) => st.settings.suggestDiminish ?? true);
	const assume = useStore(store, (st) => st.settings.suggestAssume ?? 'none');
	const unit = useStore(store, (st) => st.settings.rateUnit ?? 'h');
	// Cooldown and Warm-up are about getting to Peak from your strain now
	const fromNow = mode === 'cool' || mode === 'heat';
	// balancing applies with two or more skills (Current can be several), not to Deadweight
	const balanced = mode !== 'dead' && (goals.filter((g) => g !== CURRENT).length > 1 || goals.includes(CURRENT));
	// each kind's Mode: its options, and the setting it's kept in
	const subs: Record<Settings['suggestMode'], { key: 'suggestSteady' | 'suggestNew' | 'suggestCool' | 'suggestHeat' | 'suggestDead', options: [string, string][] }> = {
		best: { key: 'suggestSteady', options: [['steady', T.steady], ['within', T.steadyWithin(hours)]] },
		new: { key: 'suggestNew', options: [['steady', T.steady], ['within', T.steadyWithin(hours)], ['xp', T.maxXp]] },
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
	// the XP breakdown under the summary: folded, and folded again after each run
	const [bdOpen, setBdOpen] = useState(false);
	const [bdFor, setBdFor] = useState<unknown>(null);
	if (s.status === 'done' && bdFor !== s.result) { setBdFor(s.result); setBdOpen(false); }
	const running = s.status === 'running';
	const display = useStore(store, (st) => st.settings.strainDisplay);
	// the strain with the suggested queue: the Overview's gauge (or bar) and graph, drawn from a store of their own
	// holding the suggestion's forecast (hovering its graph moves its gauge's needle, as on the Overview)
	const preview = useMemo(() => {
		if (s.status !== 'done' || !s.result.strain) return null;
		const { strain, best } = s.result;
		const base = store.get();
		return createStore({
			...base, view: 'overview', hoverT: null, unsupported: null, fourK: null, strainNow: null,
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
			{/* Deadweight counts all XP, so its goal is grayed out */}
			<div className={mode === 'dead' ? 'sg-goals off' : 'sg-goals'} role="group" aria-label={T.goal} aria-disabled={mode === 'dead'} title={mode === 'dead' ? T.goalOff : undefined}>
				<span className="muted">{T.goal}</span>
				<button type="button" className="chip" aria-pressed={!goals.length} disabled={running || mode === 'dead'} onClick={() => onSettings({ suggestGoals: [] })}>{T.allXp}</button>
				<button type="button" className="chip" aria-pressed={goals.includes(CURRENT)} disabled={running || mode === 'dead'} title={T.currentHelp} onClick={() => onSettings({ suggestGoals: [CURRENT] })}>{T.current}</button>
				{SKILLS.map((sk: string) => (
					<button key={sk} type="button" className="chip" aria-pressed={goals.includes(sk)} disabled={running || mode === 'dead'} title={nameOf(sk)} onClick={() => pick(sk)}>
						<SkillIcon id={sk} /><span>{nameOf(sk)}</span>
					</button>
				))}
			</div>
			{/* two or more skills: how they're balanced (grayed out otherwise) */}
			<div className={balanced ? 'sg-balance' : 'sg-balance off'} title={balanced ? T.diminishHelp : T.diminishOff} aria-disabled={!balanced}>
				<span className="muted">{T.balance}</span>
				<Switch label={T.diminish} on={diminish} onChange={(v) => onSettings({ suggestDiminish: v })} />
				<span>{T.diminish}</span>
			</div>
			{/* the zone the queue is planned from (None: the strain now) */}
			<div className={fromNow ? 'sg-balance off' : 'sg-balance'} title={fromNow ? T.assumeOff : T.assumeHelp} aria-disabled={fromNow}>
				<span className="muted">{T.strain}</span>
				<span className="sg-field"><span>{T.assume}</span>
					<select aria-label={T.strain} value={assume} disabled={running || fromNow} onChange={(e) => onSettings({ suggestAssume: e.currentTarget.value as Settings['suggestAssume'] })}>
						{(['fatigued', 'pushing', 'peak', 'cold', 'none'] as const).map((z) => <option key={z} value={z}>{T.assumes[z]}</option>)}
					</select>
				</span>
			</div>
			<button type="button" className="btn sg-find" disabled={running} onClick={onSuggest}>{s.status === 'done' ? T.again : T.find}</button>
		</div>
	);
	if (s.status === 'idle' || s.status === 'running') return controls;
	if (s.status === 'error') return <>{controls}<div className="card error">{s.message}</div></>;

	const { base, best, ranked } = s.result;
	const same = base.entries.map(keyOf).join('|') === best.entries.map(keyOf).join('|') && base.entries.every((e, i) => e.repeat === best.entries[i]!.repeat);
	// Cool down / Warm up: compared by when Peak comes, then the XP on the way
	const peakMode = mode === 'cool' || mode === 'heat';
	// look-ahead XP as a rate in the unit picked
	const per = { k: SECONDS[unit] / (Math.max(1e-9, hours) * 3600), label: UNIT_LABEL[unit] };
	const peakText = (t: number) => (t <= 0 ? T.peakNow : Number.isFinite(t) ? durShort(t) : T.peakNever);
	const gain = peakMode ? (Number.isFinite(base.peakAt) && base.peakAt > 0 ? 1 - best.peakAt / base.peakAt : 0) : base.score > 0 ? best.score / base.score - 1 : 0;
	// a new playlist isn't a change of yours: its maps, as they are
	const changes: Change[] = s.result.fresh ? best.entries.map((e) => ({ kind: 'same', from: e, to: e })) : changesOf(base.entries, best.entries);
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
			<div className="sg-units"><Segmented<RateUnit> label={TEXT.xp.units} value={unit} options={[['h', TEXT.xp.perHour], ['m', TEXT.xp.perMinute], ['s', TEXT.xp.perSecond]]} onChange={(v) => onSettings({ rateUnit: v })} /></div>
			<div className={bdOpen ? 'card sg-summary-card check open' : 'card sg-summary-card check'}>
			<button type="button" className="sg-summary-btn" aria-expanded={bdOpen} onClick={() => setBdOpen(!bdOpen)}>
			<div className="sg-summary">
				{peakMode ? (
					<>
						<div><div className="muted">{T.yours} · {T.peakIn}</div><div className="stat-value">{peakText(base.peakAt)}</div><div className="muted">{T.xpOnTheWay} <Xp value={base.xpToPeak} /></div><QueueFacts q={base} hours={hours} /></div>
						<div className="sg-arrow" aria-hidden="true">→</div>
						<div><div className="muted">{T.suggested}</div><div className="stat-value">{peakText(best.peakAt)}</div><div className="muted">{T.xpOnTheWay} <Xp value={best.xpToPeak} /></div><QueueFacts q={best} hours={hours} /></div>
					</>
				) : (
					<>
						<div><div className="muted">{T.yours} · {UNIT_LABEL[unit]}</div><div className="stat-value"><Xp value={base.score * per.k}>{rateShown(base.score * per.k)}</Xp></div><QueueFacts q={base} hours={hours} /></div>
						<div className="sg-arrow" aria-hidden="true">→</div>
						<div><div className="muted">{T.suggested} · {UNIT_LABEL[unit]}</div><div className="stat-value"><Xp value={best.score * per.k}>{rateShown(best.score * per.k)}</Xp></div><QueueFacts q={best} hours={hours} />{s.result.holds && !best.held && <div className="warn">{best.leaveAt > 0 ? T.leavesIn(TEXT.stages[s.result.zone]?.[0] ?? s.result.zone, Math.round(best.leaveAt)) : T.cantHold(TEXT.stages[s.result.zone]?.[0] ?? s.result.zone)}</div>}</div>
					</>
				)}
				<div className={gain > 0.002 ? 'sg-gain good' : 'sg-gain muted'}>{same ? T.noBetter : peakMode ? (Number.isFinite(base.peakAt) && Number.isFinite(best.peakAt) && best.peakAt < base.peakAt ? T.sooner(durShort(base.peakAt - best.peakAt)) : '') : `${gain >= 0 ? '+' : '−'}${(Math.abs(gain) * 100).toFixed(1)}%`}</div>
			</div>
			<span className="sg-hint muted"><span className="check-chevron" aria-hidden="true"><Icon name="chevron" /></span>{bdOpen ? T.breakdownHide : T.breakdownShow}{s.result.cost && <span className="sg-cost">{T.cost(s.result.cost.calls, s.result.cost.reused, s.result.cost.failed)}</span>}</span>
			</button>
			<div className="check-fold" aria-hidden={!bdOpen}><div className="check-body">
				<Breakdown base={base.bySkill} best={best.bySkill} counted={s.result.counted} per={per} />
			</div></div>
			</div>
			{preview && (
				<div className={display === 'bar' ? 'sg-strain bar' : 'sg-strain overview-top'}>
					{display === 'bar' ? <StrainBar store={preview} /> : <Gauge store={preview} />}
					<StrainGraph store={preview} wide={display === 'bar'} />
				</div>
			)}
			{!same && (
				<div className="card sg-queue">
					<div className="card-head"><span className="card-title">{T.queue}</span><span className="muted">{s.result.fresh ? `${T.kinds.new} · ${T.maps(best.entries.length)}` : `${T.fromYours} · ${T.changes(changed)}`}</span></div>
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
						<span><Xp value={r.rate * SECONDS[unit]}>{rateShown(r.rate * SECONDS[unit])}</Xp> <span className="muted">{T.perUnit[unit]}</span></span>
						<span><Xp value={r.paired * SECONDS[unit]}>{rateShown(r.paired * SECONDS[unit])}</Xp> <span className="muted">{T.paired}</span></span>
					</div>
				))}
				</div></div>
			</div>
		</>
	);
};
