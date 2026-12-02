// The black screen the Custom Level Up add-on shows while it switches character (its veil(), copied): it fades in
// over the whole game, and out when done() is called.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A black veil while the game switches, so it doesn't flash. */
export const veil = (word = 'Switching…'): { done: () => Promise<void> } => {
	const v = document.createElement('div');
	v.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;background:#000;opacity:0;transition:opacity .3s ease;z-index:2147483000;pointer-events:none;color:#e8e8ee;font:600 22px/1 Inter,system-ui,sans-serif;letter-spacing:.02em';
	v.textContent = word;
	document.body.appendChild(v);
	requestAnimationFrame(() => { v.style.opacity = '1'; });
	return { done: async () => { v.style.opacity = '0'; await sleep(350); v.remove(); } };
};
