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
	return { picked, pick, gone };
};
