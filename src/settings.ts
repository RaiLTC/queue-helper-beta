// What players can set, with the defaults. Saved by the SDK under its own namespaced key, so nothing collides with
// the game's options or with Queue Strain's; a setting added later simply starts at its default.

import { createSettings } from '@oss-idle/addon-sdk';

export type AccentId = 'cold' | 'warming' | 'peak' | 'pushing' | 'fatigued' | 'stage' | 'osu' | 'custom';
export type ClickOutside = 'close' | 'through' | 'nothing';
export type EscEditing = 'addon' | 'both';
export type StrainDisplay = 'gauge' | 'bar';
export type Proportions = 'even' | 'balanced' | 'scale';
export type CloseAnimation = 'fade' | 'blackhole' | 'explode' | 'burn' | 'paper' | 'freeze' | 'wind' | 'melt' | 'pop' | 'random';
export type RateUnit = 'h' | 'm' | 's';
export type XpView = 'skill' | 'map';

export type Settings = {
	lookAhead: number,
	runsPerPlay: number,
	rescanOnChange: boolean,
	strainDisplay: StrainDisplay,
	/** The XP page's rates: per hour, minute or second. */
	rateUnit: RateUnit,
	xpView: XpView,
	proportions: Proportions,
	accent: AccentId,
	customAccent: string,
	animations: boolean,
	/** Which animations, with Animations on: cards coming in, charts drawing in, numbers counting up, buttons giving under a click. */
	animPages: boolean,
	animCharts: boolean,
	animNumbers: boolean,
	animControls: boolean,
	/** How the window closes: a quick fade, or pulled into a black hole with sparks. */
	closeAnimation: CloseAnimation,
	/** Each map's background, blurred and dimmed, behind its row in Queue Forecast. */
	mapBackgrounds: boolean,
	/** XP numbers in their tier's colour (fire from 10M). */
	xpColors: boolean,
	/** Each skill's icon in its colour; off: a small dot in its colour. */
	skillIcons: boolean,
	/** XP page → Per Map: where the XP comes from (core/forecast.js setXpSource), and Manual Input's XP a play per map
	 *  (key: map@rate). */
	xpSource: 'auto' | 'sim' | 'learned' | 'manual',
	manualXp: Record<string, number>,
	/** The stage you're in as weather behind the gauge or the bar (snow when Cold, embers when Pushing, ...). */
	/** Sounds: on or off, how loud (%), and which: the window's buttons, switches and tabs, and the scan starting, done or failing. */
	sounds: boolean,
	soundVolume: number,
	soundClicks: boolean,
	soundScan: boolean,
	/** Suggest: what counts (the skills picked, none: all XP). */
	suggestGoals: string[],
	/** What Suggest builds: a playlist that holds the zone the strain is in, or one that cools down / warms up into Peak. */
	suggestMode: 'best' | 'new' | 'cool' | 'heat' | 'dead',
	/** Each one's Mode. Playlist: Steady (for good) or Steady within the look-ahead. Cooldown / Warm-up: Max XP (into
	 *  Peak within the look-ahead) or Max Cooldown / Max Warm-up (into Peak soonest). Deadweight: Max XP, or holding
	 *  the zone as Playlist does. */
	suggestSteady: 'steady' | 'within',
	suggestCool: 'xp' | 'max',
	suggestHeat: 'xp' | 'max',
	suggestDead: 'xp' | 'steady' | 'within',
	suggestNew: 'steady' | 'within' | 'xp',
	/** Debug: shown in Settings (unlocked by clicking the version 5 times), and keeping every simulation. */
	/** Suggest, two or more skills: each skill counted by its share of the most it could get, the one furthest behind
	 *  first (off: by its growth over your queue's XP, none falling). */
	suggestDiminish: boolean,
	/** Suggest: the strain zone a queue is planned from, as if it started in its middle (none: the strain now). */
	suggestAssume: 'none' | 'fatigued' | 'pushing' | 'peak' | 'cold',
	debug: boolean,
	keepSims: boolean,
	/** Debug, the beta only: the Live link to Claude's local server (core/live.js). */
	live: boolean,
	/** The playlist last picked for each other character, by character id. */
	playlistFor: Record<string, number>,
	/** Levels: follow the upgrade routes from Gemini's level up sim (when it's installed). */
	followRoutes: boolean,
	stageEffects: boolean,
	/** Which parts of the stage effects, with Stage effects on: the particles (snow, embers, ...) and the glow (frost, heat, haze). */
	stageParticles: boolean,
	stageGlow: boolean,
	fade: boolean,
	/** How visible the window stays while faded, in %. */
	fadeOpacity: number,
	/** How close to the window (px) the mouse can be without it fading. */
	fadePadding: number,
	clickOutside: ClickOutside,
	escEditing: EscEditing,
	chatThrough: boolean,
	passModsMenu: boolean,
	passGameMenus: boolean,
	/** The newest version the player has seen in What's new. */
	seenVersion: string,
};

export const DEFAULTS: Settings = {
	lookAhead: 6,
	runsPerPlay: 2,
	rescanOnChange: true,
	strainDisplay: 'gauge',
	rateUnit: 'h',
	xpView: 'skill',
	proportions: 'even',
	accent: 'peak',
	customAccent: '#4fd1c5',
	animations: true,
	animPages: true,
	animCharts: true,
	animNumbers: true,
	animControls: true,
	closeAnimation: 'fade',
	mapBackgrounds: true,
	xpColors: true,
	skillIcons: true,
	xpSource: 'auto',
	manualXp: {},
	sounds: true,
	soundVolume: 40,
	soundClicks: true,
	soundScan: true,
	followRoutes: true,
	suggestGoals: [],
	suggestMode: 'best',
	suggestSteady: 'steady',
	suggestCool: 'max',
	suggestHeat: 'max',
	suggestDead: 'xp',
	suggestNew: 'steady',
	suggestDiminish: true,
	suggestAssume: 'none',
	debug: false,
	keepSims: false,
	live: false,
	playlistFor: {},
	stageEffects: true,
	stageParticles: true,
	stageGlow: true,
	fade: true,
	fadeOpacity: 20,
	fadePadding: 24,
	clickOutside: 'close',
	escEditing: 'addon',
	chatThrough: true,
	passModsMenu: true,
	passGameMenus: true,
	seenVersion: '',
};

export const LIMITS = {
	lookAhead: [1, 24],
	runsPerPlay: [1, 5],
	fadeOpacity: [10, 90],
	fadePadding: [0, 200],
	soundVolume: [0, 100],
} as const;

export const settingsStore = createSettings<Settings>('queue-helper', DEFAULTS);

/** The Mode Suggest runs with: the one kept for the kind picked. */
export const subOf = (s: Settings): 'steady' | 'within' | 'xp' | 'max' => (s.suggestMode === 'cool' ? s.suggestCool ?? 'max'
	: s.suggestMode === 'heat' ? s.suggestHeat ?? 'max' : s.suggestMode === 'dead' ? s.suggestDead ?? 'xp' : s.suggestMode === 'new' ? s.suggestNew ?? 'steady' : s.suggestSteady ?? 'steady');
