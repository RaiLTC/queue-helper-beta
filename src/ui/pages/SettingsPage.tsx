// Settings: every change applies and saves at once (no Save button). Reset offers Undo instead of asking first.

import { type ReactNode, useEffect, useId, useState } from 'react';
import { type AccentId, DEFAULTS, LIMITS, type Settings } from '../../settings.js';
import { LIVE_ALLOWED, TEXT } from '../../text.js';
import { NumberField, Row, Segmented, Slider, Stepper, Switch } from '../components/controls.js';
import { Icon } from '../components/Icon.js';
import { EXPORTS, clearCalls, clearKept, keptCount, loggedCalls, onCalls } from '../../core/debug.js';
import { type Store, useStore } from '../store.js';
import { OSU_PINK } from '../theme.js';
import { colorOf } from '../zones.js';

const T = TEXT.settings;
const ACCENTS: AccentId[] = ['cold', 'warming', 'peak', 'pushing', 'fatigued', 'stage', 'osu', 'custom'];
const UNDO_MS = 6000;

const Swatches = ({ value, custom, onPick }: { value: AccentId, custom: string, onPick: (id: AccentId) => void }) => (
	<div className="swatches" role="radiogroup" aria-label={T.accent}>
		{ACCENTS.map((id) => (
			<button key={id} type="button" role="radio" aria-checked={id === value} onClick={() => onPick(id)}>
				<span className={`swatch swatch-${id}`} style={id === 'custom' ? { background: custom } : id === 'stage' ? undefined : { background: id === 'osu' ? OSU_PINK : colorOf(id) }} />
				{T.accents[id]}
			</button>
		))}
	</div>
);

/** A folder of settings: its own switch for the whole group, and a chevron that opens its finer options (greyed out
 *  while the group is off). Closed at first. */
const Folder = ({ label, description, on = true, onChange, children }: { label: string, description?: string, on?: boolean, onChange?: (v: boolean) => void, children: ReactNode }) => {
	const [open, setOpen] = useState(false);
	const id = useId();
	return (
		<div className={open ? 'folder open' : 'folder'}>
			<div className="setting folder-head">
				<button type="button" className="folder-toggle" aria-expanded={open} aria-controls={id} title={open ? T.folderClose : T.folderOpen} onClick={() => setOpen(!open)}>
					<span className="folder-chevron" aria-hidden="true"><Icon name="chevron" /></span>
					<span className="setting-label"><span>{label}</span>{description && <span className="muted">{description}</span>}</span>
				</button>
				{onChange && <Switch label={label} on={on} onChange={onChange} />}
			</div>
			{open && <div className={on ? 'folder-body' : 'folder-body off'} id={id}>{children}</div>}
		</div>
	);
};

type Call = { at: number, call: string, ms: number, answer?: unknown, error?: string };
// a time as it reads on this computer, to the second
const timeOf = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Debug → API calls: one closed line per call (newest first), its JSON when opened; a tick per line, and Copy copies
 *  the ticked ones (all when none is ticked). */
const ApiCalls = () => {
	const [calls, setCalls] = useState<Call[]>([]);
	const [ticked, setTicked] = useState<Set<number>>(new Set());
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		let live = true;
		const read = () => void loggedCalls().then((c: Call[]) => { if (live) setCalls([...c]); });
		read();
		const off = onCalls(read);
		return () => { live = false; off(); };
	}, []);
	// a call is known by when it started (and its call, for two in the same millisecond)
	const keyOf = (c: Call) => c.at * 1000 + (c.call.length % 1000);
	const picked = calls.filter((c) => ticked.has(keyOf(c)));
	const all = calls.length > 0 && picked.length === calls.length;
	const tick = (k: number, on: boolean) => setTicked((t) => { const n = new Set(t); if (on) n.add(k); else n.delete(k); return n; });
	const copy = () => {
		void navigator.clipboard?.writeText(JSON.stringify(picked.length ? picked : calls, null, 2)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined);
	};
	return (
		<details className="dbg dbg-calls">
			<summary className="setting">
				<span className="setting-label"><span>{`${T.apiCalls} (${calls.length})`}</span><span className="muted">{T.apiCallsHelp}</span></span>
				<button type="button" className="btn-outline" disabled={!calls.length} onClick={(e) => { e.preventDefault(); copy(); }}>{copied ? T.copied : T.copy}</button>
				<button type="button" className="btn-outline" disabled={!calls.length} onClick={(e) => { e.preventDefault(); setTicked(new Set()); void clearCalls(); }}>{T.clearButton}</button>
			</summary>
			{calls.length ? (
				<div className="dbg-list">
					<label className="dbg-select">
						<input type="checkbox" checked={all} ref={(el) => { if (el) el.indeterminate = picked.length > 0 && !all; }} onChange={(e) => setTicked(e.target.checked ? new Set(calls.map(keyOf)) : new Set())} />
						{T.selectAll}
						{picked.length > 0 && <span className="muted">{T.selected(picked.length)}</span>}
					</label>
					{calls.map((c) => {
						const k = keyOf(c);
						return (
							<div className="dbg-pick" key={k}>
								<input type="checkbox" aria-label={T.selectCall} checked={ticked.has(k)} onChange={(e) => tick(k, e.target.checked)} />
								<CallLine c={c} />
							</div>
						);
					})}
				</div>
			) : <p className="muted dbg-none">{T.noCalls}</p>}
		</details>
	);
};

