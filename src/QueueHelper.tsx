// The add-on: the window's state, the shortcut, the game mode, settings and scanning. Everything registered here is
// undone by the SDK when the add-on stops (disabled, updated or removed), and the window's game hooks exist only
// while it's open.

import type { ReactNode } from 'react';
import { gameCharacter } from '@oss-idle/addon-sdk';
import { ReactAddon } from '@oss-idle/addon-sdk/react';
import { modeOf } from './core/modes/index.js';
import { ScanError, runScan } from './core/scan.js';
import type { Mode } from './core/modes/index.js';
import { LIMITS, type Settings, settingsStore, subOf } from './settings.js';
import { LIVE_ALLOWED, TEXT } from './text.js';
import { releaseBackgrounds } from './core/backgrounds.js';
import { flushCache, setXpSource, zoneDump } from './core/forecast.js';
import { exportDebug, flushDebug, loggedCalls, setCallLog, setDebug, watchApi } from './core/debug.js';
import { runSuggest } from './core/suggest.js';
import { API_URL, fetchT } from './core/game.js';
import { runJam } from './core/jam.js';
import { forecastOf, liveEvent, startLive } from './core/live.js';
import { type Cue, play } from './ui/sound.js';
import { App } from './ui/App.js';
import { latestVersion } from './ui/pages/WhatsNew.js';
import { type View, createStore } from './ui/store.js';
import { STYLESHEET } from './ui/stylesheet.js';
import { attachWindowBehaviours } from './ui/window/behaviours.js';
import { veil } from './ui/veil.js';

const TOGGLE = 'Alt+Shift+F';

type Ruleset = { current?: () => string, watch?: (fn: (id: string) => void) => (() => void) | void };
type Host = { api?: unknown, ruleset?: Ruleset };

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Math.round(v)));

/** Saved settings, kept within their limits (a hand-edited or old save can't break the window). */
const loadSettings = (): Settings => {
	const s = settingsStore.load();
	return { ...s, lookAhead: clamp(s.lookAhead, LIMITS.lookAhead), runsPerPlay: clamp(s.runsPerPlay, LIMITS.runsPerPlay), fadeOpacity: clamp(s.fadeOpacity, LIMITS.fadeOpacity) };
};


/** `work`, unless `signal` stops first: Stop ends the run at once, while the work underneath winds down on its own at
 *  its next check (a simulator call already sent, a database read, a wait for the rate limit). */
const untilStopped = <T,>(work: Promise<T>, signal: AbortSignal): Promise<T> => new Promise<T>((ok, no) => {
	const stop = () => no(new DOMException('stopped', 'AbortError'));
	if (signal.aborted) { stop(); return; }
	signal.addEventListener('abort', stop, { once: true });
	work.then(ok, no).finally(() => signal.removeEventListener('abort', stop));
});

/** How long a switch waits for the game to follow, and then for it to draw. */
const SWITCH_WAIT_MS = 6000, SWITCH_SETTLE_MS = 1200;

/** A Live link Suggest's settings over the player's. */
type SuggestOver = { mode?: 'best' | 'new' | 'cool' | 'heat' | 'dead', sub?: 'steady' | 'within' | 'xp' | 'max', goals?: string[], hours?: number, runs?: number, fair?: boolean, assume?: Settings['suggestAssume'] };

export class QueueHelper extends ReactAddon {
	private readonly store = (() => {
		const settings = loadSettings();
		setDebug(settings.debug && settings.keepSims);
		setXpSource({ mode: settings.xpSource, manual: settings.manualXp });
		setCallLog(settings.debug);
		return createStore({
			open: false, suggest: { status: 'idle' }, jam: { status: 'idle' }, characters: [], characterId: 0, playlists: [], playlistId: 0, view: 'overview', lookAhead: settings.lookAhead, scan: { status: 'idle' }, forecast: null, hoverT: null,
			unsupported: null, fourK: null, strainNow: null, settings, undo: null, passThrough: null, chatHole: '', fade: 'armed', near: true, padPreview: false, consoleOpen: false,
		});
	})();
	private scanning?: AbortController;
	private detach?: () => void;
	/** The version seen before What's new was opened this time, so its New tags stay for the visit. */
	private seenBefore = '';

