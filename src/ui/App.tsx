// The window: header, side menu and the open view. A part that fails shows a short message instead of taking the
// whole window down.

import { Component, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Settings } from '../settings.js';
import { TEXT } from '../text.js';
import { CLOSINGS, type Closing, ClosingFx, FUN_CLOSINGS } from './components/ClosingFx.js';
import { Gauge } from './components/Gauge.js';
import { Header } from './components/Header.js';
import { QueueForecast } from './components/QueueForecast.js';
import { Rail } from './components/Rail.js';
import { ScanBar } from './components/ScanBar.js';
import { StrainBar } from './components/StrainBar.js';
import { StrainGraph } from './components/StrainGraph.js';
import { LiveConsole } from './components/LiveConsole.js';
import { JamPage } from './pages/JamPage.js';
import { LevelsPage } from './pages/LevelsPage.js';
import { SettingsPage } from './pages/SettingsPage.js';
import { SuggestPage } from './pages/SuggestPage.js';
import { WhatsNew, latestVersion, newer } from './pages/WhatsNew.js';
import { XpPage } from './pages/XpPage.js';
import { type Store, type View, useStore } from './store.js';
import { useMotion } from './motion.js';
import { cueFor, play } from './sound.js';
import { accentColor, accentVars } from './theme.js';

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	override state = { failed: false };
	static getDerivedStateFromError() { return { failed: true }; }
	override render() { return this.state.failed ? <div className="card error">{TEXT.errors.crashed as string}</div> : this.props.children; }
}

/** A mode without a forecast (7K): the small window says so, with the characters that play 4K to switch to. */
const FourK = ({ store, onPick }: { store: Store, onPick: (id: number) => void }) => {
	const mode = useStore(store, (s) => s.unsupported) ?? '';
	const fourK = useStore(store, (s) => s.fourK);
	const busy = useStore(store, (s) => s.scan.status === 'scanning' || s.suggest.status === 'running');
	return (
		<div className="card scan four-k">
			<span>{(TEXT.errors.noForecast as (m: string) => string)(mode)}</span>
			{fourK && (fourK.length ? (
				<span className="four-k-list">
					<span className="muted">{TEXT.overview.switchTo4k}</span>
					{fourK.map((c) => (
						<button key={c.id} type="button" className="btn-outline" disabled={busy} onClick={() => onPick(c.id)}>
							{c.name || TEXT.header.charUnknown(c.id)} <span className="muted">{TEXT.overview.fourKLevel(c.level, c.generation)}</span>
						</button>
					))}
				</span>
			) : <span className="muted">{TEXT.overview.no4k}</span>)}
		</div>
	);
};

/** How long the window takes to grow from small to full size. */
const GROW_MS = 480;

const Overview = ({ store }: { store: Store }) => {
	const has = useStore(store, (s) => !!s.forecast);
	const bar = useStore(store, (s) => s.settings.strainDisplay === 'bar');
	if (!has) return <div className="card empty">{TEXT.overview.start}</div>;
	if (bar) {
		return (
			<>
				<Boundary><StrainBar store={store} /></Boundary>
				<Boundary><StrainGraph store={store} wide /></Boundary>
				<Boundary><QueueForecast store={store} /></Boundary>
			</>
		);
	}
	return (
		<>
			<div className="overview-top">
				<Boundary><Gauge store={store} /></Boundary>
				<Boundary><StrainGraph store={store} /></Boundary>
			</div>
			<Boundary><QueueForecast store={store} /></Boundary>
		</>
	);
};

export type AppProps = {
	store: Store,
	version: string,
	onScan: () => void,
	onStop: () => void,
	onClose: () => void,
	/** Shows another character (the picker beside the version). */
	onCharacter: (id: number) => void,
	/** On 7K: switches the game to a character's 4K. */
	onFourK: (id: number) => void,
	/** Suggest: find a better queue. */
	onSuggest: () => void,
	/** Jam: the next `count` plays of each Speed Jam / Memory map. */
	onJam: (count: number) => void,
	onView: (view: View) => void,
	onSettings: (patch: Partial<Settings>) => void,
	/** The Live link console can show (the beta only). */
	console?: boolean,
	/** Debug: saves the data file for the preview. */
	onExport: (part: string) => Promise<{ name: string, bytes: number }>,
	/** The version the player had seen before opening What's new, for its New tags. */
	seenBefore: () => string,
};