/** One call: its time, what was called and how long it took (or why it failed); its JSON, selectable, when opened. */
const CallLine = ({ c }: { c: Call }) => {
	const [open, setOpen] = useState(false);
	const text = open ? JSON.stringify(c, null, 2) : '';
	return (
		<details className="dbg" onToggle={(e) => setOpen(e.currentTarget.open)}>
			<summary><span>{`${timeOf(c.at)}   ${c.call}   ${c.error ? T.callFailed(c.error) : `${c.ms} ms`}`}</span></summary>
			{/* a read-only field, as the game takes the focus (and the selection) from anything that isn't one */}
			{open && <textarea className="dbg-text" readOnly spellCheck={false} rows={Math.min(30, text.split('\n').length)} value={text} />}
		</details>
	);
};

/** Debug (unlocked by clicking the version 5 times): keeping simulations, and exporting the data for the preview. */
const Debug = ({ s, onChange, onExport, onConsole }: { s: Settings, onChange: (patch: Partial<Settings>) => void, onExport: (part: string) => Promise<{ name: string, bytes: number }>, onConsole: () => void }) => {
	const [kept, setKept] = useState<number | null>(null);
	// each export's line: what it holds, or how its last export went
	const [status, setStatus] = useState<Record<string, string>>({});
	useEffect(() => { void keptCount().then(setKept); }, [s.keepSims, status]);
	const run = async (part: string) => {
		setStatus((st) => ({ ...st, [part]: T.exporting }));
		let line: string;
		try { const r = await onExport(part); line = T.exported(r.name, (r.bytes / 1e6).toFixed(1)); } catch { line = T.exportFailed; }
		setStatus((st) => ({ ...st, [part]: line }));
	};
	return (
		<>
			<p className="group">{T.debug}</p>
			<div className="card list">
				{LIVE_ALLOWED && <Row label={T.live} description={T.liveHelp}><button type="button" className="btn-outline" onClick={onConsole}>{T.openConsole}</button><Switch label={T.live} on={!!s.live} onChange={(v) => onChange({ live: v })} /></Row>}
				<Row label={T.keepSims} description={kept === null ? T.keepSimsHelp : `${T.keepSimsHelp} · ${T.kept(kept)}`}><Switch label={T.keepSims} on={s.keepSims} onChange={(v) => onChange({ keepSims: v })} /></Row>
				{(EXPORTS as (keyof typeof T.exports)[]).map((part) => (
					<Row key={part} label={T.exports[part].label} description={status[part] || T.exports[part].help}>
						<button type="button" className="btn-outline" disabled={status[part] === T.exporting} onClick={() => void run(part)}>{T.exportButton}</button>
					</Row>
				))}
				<Row label={T.clearKept}><button type="button" className="btn-outline" disabled={!kept} onClick={() => void clearKept().then(() => setKept(0))}>{T.clearButton}</button></Row>
				<ApiCalls />
				<Row label={T.hideDebug}><button type="button" className="btn-outline" onClick={() => onChange({ debug: false })}>{T.hideButton}</button></Row>
			</div>
		</>
	);
};