	constructor() {
		super({ name: TEXT.name, overlayId: 'queue-helper', styles: STYLESHEET });
	}

	private get game(): Host {
		return ((this.host as Host | undefined) ?? (globalThis as { ossIdle?: Host }).ossIdle ?? {});
	}

	/** Over the window the system cursor shows, as in 7K Score Tracker: the overlay sits above the game's cursor layer
	 *  (its drawn osu! cursor is z-index 100000), and the window sets its own cursor (styles.css), since the game's
	 *  `cursor: none` would otherwise inherit into it. Away from the window the overlay lets everything through. */
	private aboveCursor(): void {
		document.getElementById('queue-helper')?.style.setProperty('z-index', '100001');
	}

	private cursorWait?: () => void;
	/** Opening: the browser shows the window's own cursor only once the mouse moves, so until then the overlay sits just
	 *  under the game's cursor layer and the game's cursor stays drawn on top; the first move lifts it back above. */
	private underCursorUntilMove(): void {
		this.cursorWait?.();
		document.getElementById('queue-helper')?.style.setProperty('z-index', '99999');
		const lift = () => { this.cursorWait?.(); this.aboveCursor(); };
		const stop = () => { window.removeEventListener('pointermove', lift, true); this.cursorWait = undefined; };
		window.addEventListener('pointermove', lift, { capture: true, passive: true });
		this.cursorWait = stop;
	}

	protected override onReady(): void {
		this.aboveCursor();
		this.own(() => this.cursorWait?.());
		this.own(this.hotkeys.register(TOGGLE, () => this.setOpen(!this.store.get().open), { allowInText: true }));
		this.followLive();
		this.own(() => this.stopLive?.());
		const ruleset = this.game.ruleset;
		if (ruleset?.current) this.followMode(ruleset.current());
		const stop = ruleset?.watch?.((id) => this.followMode(id));
		if (typeof stop === 'function') this.own(stop);
	}

	/** Hold auto-updates while a scan runs. */
	canUpdate(): boolean {
		return !this.scanning;
	}

	protected override async onUnmount(): Promise<void> {
		this.scanning?.abort();
		this.detach?.();
		releaseBackgrounds();
		flushCache();
		flushDebug();
		await super.onUnmount();
	}

	/** The game's API, each call logged while Debug is shown (Settings → Debug → API calls). */
	private get api() { return watchApi(this.game.api); }

	/** The game mode picked in game, when the forecast doesn't support it (7K): its strain is shown as it is now. */
	private noForecastMode: Mode | null = null;

	private followMode(id: string): void {
		const mode = modeOf(id);
		this.noForecastMode = mode && !mode.forecast ? mode : null;
		this.store.set({ unsupported: this.noForecastMode ? this.noForecastMode.name : null, strainNow: null });
		if (this.noForecastMode && this.store.get().open) void this.loadFourK();
	}

