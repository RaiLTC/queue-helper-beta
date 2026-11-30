// The window's icons, drawn inline (an add-on can't load an icon font).
// Paths from Tabler Icons 3.19.0 (outline), MIT licence, https://tabler.io/icons, except the skill icons, drawn for
// Queue Helper on the same grid. A path is a string, or [path, opacity] for a faded part (a long note's tail).

const PATHS = {
	gauge: ['M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', 'M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0', 'M13.41 10.59l2.59 -2.59', 'M7 12a5 5 0 0 1 5 -5'],
	chart: ['M4 19l16 0', 'M4 15l4 -6l4 2l4 -5l4 4'],
	stairs: ['M22 6h-5v5h-5v5h-5v5h-5', 'M6 10v-7', 'M3 6l3 -3l3 3'],
	bulb: ['M3 12h1m8 -9v1m8 8h1m-15.4 -6.4l.7 .7m12.1 -.7l-.7 .7', 'M9 16a5 5 0 1 1 6 0a3.5 3.5 0 0 0 -1 3a2 2 0 0 1 -4 0a3.5 3.5 0 0 0 -1 -3', 'M9.7 17l4.6 0'],
	close: ['M18 6l-12 12', 'M6 6l12 12'],
	chevron: ['M9 6l6 6l-6 6'],
	// Suggest's change list: a map swapped for another, moved, or new
	swap: ['M7 10h14l-4 -4', 'M17 14h-14l4 4'],
	moved: ['M3 9l4 -4l4 4m-4 -4v14', 'M21 15l-4 4l-4 -4m4 4v-14'],
	plus: ['M12 5l0 14', 'M5 12l14 0'],
	// a map's repeats, and "times" for a multiplier (the game's font draws the × sign cut in half)
	repeat: ['M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3', 'M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3'],
	times: ['M17 7l-10 10', 'M7 7l10 10'],
	// the Jam tab (Speed Jam and Memory): Speed Jam's dial
	jam: ['M3.5 17a9 9 0 1 1 17 0', 'M12 17l5 -5', 'M12 17m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0', 'M4 20.5h16'],

	// the skills, one each (4K: the lane icons use its four lanes, x 3.5, 8.5, 13.5, 18.5)
	accuracy: ['M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0', 'M12 2v4', 'M12 18v4', 'M2 12h4', 'M18 12h4', 'M12 12h.01'],
	speed: ['M13 3v7h6l-8 11v-7h-6l8 -11'],
	stamina: ['M4 9a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2z', 'M21 10.5v3', 'M7.5 10v4', 'M11 10v4'],
	jackspeed: ['M3.5 3h2', 'M3.5 6.5h2', 'M3.5 10h2', 'M8.5 3h2', 'M8.5 6.5h2', 'M8.5 10h2', 'M13.5 14h2', 'M13.5 17.5h2', 'M13.5 21h2', 'M18.5 14h2', 'M18.5 17.5h2', 'M18.5 21h2'],
	coordination: ['M3.5 21h2', ['M4.5 19V4', 0.6], 'M18.5 3h2', 'M13.5 7.5h2', 'M8.5 12h2', 'M13.5 16.5h2', 'M18.5 21h2'],
	release: ['M3.5 21h2', ['M4.5 19V14.4', 0.6], 'M13.5 17.2h2', ['M14.5 15.2V10.6', 0.6], 'M8.5 13.4h2', ['M9.5 11.4V6.8', 0.6], 'M18.5 9.6h2', ['M19.5 7.6V3.0', 0.6]],
	reading: ['M7 10h3v-3l-3.5 -3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1 -3 3l-6 -6a6 6 0 0 1 -8 -8l3.5 3.5'],
	consistency: ['M7 21l3.5 -17h3l3.5 17z', 'M12 16l5 -9', 'M8 17h8'],
	concentration: ['M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0', 'M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6'],
	speedjam: ['M3.5 17a9 9 0 1 1 17 0', 'M12 17l5 -5', 'M12 17m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0', 'M6 12.5l1 .5', 'M8.5 8.5l.7 .8', 'M12 7.5v1', ['M18.5 9.5l-1 .6', 0.55], 'M4 20.5h16'],
	memory: ['M15.5 13a3.5 3.5 0 0 0 -3.5 3.5v1a3.5 3.5 0 0 0 7 0v-1.8', 'M8.5 13a3.5 3.5 0 0 1 3.5 3.5v1a3.5 3.5 0 0 1 -7 0v-1.8', 'M17.5 16a3.5 3.5 0 0 0 0 -7h-.5', 'M19 9.3v-2.8a3.5 3.5 0 0 0 -7 0', 'M6.5 16a3.5 3.5 0 0 1 0 -7h.5', 'M5 9.3v-2.8a3.5 3.5 0 0 1 7 0v10'],
	news: ['M16 6h3a1 1 0 0 1 1 1v11a2 2 0 0 1 -4 0v-13a1 1 0 0 0 -1 -1h-10a1 1 0 0 0 -1 1v12a3 3 0 0 0 3 3h11', 'M8 8l4 0', 'M8 12l4 0', 'M8 16l4 0'],
	settings: [
		'M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065z',
		'M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0',
	],
} as const satisfies Record<string, readonly (string | readonly [string, number])[]>;

export type IconName = keyof typeof PATHS;
export const isIcon = (name: string): name is IconName => name in PATHS;

/** A multiplier's "×", drawn: inline with the text, its size. */
export const Times = () => <Icon name="times" className="times" />;

export const Icon = ({ name, className }: { name: IconName, className?: string }) => (
	<svg className={className ? `icon ${className}` : 'icon'} viewBox="0 0 24 24" aria-hidden="true">
		{(PATHS[name] as readonly (string | readonly [string, number])[]).map((p) => (typeof p === 'string'
			? <path key={p} d={p} />
			: <path key={p[0]} d={p[0]} opacity={p[1]} />))}
	</svg>
);