export const SettingsPage = ({ store, onChange, onExport }: { store: Store, onChange: (patch: Partial<Settings>) => void, onExport: (part: string) => Promise<{ name: string, bytes: number }> }) => {
	const onConsole = () => store.set({ consoleOpen: true });
	const s = useStore(store, (st) => st.settings);
	const undo = useStore(store, (st) => st.undo);

	// Undo is offered for a few seconds after a reset
	useEffect(() => {
		if (!undo) return;
		const id = setTimeout(() => store.set({ undo: null }), UNDO_MS);
		return () => clearTimeout(id);
	}, [undo, store]);

	const reset = () => { const before = s; onChange({ ...DEFAULTS, seenVersion: s.seenVersion }); store.set({ undo: before }); };
	const undoReset = () => { if (undo) onChange(undo); store.set({ undo: null }); };

	return (
		<div className="page">
			<h2 className="page-title">{T.title}</h2>

			<p className="group">{T.forecast}</p>
			<div className="card list">
				<Row label={T.lookAhead}><Stepper label={T.lookAhead} value={s.lookAhead} min={LIMITS.lookAhead[0]} max={LIMITS.lookAhead[1]} unit=" h" onChange={(v) => onChange({ lookAhead: v })} /></Row>
				<Row label={T.runs} description={T.runsHelp}><Stepper label={T.runs} value={s.runsPerPlay} min={LIMITS.runsPerPlay[0]} max={LIMITS.runsPerPlay[1]} onChange={(v) => onChange({ runsPerPlay: v })} /></Row>
				<Row label={T.rescan}><Switch label={T.rescan} on={s.rescanOnChange} onChange={(v) => onChange({ rescanOnChange: v })} /></Row>
			</div>

			<p className="group">{T.appearance}</p>
			<div className="card list">
				<Row label={T.display}><Segmented label={T.display} value={s.strainDisplay} options={Object.entries(T.displayOptions) as [Settings['strainDisplay'], string][]} onChange={(v) => onChange({ strainDisplay: v })} /></Row>
				<Row label={T.proportions} description={T.proportionsHelp}><Segmented label={T.proportions} value={s.proportions} options={Object.entries(T.proportionsOptions) as [Settings['proportions'], string][]} onChange={(v) => onChange({ proportions: v })} /></Row>
				<Row label={T.skillIcons} description={T.skillIconsHelp}><Switch label={T.skillIcons} on={s.skillIcons} onChange={(v) => onChange({ skillIcons: v })} /></Row>
				<Row label={T.accent} description={T.accentHelp}><Swatches value={s.accent} custom={s.customAccent} onPick={(id) => onChange({ accent: id })} /></Row>
				{s.accent === 'custom' && (
					<Row label={T.customColour} sub>
						<label className="colour">
							<input type="color" value={s.customAccent} aria-label={T.customColour} onChange={(e) => onChange({ customAccent: e.currentTarget.value })} />
							<span>{s.customAccent.toUpperCase()}</span>
						</label>
					</Row>
				)}
				<Folder label={T.effects} on={s.stageEffects || s.mapBackgrounds || s.xpColors}
					onChange={(v) => onChange({ stageEffects: v, mapBackgrounds: v, xpColors: v })}>
					<Row label={T.stageEffects} description={T.stageEffectsHelp} sub><Switch label={T.stageEffects} on={s.stageEffects} onChange={(v) => onChange({ stageEffects: v })} /></Row>
					<Row label={T.stageParticles} description={T.stageParticlesHelp} sub deeper disabled={!s.stageEffects}><Switch label={T.stageParticles} on={s.stageParticles} onChange={(v) => onChange({ stageParticles: v })} /></Row>
					<Row label={T.stageGlow} description={T.stageGlowHelp} sub deeper disabled={!s.stageEffects}><Switch label={T.stageGlow} on={s.stageGlow} onChange={(v) => onChange({ stageGlow: v })} /></Row>
					<Row label={T.xpColors} description={T.xpColorsHelp} sub><Switch label={T.xpColors} on={s.xpColors} onChange={(v) => onChange({ xpColors: v })} /></Row>
					<Row label={T.mapBackgrounds} description={T.mapBackgroundsHelp} sub><Switch label={T.mapBackgrounds} on={s.mapBackgrounds} onChange={(v) => onChange({ mapBackgrounds: v })} /></Row>
				</Folder>
				<Folder label={T.sounds} description={T.soundsHelp} on={s.sounds} onChange={(v) => onChange({ sounds: v })}>
					<Row label={T.soundVolume} sub disabled={!s.sounds}><Slider label={T.soundVolumeLabel} value={s.soundVolume} min={LIMITS.soundVolume[0]} max={LIMITS.soundVolume[1]} step={10} onChange={(v) => onChange({ soundVolume: v })} /></Row>
					<Row label={T.soundClicks} sub disabled={!s.sounds}><Switch label={T.soundClicks} on={s.soundClicks} onChange={(v) => onChange({ soundClicks: v })} /></Row>
					<Row label={T.soundScan} sub disabled={!s.sounds}><Switch label={T.soundScan} on={s.soundScan} onChange={(v) => onChange({ soundScan: v })} /></Row>
				</Folder>
				<Folder label={T.animations} description={T.animationsHelp} on={s.animations} onChange={(v) => onChange({ animations: v })}>
					<Row label={T.animPages} sub disabled={!s.animations}><Switch label={T.animPages} on={s.animPages} onChange={(v) => onChange({ animPages: v })} /></Row>
					<Row label={T.animCharts} sub disabled={!s.animations}><Switch label={T.animCharts} on={s.animCharts} onChange={(v) => onChange({ animCharts: v })} /></Row>
					<Row label={T.animNumbers} sub disabled={!s.animations}><Switch label={T.animNumbers} on={s.animNumbers} onChange={(v) => onChange({ animNumbers: v })} /></Row>
					<Row label={T.animControls} sub disabled={!s.animations}><Switch label={T.animControls} on={s.animControls} onChange={(v) => onChange({ animControls: v })} /></Row>
				</Folder>
				<Folder label={T.fun} description={T.funHelp}>
					<Row label={T.closeAnimation} sub disabled={!s.animations}>
						<div className="chips" role="radiogroup" aria-label={T.closeAnimation}>
							{(Object.entries(T.closeAnimationOptions) as [Settings['closeAnimation'], string][]).map(([id, name]) => (
								<button key={id} type="button" role="radio" className={id === 'random' ? 'chip random' : 'chip'} aria-checked={s.closeAnimation === id} onClick={() => onChange({ closeAnimation: id })}>{id === 'random' ? '🎲 ' : ''}{name}</button>
							))}
						</div>
					</Row>
				</Folder>
			</div>

			<p className="group">{T.window}</p>
			<div className="card list">
				<Row label={T.fade}><Switch label={T.fade} on={s.fade} onChange={(v) => onChange({ fade: v })} /></Row>
				<Row label={T.opacity} sub disabled={!s.fade}><Slider label={T.opacityLabel} value={s.fadeOpacity} min={LIMITS.fadeOpacity[0]} max={LIMITS.fadeOpacity[1]} step={10} onChange={(v) => onChange({ fadeOpacity: v })} /></Row>
				<Row label={T.fadePadding} description={T.fadePaddingHelp} sub disabled={!s.fade}>
					<NumberField label={T.fadePadding} value={s.fadePadding} min={LIMITS.fadePadding[0]} max={LIMITS.fadePadding[1]} unit="px"
						onChange={(v) => onChange({ fadePadding: v })} onFocus={() => store.set({ padPreview: true })} onBlur={() => store.set({ padPreview: false })} />
				</Row>
				<Row label={T.clickOutside}><Segmented label={T.clickOutside} value={s.clickOutside} options={Object.entries(T.clickOutsideOptions) as [Settings['clickOutside'], string][]} onChange={(v) => onChange({ clickOutside: v })} /></Row>
				<Row label={T.escEditing}><Segmented label={T.escEditing} value={s.escEditing} options={Object.entries(T.escEditingOptions) as [Settings['escEditing'], string][]} onChange={(v) => onChange({ escEditing: v })} /></Row>
				<Row label={T.chat}><Switch label={T.chat} on={s.chatThrough} onChange={(v) => onChange({ chatThrough: v })} /></Row>
				<Row label={T.passMods}><Switch label={T.passMods} on={s.passModsMenu} onChange={(v) => onChange({ passModsMenu: v })} /></Row>
				<Row label={T.passMenus}><Switch label={T.passMenus} on={s.passGameMenus} onChange={(v) => onChange({ passGameMenus: v })} /></Row>
			</div>

			{s.debug && <Debug s={s} onChange={onChange} onExport={onExport} onConsole={onConsole} />}

			<div className="card list">
				<Row label={T.reset}><button type="button" className="btn-outline" onClick={reset}>{T.resetButton}</button></Row>
			</div>
			{undo && (
				<div className="toast" role="status">
					<span>{T.resetDone}</span>
					<button type="button" className="toast-action" onClick={undoReset}>{T.undo}</button>
				</div>
			)}
		</div>
	);
};