	/** A mode without a forecast (7K): the account's characters that play 4K (GET /v1/me/roster), the one the game
	 *  is on first, to switch to. */
	private async loadFourK(): Promise<void> {
		try {
			const [roster, now] = await Promise.all([
				fetchT(`${API_URL}/v1/me/roster`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)),
				fetchT(`${API_URL}/v1/me/character`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)),
			]) as [{ id?: number, name?: string, cells?: Record<string, { generation?: number, overall?: number }> }[] | null, { id?: number } | null];
			const on = Number(now?.id) || 0;
			const fourK = (Array.isArray(roster) ? roster : []).filter((c) => c && c.cells && c.cells.mania4k)
				.map((c) => ({ id: Number(c.id), name: String(c.name || ''), level: Math.floor(Number(c.cells!.mania4k!.overall) || 0), generation: Number(c.cells!.mania4k!.generation) || 1, current: Number(c.id) === on }))
				.sort((a, b) => Number(b.current) - Number(a.current));
			this.store.set({ fourK });
		} catch (e) {
			this.log.error('reading the characters failed', e);
			this.store.set({ fourK: [] });
		}
	}

	private setOpen(open: boolean): void {
		if (open === this.store.get().open) return;
		this.store.set({ open, hoverT: null, fade: 'armed', near: true });
		if (open) {
			if (this.noForecastMode) void this.loadFourK();
			void this.loadCharacters();
			this.underCursorUntilMove();
			this.detach = attachWindowBehaviours({
				store: this.store,
				windowEl: () => document.getElementById('queue-helper')?.shadowRoot?.querySelector<HTMLElement>('.window') ?? null,
				close: () => this.setOpen(false),
				rescan: () => void this.scan(true),
			});
		} else {
			this.detach?.();
			this.detach = undefined;
			// a scan keeps going with the window closed (its result is there when it opens again): only Stop ends it
		}
	}

	/** The picker's characters: every one on this client with a name, the game's first. Read each time the window opens. */
	private async loadCharacters(): Promise<void> {
		try {
			const api = this.api as { me?: (o: { ruleset: string }) => Promise<{ character_id?: number } | null> } | undefined;
			const me = await api?.me?.({ ruleset: 'mania4k' }).catch(() => null);
			const gameId = Number(me?.character_id) || 0;
			const rows = await gameCharacter.list();
			const characters = rows.filter((r) => r.name || r.id === gameId).map((r) => ({ id: Number(r.id), name: String(r.name || ''), generation: Number(r.generation) || 1, inGame: Number(r.id) === gameId }))
				.sort((a, b) => Number(b.inGame) - Number(a.inGame) || b.generation - a.generation);
			this.store.set({ characters });
		} catch (e) {
			this.log.error('reading the characters failed', e);
		}
	}

	private stopLive?: () => void;
	/** Live link on (Debug → Live link, the beta only): asks Claude's local server for tests, posts each run there. */
	private get liveOn(): boolean { const { settings } = this.store.get(); return LIVE_ALLOWED && settings.debug && settings.live; }
	private followLive(): void {
		if (this.liveOn && !this.stopLive) {
			this.stopLive = startLive({
				version: this.meta.version ?? '',
				handlers: {
					// what the add-on knows now: settings, characters, the last scan's and Suggest's state
					state: async () => { const s = this.store.get(); return { version: this.meta.version, settings: s.settings, lookAhead: s.lookAhead, characters: s.characters, characterId: s.characterId, scan: s.scan, suggest: s.suggest, forecast: s.forecast }; },
					// a scan, as the Scan button does (the window shows it)
					scan: async () => { await this.scan(); return this.store.get().forecast; },
					// a Suggest with these settings over yours (mode, sub, goals, hours, runs, fair); the window shows it
					suggest: async (args: SuggestOver) => { await this.suggest(args); return this.store.get().suggest; },
					// a forecast of a queue (entries; none: the game's) from the strain now, nothing changed
					forecast: async (args: { entries?: unknown[], hours?: number, runs?: number, zoneSamples?: boolean | number }) => {
						const { settings, lookAhead, characterId, playlistId } = this.store.get();
						return forecastOf({ api: this.api, hours: args.hours ?? lookAhead, runs: args.runs ?? settings.runsPerPlay, characterId, playlistId, entries: args.entries, zoneSamples: args.zoneSamples ?? true });
					},
					// the API calls logged (Debug → API calls)
					calls: async () => loggedCalls(),
					zones: async (args: { all?: boolean }) => zoneDump(Boolean(args.all)),
				},
			});
		} else if (!this.liveOn && this.stopLive) { this.stopLive(); this.stopLive = undefined; }
	}

	private suggesting?: AbortController;

	/** Suggest: builds a better queue (core/suggest.js), its steps shown on the scan bar. Stop ends it. */
	private async suggest(over: SuggestOver = {}): Promise<void> {
		const { store } = this;
		if (this.suggesting || this.scanning) return;
		const controller = new AbortController();
		this.suggesting = controller;
		const cue = (c: Cue) => { if (store.get().open) play(c, store.get().settings); };
		store.set({ suggest: { status: 'running', step: 0, frac: 0 } });
		cue('scan');
		try {
			const { settings, lookAhead, characterId, playlistId } = store.get();
			const result = await untilStopped(runSuggest({
				api: this.api, hours: over.hours ?? lookAhead, runs: over.runs ?? settings.runsPerPlay, characterId, playlistId,
				goals: over.goals ?? (Array.isArray(settings.suggestGoals) ? settings.suggestGoals : []), mode: over.mode ?? settings.suggestMode ?? 'best', sub: over.sub ?? subOf(settings), fair: over.fair ?? settings.suggestDiminish !== false, assume: over.assume ?? settings.suggestAssume ?? 'none', signal: controller.signal,
				onStep: ({ step, frac, text }) => { if (this.suggesting === controller) store.set({ suggest: { status: 'running', step, frac, text } }); },
			}), controller.signal);
			store.set({ suggest: { status: 'done', result, at: Date.now() } });
			if (this.liveOn) liveEvent('suggest', { over, settings, hours: over.hours ?? lookAhead, result });
			cue('done');
		} catch (e) {
			if (controller.signal.aborted) { store.set({ suggest: { status: 'idle' } }); return; }
			const known = e instanceof ScanError ? TEXT.errors[e.message] : undefined;
			this.log.error('suggest failed', e);
			store.set({ suggest: { status: 'error', message: typeof known === 'string' ? known : TEXT.errors.unknown as string } });
			cue('error');
		} finally {
			if (this.suggesting === controller) this.suggesting = undefined;
		}
	}

	/** Jam: the next plays of each Speed Jam / Memory map, and the check against your plays (core/jam.js). */
	private async jam(count: number): Promise<void> {
		const { store } = this;
		if (this.suggesting || this.scanning) return;
		const controller = new AbortController();
		this.suggesting = controller;
		store.set({ jam: { status: 'running', done: 0 } });
		try {
			const { settings, lookAhead, characterId } = store.get();
			const maps = await untilStopped(runJam({
				api: this.api, hours: lookAhead, runs: settings.runsPerPlay, characterId, playlistId: store.get().playlistId, count, signal: controller.signal,
				onProgress: ({ done, text }) => { if (this.suggesting === controller) store.set({ jam: { status: 'running', done, text } }); },
			}), controller.signal);
			store.set({ jam: { status: 'done', maps, at: store.get().forecast?.scannedAt ?? Date.now(), count } });
		} catch (e) {
			if (controller.signal.aborted) { store.set({ jam: { status: 'idle' } }); return; }
			const known = e instanceof ScanError ? TEXT.errors[e.message] : undefined;
			this.log.error('jam failed', e);
			store.set({ jam: { status: 'error', message: typeof known === 'string' ? known : TEXT.errors.unknown as string } });
		} finally {
			if (this.suggesting === controller) this.suggesting = undefined;
		}
	}

	private switching = false;

	/** Switches the game to another character (and with `ruleset`, to that mode), as its Character & Mode Switcher does
	 *  (the server tells the open game to follow), behind the black screen; then scans that character's own queue. Not
	 *  while a scan or Suggest runs. */
	private async switchCharacter(id: number, ruleset?: string): Promise<void> {
		if (this.scanning || this.suggesting || this.switching) return;
		this.switching = true;
		const v = veil(TEXT.header.switching);
		let failed = '';
		try {
			const send = async (path: string, method: string, body: unknown) => {
				const res = await fetchT(`${API_URL}${path}`, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
				if (!res.ok) throw new Error(`${path}: server answered ${res.status}`);
			};
			const on = ruleset ? Number((await fetchT(`${API_URL}/v1/me/character`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)))?.id) || 0 : 0;
			if (!ruleset || on !== id) await send('/v1/me/character/select', 'POST', { characterId: id });
			if (ruleset) await send('/v1/me/ruleset', 'PUT', { ruleset });
			// the game follows the server: wait until it plays this one, then a moment for it to draw
			const api = this.api as { me?: (o: { ruleset: string }) => Promise<{ character_id?: number } | null> } | undefined;
			for (const until = Date.now() + SWITCH_WAIT_MS; Date.now() < until;) {
				const me = await api?.me?.({ ruleset: 'mania4k' }).catch(() => null);
				if (Number(me?.character_id) === id) break;
				await new Promise((r) => setTimeout(r, 400));
			}
			await new Promise((r) => setTimeout(r, SWITCH_SETTLE_MS));
		} catch (e) {
			this.log.error('switching character failed', e);
			failed = TEXT.errors.switchFailed as string;
		} finally {
			await v.done();
			this.switching = false;
		}
		await this.loadCharacters();
		if (failed) { this.store.set({ scan: { status: 'error', message: failed } }); return; }
		// the last character's forecast goes: it isn't this one's
		this.store.set({ characterId: 0, playlists: [], playlistId: 0, forecast: null });
		this.rescanFor();
	}

	/** A scan for what was shown before stops, and one for what's picked now starts. */
	private rescanFor(): void {
		this.scanning?.abort();
		this.scanning = undefined;
		void this.scan();
	}

	private setView(view: View): void {
		if (view === 'whatsnew') {
			const { settings } = this.store.get();
			this.seenBefore = settings.seenVersion;
			const latest = latestVersion();
			if (latest && settings.seenVersion !== latest) this.changeSettings({ seenVersion: latest });
		}
		this.store.set({ view, hoverT: null, fade: 'hold', padPreview: false });
	}

	private changeSettings(patch: Partial<Settings>): void {
		const { settings, lookAhead } = this.store.get();
		const next = { ...settings, ...patch };
		settingsStore.save(next);
		setDebug(next.debug && next.keepSims);
		setCallLog(next.debug);
		// a new default look-ahead also sets the scan bar's field
		this.store.set({ settings: next, lookAhead: patch.lookAhead !== undefined ? next.lookAhead : lookAhead });
		// a new XP source or typed XP: the forecast's XP again (a quick scan: the simulations are kept)
		if (patch.xpSource !== undefined || patch.manualXp !== undefined) {
			setXpSource({ mode: next.xpSource, manual: next.manualXp });
			if (this.store.get().forecast) void this.scan(true);
		}
		this.followLive();
	}

	private async scan(quick = false): Promise<void> {
		const { store } = this;
		if (this.noForecastMode) { await this.loadFourK(); return; }
		if (this.scanning || this.suggesting) return;
		const controller = new AbortController();
		this.scanning = controller;
		store.set({ scan: { status: 'scanning', done: 0, text: TEXT.scan.reading }, hoverT: null });
		// sounds only while the window is open: a scan may finish while a map is being played
		const cue = (c: Cue) => { if (store.get().open) play(c, store.get().settings); };
		cue('scan');
		try {
			const forecast = await untilStopped(runScan({
				api: this.api,
				hours: store.get().lookAhead,
				characterId: store.get().characterId,
				playlistId: store.get().playlistId,
				runs: store.get().settings.runsPerPlay,
				quick,
				signal: controller.signal,
				onProgress: (p) => {
					const text = p.text === 'waiting' ? TEXT.scan.waiting(p.waitSec ?? 0) : p.text === 'reading' ? TEXT.scan.reading : TEXT.scan.simulating;
					if (this.scanning === controller) store.set({ scan: { status: 'scanning', done: p.done, text } });
				},
			}), controller.signal);
			store.set({ forecast, scan: { status: 'idle' } });
			if (this.liveOn) liveEvent('scan', { quick, hours: store.get().lookAhead, forecast });
			cue('done');
		} catch (e) {
			// stopped: idle, unless another scan has taken its place (a character picked)
			if (controller.signal.aborted) { if (!this.scanning || this.scanning === controller) store.set({ scan: { status: 'idle' } }); return; }
			const known = e instanceof ScanError ? TEXT.errors[e.message] : undefined;
			this.log.error('scan failed', e);
			store.set({ scan: { status: 'error', message: typeof known === 'string' ? known : TEXT.errors.unknown as string } });
			cue('error');
		} finally {
			if (this.scanning === controller) this.scanning = undefined;
		}
	}

	protected render(): ReactNode {
		return (
			<App
				store={this.store}
				version={this.meta.version ?? ''}
				onScan={() => void this.scan()}
				onStop={() => { this.scanning?.abort(); this.suggesting?.abort(); }}
				onSuggest={() => void this.suggest()}
				onJam={(count) => void this.jam(count)}
				onClose={() => this.setOpen(false)}
				onCharacter={(id) => void this.switchCharacter(id)}
				onFourK={(id) => void this.switchCharacter(id, 'mania4k')}
				console={LIVE_ALLOWED}
				onView={(view) => this.setView(view)}
				onSettings={(patch) => this.changeSettings(patch)}
				onExport={(part) => exportDebug(this.api, part)}
				seenBefore={() => this.seenBefore}
			/>
		);
	}
}
