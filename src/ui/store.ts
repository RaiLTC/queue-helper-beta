// The add-on's state: one object, changed only through set. Components read the slice they need with useStore, so
// a change redraws only the components whose slice changed. Nothing here runs on a timer.

import { useSyncExternalStore } from 'react';
import type { Forecast } from '../core/scan.js';
import type { Suggestion } from '../core/suggest.js';
import type { JamMap } from '../core/jam.js';
import type { StrainNow } from '../core/strainNow.js';
import type { Settings } from '../settings.js';

export type TabId = 'overview' | 'xp' | 'levels' | 'jam' | 'suggest';
export type View = TabId | 'settings' | 'whatsnew';

export type ScanState =
	| { status: 'idle' }
	| { status: 'scanning', done: number, text: string }
	| { status: 'error', message: string };

/** A character in the picker: from the game's database. */
export type CharacterInfo = { id: number, name: string, generation: number, inGame: boolean };
export type PlaylistInfo = { id: number, name: string, maps: number };

/** Suggest: running (which step, how far into it, what it's trying), done (the suggestion), or failed. */
export type SuggestState =
	| { status: 'idle' }
	| { status: 'running', step: number, frac: number, text?: string }
	| { status: 'done', result: Suggestion, at: number }
	| { status: 'error', message: string };

/** Jam: running (how far, which map), done (the maps, for the scan it ran on), or failed. */
export type JamState =
	| { status: 'idle' }
	| { status: 'running', done: number, text?: string }
	| { status: 'done', maps: JamMap[], at: number, count: number }
	| { status: 'error', message: string };

export type State = {
	open: boolean,
	suggest: SuggestState,
	jam: JamState,
	/** The characters to pick from (the picker shows with two or more), and the one picked (0: the game's). */
	characters: CharacterInfo[],
	characterId: number,
	/** Another character picked: its saved playlists, and the one its forecast reads (0: none picked yet). */
	playlists: PlaylistInfo[],
	playlistId: number,
	view: View,
	/** The look-ahead for the next scan: starts at the setting, the scan bar's field changes it for this session. */
	lookAhead: number,
	scan: ScanState,
	forecast: Forecast | null,
	/** The time (seconds) the graph is hovered at, or null: the gauge's ghost needle follows it. */
	hoverT: number | null,
	/** The game mode's name when the forecast doesn't support it, or null. */
	unsupported: string | null,
	/** On a mode without a forecast (7K): the characters that play 4K, to switch to (null: not read yet). */
	fourK: { id: number, name: string, level: number, generation: number, current: boolean }[] | null,
	/** In a mode without a forecast: its strain as it is now. */
	strainNow: StrainNow | null,
	settings: Settings,
	/** The settings before the last reset, while Undo is offered. */
	undo: Settings | null,
	/** While a game menu is open under the window: how visible the window stays (it lets clicks through), else null. */
	passThrough: number | null,
	/** The part of the window over the open chat, cut out: a CSS clip-path, or ''. */
	chatHole: string,
	/** Fading (mouse away). Normally 'armed': the window fades whenever the mouse is outside it. A page change (the
	 *  window resizes itself) or a game menu opening or closing can leave the mouse outside through no move of the
	 *  player's, so it holds the window visible ('hold') until the mouse is in the window again ('entered': moving
	 *  inside counts, for a mouse that never left) and then leaves it ('armed'). */
	fade: 'hold' | 'entered' | 'armed',
	/** The mouse is within the fade padding of the window (it stays solid). */
	near: boolean,
	/** The padding's field is focused in Settings: the window shows the padding as an outline. */
	padPreview: boolean,
	/** The Live link console (the beta only) is open: its own window. */
	consoleOpen: boolean,
};

export const createStore = (initial: State) => {
	let state = initial;
	const listeners = new Set<() => void>();
	return {
		get: (): State => state,
		set: (patch: Partial<State>): void => {
			let changed = false;
			for (const k in patch) if (patch[k as keyof State] !== state[k as keyof State]) { changed = true; break; }
			if (!changed) return;
			state = { ...state, ...patch };
			for (const listener of listeners) listener();
		},
		subscribe: (listener: () => void): (() => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
};

export type Store = ReturnType<typeof createStore>;

/** A slice of the state, redrawing the component only when that slice changes. */
export const useStore = <T,>(store: Store, pick: (s: State) => T): T =>
	useSyncExternalStore(store.subscribe, () => pick(store.get()));
