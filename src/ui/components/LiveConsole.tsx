// The Live link console (the beta only): its own window beside the main one (Settings → Debug → Open console).
// It shows the link's state, each thing Claude asked for with what was sent back, and each of your runs sent; each
// one's data when opened. The same history is on Claude's side at 127.0.0.1:8813/live.

import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { TEXT } from '../../text.js';
import { clearLive, liveLog, liveStatus, onLive } from '../../core/live.js';
import { type Store, useStore } from '../store.js';
import { Icon } from './Icon.js';
import { Switch } from './controls.js';

const T = TEXT.settings;
type LiveEntry = { n: number, at: number, dir: 'asked' | 'sent', kind: string, args?: unknown, ms?: number, ok?: boolean, error?: string, bytes?: number, saved?: string, text?: string };
const timeOf = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const sizeOf = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

export const LiveConsole = ({ store, onLiveChange, onClose }: { store: Store, onLiveChange: (on: boolean) => void, onClose: () => void }) => {
	const on = useStore(store, (s) => !!s.settings.live);
	const [log, setLog] = useState<LiveEntry[]>(liveLog());
	const [status, setStatus] = useState(liveStatus());
	const [copied, setCopied] = useState(false);
	useEffect(() => onLive(() => { setLog(liveLog()); setStatus(liveStatus()); }), []);
	const state = !on ? T.liveOff : status.state === 'connected' ? T.liveConnected(timeOf(status.contact)) : T.liveWaiting;
	const copy = () => {
		void navigator.clipboard?.writeText(JSON.stringify(log, null, 2)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined);
	};
	// dragged by its header, kept on screen; where it was moved to stays while the game is open
	const win = useRef<HTMLDivElement>(null);
	const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
		const t = e.target as Element;
		const head = t.closest('.console-head');
		if (e.button !== 0 || !head || t.closest('button, input, label') || !win.current) return;
		const el = win.current, box = el.getBoundingClientRect();
		const start = { x: e.clientX, y: e.clientY, dx: moved.x, dy: moved.y };
		(head as HTMLElement).setPointerCapture(e.pointerId);
		const move = (m: PointerEvent) => {
			moved.x = start.dx + Math.min(Math.max(m.clientX - start.x, -box.left), innerWidth - box.right);
			moved.y = start.dy + Math.min(Math.max(m.clientY - start.y, -box.top), innerHeight - box.bottom);
			el.style.setProperty('--dx', `${moved.x}px`); el.style.setProperty('--dy', `${moved.y}px`);
		};
		const up = () => { head.removeEventListener('pointermove', move as EventListener); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
		head.addEventListener('pointermove', move as EventListener);
		head.addEventListener('pointerup', up);
		head.addEventListener('pointercancel', up);
	};
	return (
		<div ref={win} className="console-win" role="dialog" aria-label={T.console} style={{ '--dx': `${moved.x}px`, '--dy': `${moved.y}px` } as React.CSSProperties} onPointerDown={drag}>
			<div className="console-head">
				<span className="title">{T.console}</span>
				<span className={`live-dot ${on ? status.state : 'off'}`} aria-hidden="true" />
				<span className="muted ellipsis">{state}</span>
				<button type="button" className="icon-btn" aria-label={TEXT.close} title={TEXT.close} onClick={onClose}><Icon name="close" /></button>
			</div>
			<div className="console-bar">
				<span className="console-switch"><Switch label={T.live} on={on} onChange={onLiveChange} />{T.live}</span>
				<span className="muted">{T.liveHistoryHelp}</span>
				<button type="button" className="btn-outline" disabled={!log.length} onClick={copy}>{copied ? T.copied : T.copy}</button>
				<button type="button" className="btn-outline" disabled={!log.length} onClick={clearLive}>{T.clearButton}</button>
			</div>
			<div className="console-list dbg-list">
				{log.length ? log.map((x) => <LiveLine key={x.n} x={x} />) : <p className="muted dbg-none">{T.liveNone}</p>}
			</div>
		</div>
	);
};
/** Where the console was moved to (from its place at the right), kept while the game is open. */
const moved = { x: 0, y: 0 };

/** One entry: its time, what it was and how it went; its data, selectable, when opened. */
const LiveLine = ({ x }: { x: LiveEntry }) => {
	const [open, setOpen] = useState(false);
	const args = x.args && typeof x.args === 'object' && Object.keys(x.args).length ? JSON.stringify(x.args) : '';
	const what = x.dir === 'asked' ? T.liveAsked(x.kind, args.length > 80 ? `${args.slice(0, 80)}…` : args) : T.liveSent(x.kind);
	const how = x.ok === false ? T.liveFailed(x.error ?? '') : x.ms === undefined ? T.liveRunning : T.liveDone(sizeOf(x.bytes ?? 0), x.saved ?? '', x.ms);
	const text = open ? x.text ?? '' : '';
	return (
		<details className={x.ok === false ? 'dbg live-failed' : 'dbg'} onToggle={(e) => setOpen(e.currentTarget.open)}>
			<summary><span>{`${timeOf(x.at)}   ${what}   ${how}`}</span></summary>
			{/* a read-only field, as the game takes the focus (and the selection) from anything that isn't one */}
			{open && <textarea className="dbg-text" readOnly spellCheck={false} rows={Math.min(30, text.split('\n').length)} value={text} />}
		</details>
	);
};
