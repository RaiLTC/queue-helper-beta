// Motion: whether to animate, and numbers that count up to their value.
// The CSS animations stop by themselves with the Animations setting (the window's `still` class) or the system's
// reduced motion; the few animations driven from script ask useMotion first.

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type Store, useStore } from './store.js';

const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Whether to animate: the Animations setting is on and the system doesn't ask for reduced motion. */
export const useMotion = (store: Store): boolean => {
	const on = useStore(store, (s) => s.settings.animations);
	return on && !reduced();
};

/** Whether numbers count up: animations on, and Counting numbers too. */
export const useCounting = (store: Store): boolean => {
	const on = useStore(store, (s) => s.settings.animNumbers);
	return useMotion(store) && on;
};

/** Ease-out (quartic): fast at first, settling into place. */
const easeOut = (t: number) => 1 - (1 - t) ** 4;

/** A number that counts from its last value to `target` over `ms`, one update a frame. The first time it counts up
 *  from 0, or with `fromStart` false starts right at its value (a number that only glides when it changes). */
export const useCountUp = (target: number, animate: boolean, ms = 700, fromStart = true): number => {
	const first = animate && fromStart ? 0 : target;
	const [shown, setShown] = useState(first);
	const from = useRef(first);
	useEffect(() => {
		if (!animate || !Number.isFinite(target)) { from.current = target; setShown(target); return; }
		const start = performance.now(), a = from.current;
		let frame = 0;
		const step = (now: number) => {
			const t = Math.min(1, (now - start) / ms);
			const v = a + (target - a) * easeOut(t);
			from.current = v;
			setShown(v);
			if (t < 1) frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	}, [target, animate, ms]);
	return shown;
};


/** `value`, kept a moment (`ms`) after it turns null: what's folding away stays drawn while it folds. */
export const useLinger = <T,>(value: T | null, ms = 450): T | null => {
	const [kept, setKept] = useState<T | null>(value);
	useEffect(() => {
		if (value !== null) { setKept(value); return; }
		const id = setTimeout(() => setKept(null), ms);
		return () => clearTimeout(id);
	}, [value, ms]);
	return value ?? kept;
};

/**
 * A scrolling list of maps where one is picked (Per Map, Queue Forecast): only the rows in view when it's picked fold
 * away, the rest leave at once (`gone`), so the list never grows to its full length for a moment and only a few rows
 * animate. Back to all maps: the same rows unfold where they were, and the rest come back once they have.
 * Each item carries `data-key`.
 */
export const useFoldList = <K extends string | number>(list: RefObject<HTMLElement | null>, ms = 450) => {
	const [picked, setPicked] = useState<K | null>(null);
	const [near, setNear] = useState<Set<string> | null>(null);
	// the first row in view when picked: where the list scrolls back to
	const anchor = useRef<{ key: string, top: number } | null>(null);
	const timer = useRef(0);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	const itemsOf = () => [...(list.current?.children ?? [])] as HTMLElement[];
	const pick = (key: K | null) => {
		window.clearTimeout(timer.current);
		const el = list.current;
		if (key !== null && picked === null && el) {
			const box = el.getBoundingClientRect();
			const inView = itemsOf().filter((x) => { const r = x.getBoundingClientRect(); return r.bottom > box.top + 1 && r.top < box.bottom - 1; });
			const keys = new Set(inView.map((x) => x.dataset.key ?? ''));
			keys.add(String(key));
			const first = inView[0];
			anchor.current = first ? { key: first.dataset.key ?? '', top: first.getBoundingClientRect().top - box.top } : null;
			setNear(keys);
		}
		if (key === null) timer.current = window.setTimeout(() => setNear(null), ms);
		setPicked(key);
	};
	// back to all maps: the list scrolls so the first row in view before is where it was
	const place = () => {
		const el = list.current, a = anchor.current;
		if (!el || !a) return;
		const item = itemsOf().find((x) => x.dataset.key === a.key);
		if (item) el.scrollTop = item.offsetTop - el.offsetTop - a.top;
	};
	useLayoutEffect(() => { if (picked === null) place(); }, [picked]);
	useLayoutEffect(() => { if (near === null) { place(); anchor.current = null; } }, [near]);
	/** An item's class beside its own: gone while another is picked (or still folding back) and it wasn't in view. */
	const gone = (key: K) => (near && !near.has(String(key)) ? ' gone' : '');
	/** A map is picked, or the list is still folding back: it stays at full height until the fold ends. */
	const open = picked !== null || near !== null;
	return { picked, pick, gone, open };
};

/** Items a wheel tick moves. */
const STEP = 2;

/** A mouse wheel over a list moves two items a tick, gliding (--dur-3, ease-out). Trackpads scroll freely, and CSS
 *  snap settles them on an item. `ready` is whether the list is drawn, so the wheel is caught once it shows. */
export const useStepScroll = (list: RefObject<HTMLElement | null>, ready: boolean) => {
	useEffect(() => {
		const el = list.current;
		if (!el) return;
		let target: number | null = null;
		let frame = 0;
		const stop = () => { cancelAnimationFrame(frame); frame = 0; target = null; el.style.scrollSnapType = ''; };
		// the glide is drawn here, not by the browser's smooth scroll: the game may turn that off, and snap would cut it
		const glide = (to: number) => {
			cancelAnimationFrame(frame);
			const start = el.scrollTop, t0 = performance.now();
			const ms = parseFloat(getComputedStyle(el).getPropertyValue('--dur-3')) || 320;
			el.style.scrollSnapType = 'none';
			const step = (now: number) => {
				const k = Math.min(1, (now - t0) / ms);
				el.scrollTop = start + (to - start) * (1 - (1 - k) ** 3);
				if (k < 1) frame = requestAnimationFrame(step);
				else stop();
			};
			frame = requestAnimationFrame(step);
		};
		const onWheel = (e: WheelEvent) => {
			// a trackpad's small steps, zoom, or a list with nothing to scroll: left to the browser
			if (e.ctrlKey || (e.deltaMode === 0 && Math.abs(e.deltaY) < 50) || el.scrollHeight <= el.clientHeight) return;
			// layout offsets, not screen boxes: the window may be scaled while it fades
			const tops = ([...el.children] as HTMLElement[]).filter((x) => x.offsetHeight > 0)
				.map((x) => x.offsetTop - (x.offsetParent === el ? 0 : el.offsetTop));
			const from = target ?? el.scrollTop, max = el.scrollHeight - el.clientHeight;
			// two items a tick, or as many as are left
			const after = tops.filter((t) => t > from + 1), before = tops.filter((t) => t < from - 1);
			const next = e.deltaY > 0 ? after[Math.min(STEP, after.length) - 1] : before[Math.max(0, before.length - STEP)];
			// at the end: the window scrolls on instead
			if (next === undefined || (e.deltaY > 0 && from >= max - 1)) return;
			e.preventDefault();
			target = Math.min(max, Math.max(0, next));
			if (el.closest('.window.still') || reduced()) { stop(); el.scrollTop = Math.min(max, Math.max(0, next)); }
			else glide(target);
		};
		el.addEventListener('wheel', onWheel, { passive: false });
		return () => { el.removeEventListener('wheel', onWheel); stop(); };
	}, [list, ready]);
};

/** A list that fills its scrolling page down to the bottom, in whole rows (`minRows` at least): it sets `--fit`, the
 *  rows it has room for, measured in layout pixels (the window may be scaled while it opens). */
export const useFitRows = (list: RefObject<HTMLElement | null>, row: number, minRows: number, ready: boolean) => {
	useEffect(() => {
		const el = list.current, page = el?.closest<HTMLElement>('.content');
		if (!el || !page) return;
		const fit = () => {
			const card = el.closest<HTMLElement>('.card');
			const box = page.getBoundingClientRect(), at = el.getBoundingClientRect();
			const scale = page.offsetHeight ? box.height / page.offsetHeight : 1;
			const top = (at.top - box.top) / scale + page.scrollTop;
			// under the list: only the card's own padding and border (the card may stretch to the bottom itself)
			const cs = card ? getComputedStyle(card) : null;
			const below = cs ? parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth) : 0;
			const room = page.clientHeight - top - below - 2;
			el.style.setProperty('--fit', String(Math.max(minRows, Math.floor(room / row))));
		};
		const watch = new ResizeObserver(fit);
		watch.observe(page);
		const view = el.closest('.view');
		if (view) watch.observe(view);
		fit();
		return () => watch.disconnect();
	}, [list, row, minRows, ready]);
};