export const App = ({ store, version, onScan, onStop, onClose, onCharacter, onFourK, onSuggest, onJam, onView, onSettings, onExport, seenBefore, console: hasConsole = false }: AppProps) => {
	const consoleOpen = useStore(store, (s) => s.consoleOpen);
	const open = useStore(store, (s) => s.open);
	const view = useStore(store, (s) => s.view);
	const settings = useStore(store, (s) => s.settings);
	const stage = useStore(store, (s) => s.forecast?.now.stage ?? null);
	const passThrough = useStore(store, (s) => s.passThrough);
	const chatHole = useStore(store, (s) => s.chatHole);
	const fadeState = useStore(store, (s) => s.fade);
	const scannedAt = useStore(store, (s) => s.forecast?.scannedAt ?? 0);
	// just launched: a small window (the header and the scan bar) until there's something to show; then it grows to
	// its full size and the side menu and the page come in once it has (growing). It stays full after that
	const hasForecast = useStore(store, (s) => !!s.forecast);
	// a mode without a forecast (7K): the window stays small (Settings and What's new still open full)
	const small7k = useStore(store, (s) => !!s.unsupported) && view !== 'settings' && view !== 'whatsnew';
	const near = useStore(store, (s) => s.near);
	const padPreview = useStore(store, (s) => s.padPreview);
	const motion = useMotion(store);
	// closing (with animations on): the window goes the way Settings, Fun, Closing says (Random: any of the Fun ones),
	// and its pieces are laid over where it was (components/ClosingFx.tsx)
	const [shown, setShown] = useState(open);
	const [closing, setClosing] = useState<Closing | null>(null);
	const [fx, setFx] = useState<{ kind: Closing, rect: { left: number, top: number, width: number, height: number } } | null>(null);
	const win = useRef<HTMLDivElement>(null);
	const offset = useRef({ x: 0, y: 0 });
	const [opened, setOpened] = useState(false);
	const [growing, setGrowing] = useState(false);
	// opening up: back to the middle top to bottom (the small window may have been dragged), keeping where it was across
	const fromY = useRef(0);
	if (!opened && (hasForecast || view === 'settings' || view === 'whatsnew')) {
		fromY.current = offset.current.y;
		offset.current = { x: offset.current.x, y: 0 };
		setOpened(true);
		setGrowing(shown && motion);
	}
	const small = useRef<{ w: number, h: number } | null>(null);
	// the small window's size, kept while it is small: where the growing starts
	useLayoutEffect(() => {
		const r = win.current?.getBoundingClientRect();
		if (!opened && r && r.width) small.current = { w: win.current!.offsetWidth, h: win.current!.offsetHeight };
	});
	// growing: from the small size to the full one (layout pixels), then the side menu and the page come in
	useLayoutEffect(() => {
		const el = win.current, from = small.current;
		if (!growing || !el || !from) { setGrowing(false); return; }
		const to = { w: el.offsetWidth, h: el.offsetHeight };
		el.style.width = `${from.w}px`; el.style.height = `${from.h}px`;
		el.style.setProperty('--dy', `${fromY.current}px`);
		void el.offsetHeight;
		el.style.transition = `width ${GROW_MS}ms var(--ease-out), height ${GROW_MS}ms var(--ease-out), translate ${GROW_MS}ms var(--ease-out), opacity 200ms ease`;
		el.style.width = `${to.w}px`; el.style.height = `${to.h}px`;
		el.style.setProperty('--dy', '0px');
		const t = setTimeout(() => { el.style.width = ''; el.style.height = ''; el.style.transition = ''; setGrowing(false); }, GROW_MS + 20);
		return () => clearTimeout(t);
	}, [growing]);
	const solo = !opened || growing || small7k;
	useEffect(() => {
		if (open) { setShown(true); setClosing(null); setFx(null); return; }
		if (!motion || !shown) { setShown(false); return; }
		const pick = settings.closeAnimation;
		const kind: Closing = pick === 'random' ? FUN_CLOSINGS[Math.floor(Math.random() * FUN_CLOSINGS.length)]! : (pick in CLOSINGS ? pick : 'fade') as Closing;
		const { ms, fxAt, fxMs } = CLOSINGS[kind];
		const b = win.current?.getBoundingClientRect();
		const rect = b ? { left: b.left, top: b.top, width: b.width, height: b.height } : { left: 0, top: 0, width: 0, height: 0 };
		setClosing(kind);
		const timers = [setTimeout(() => { setShown(false); setClosing(null); }, ms)];
		if (fxMs) {
			timers.push(setTimeout(() => setFx({ kind, rect }), fxAt));
			timers.push(setTimeout(() => setFx(null), fxAt + fxMs));
		}
		return () => timers.forEach(clearTimeout);
	}, [open, motion]);

	const latest = latestVersion();
	const unread = !!latest && (!settings.seenVersion || newer(latest, settings.seenVersion));
	// each animation or effect the player turned off gets a class that stops just that (styles.css, StageFx.css)
	const classes = ['window', (!opened || small7k) && 'compact', settings.fade && fadeState === 'armed' && 'fade', !near && 'away', closing && 'closing', closing && `close-${closing}`, padPreview && 'pad-preview', !settings.animations && 'still', passThrough !== null && 'passing',
		!settings.animPages && 'no-pages', !settings.animCharts && 'no-charts', !settings.animControls && 'no-controls',
		!settings.stageParticles && 'no-particles', !settings.stageGlow && 'no-glow', !settings.xpColors && 'no-xp-colors', !settings.skillIcons && 'no-skill-icons'].filter(Boolean).join(' ');
	const style = {
		...accentVars(accentColor(settings, stage)),
		'--fade-opacity': settings.fadeOpacity / 100,
		'--fade-pad': `${settings.fadePadding}px`,
		'--dx': `${offset.current.x}px`, '--dy': `${offset.current.y}px`,
		...(passThrough !== null ? { '--pass-opacity': passThrough } : {}),
		...(chatHole ? { clipPath: chatHole } : {}),
	} as CSSProperties;

	const tab = view === 'settings' || view === 'whatsnew' ? null : view;
	// the mouse is in the window: a held fade may start again once it leaves (one store read per move, no redraw)
	// a click on any button, switch or tab in the window has its sound (ui/sound.ts), read before the click changes it
	const sound = (e: { target: EventTarget | null }) => { const cue = cueFor(e.target); if (cue) play(cue, store.get().settings); };
	// dragged by its header (not its buttons or the character picker), kept on screen, as 7K's: the move sets the
	// `translate` offset (--dx/--dy) once a frame, and stays for the next time it opens
	const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
		const t = e.target as Element;
		const head = t.closest('.head');
		if (e.button !== 0 || !head || t.closest('button, input, label, select, a, [role="listbox"], .char-menu') || !win.current) return;
		const el = win.current, box = el.getBoundingClientRect();
		const start = { x: e.clientX, y: e.clientY, dx: offset.current.x, dy: offset.current.y };
		head.classList.add('dragging');
		(head as HTMLElement).setPointerCapture(e.pointerId);
		let frame = 0;
		const move = (m: PointerEvent) => {
			const x = Math.min(Math.max(m.clientX - start.x, -box.left), innerWidth - box.right);
			const y = Math.min(Math.max(m.clientY - start.y, -box.top), innerHeight - box.bottom);
			offset.current = { x: start.dx + x, y: start.dy + y };
			frame ||= requestAnimationFrame(() => { frame = 0; el.style.setProperty('--dx', `${offset.current.x}px`); el.style.setProperty('--dy', `${offset.current.y}px`); });
		};
		const up = () => {
			cancelAnimationFrame(frame);
			el.style.setProperty('--dx', `${offset.current.x}px`); el.style.setProperty('--dy', `${offset.current.y}px`);
			head.classList.remove('dragging');
			head.removeEventListener('pointermove', move as EventListener); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up);
		};
		head.addEventListener('pointermove', move as EventListener);
		head.addEventListener('pointerup', up);
		head.addEventListener('pointercancel', up);
	};
	const inside = () => { if (store.get().fade === 'hold') store.set({ fade: 'entered' }); };
	return (
		<>
		{fx && <ClosingFx kind={fx.kind} rect={fx.rect} />}
		{hasConsole && consoleOpen && <LiveConsole store={store} onLiveChange={(v) => onSettings({ live: v })} onClose={() => store.set({ consoleOpen: false })} />}
		{closing === 'blackhole' && <span className="hole-glow" aria-hidden="true" />}
		<div ref={win} className={classes} style={style} hidden={!shown} role="dialog" aria-label={TEXT.name} onPointerDown={drag} onPointerEnter={inside} onPointerMove={inside} onClickCapture={sound}
			onPointerLeave={() => { if (store.get().fade === 'entered') store.set({ fade: 'armed' }); }}>
			<Header store={store} version={version} view={view} unread={unread} onView={onView} onClose={onClose} onCharacter={onCharacter} onUnlock={() => { onSettings({ debug: true }); onView('settings'); }} />
			<div className={solo ? 'body solo' : 'body'}>
				{!solo && <Rail tab={view} onTab={(t) => onView(t)} />}
				<main className="content">
					{/* keyed by the view and the scan: a new page, or a new forecast, comes in card by card */}
					{solo ? (small7k ? <FourK store={store} onPick={onFourK} /> : <ScanBar store={store} onScan={onScan} onStop={onStop} />)
						: view === 'settings' ? <div className="view" key="settings"><Boundary><SettingsPage store={store} onChange={onSettings} onExport={onExport} /></Boundary></div>
						: view === 'whatsnew' ? <div className="view" key="whatsnew"><Boundary><WhatsNew seenBefore={seenBefore()} /></Boundary></div>
							: (
								<>
									<ScanBar store={store} onScan={onScan} onStop={onStop} />
									<div className={tab === 'overview' || tab === 'levels' ? 'view fill' : 'view'} key={`${view}:${scannedAt}`}>
										{tab === 'overview' ? <Overview store={store} />
											: tab === 'xp' ? <Boundary><XpPage store={store} onSettings={onSettings} /></Boundary>
												: tab === 'levels' ? <Boundary><LevelsPage store={store} onSettings={onSettings} /></Boundary>
													: tab === 'jam' ? <Boundary><JamPage store={store} onJam={onJam} /></Boundary>
													: tab === 'suggest' ? <Boundary><SuggestPage store={store} onSettings={onSettings} onSuggest={onSuggest} /></Boundary>
												: <div className="card empty">{TEXT.comingSoon}</div>}
									</div>
								</>
							)}
				</main>
			</div>
		</div>
		</>
	);
};
