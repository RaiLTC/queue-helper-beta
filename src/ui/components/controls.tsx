// The settings page's controls, each with the ARIA role screen readers expect.

import { type ReactNode, useEffect, useRef, useState } from 'react';

export const Switch = ({ label, on, onChange }: { label: string, on: boolean, onChange: (on: boolean) => void }) => (
	<button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)} />
);

export const Stepper = ({ label, value, min, max, unit = '', onChange }: { label: string, value: number, min: number, max: number, unit?: string, onChange: (v: number) => void }) => (
	<div className="stepper" role="group" aria-label={label}>
		<button type="button" aria-label={`Less ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
		<output aria-live="polite">{value}{unit}</output>
		<button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
	</div>
);

export const Segmented = <T extends string>({ label, value, options, onChange }: { label: string, value: T, options: [T, string][], onChange: (v: T) => void }) => (
	<div className="segmented" role="radiogroup" aria-label={label}>
		{options.map(([id, text]) => (
			<button key={id} type="button" role="radio" aria-checked={id === value} onClick={() => onChange(id)}>{text}</button>
		))}
	</div>
);

export const Slider = ({ label, value, min, max, step, onChange }: { label: string, value: number, min: number, max: number, step: number, onChange: (v: number) => void }) => (
	<div className="slider">
		<input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.currentTarget.value))} />
		<output>{value}%</output>
	</div>
);

export const Row = ({ label, description, sub, deeper, disabled, children }: { label: string, description?: string, sub?: boolean, deeper?: boolean, disabled?: boolean, children: ReactNode }) => (
	<div className={`setting${sub ? ' sub' : ''}${deeper ? ' deeper' : ''}${disabled ? ' disabled' : ''}`}>
		<div className="setting-label">
			<div>{label}</div>
			{description && <div className="muted">{description}</div>}
		</div>
		{children}
	</div>
);

/** A number typed in, with its unit after it (px): saved as it's typed when it's within limits, put back in them when
 *  the field is left. `onFocus` / `onBlur` let a page show what the number does while it's being edited. */
export const NumberField = ({ label, value, min, max, unit = '', before, decimal = false, onChange, onFocus, onBlur }: { label: string, value: number, min: number, max: number, unit?: string, before?: ReactNode, decimal?: boolean, onChange: (v: number) => void, onFocus?: () => void, onBlur?: () => void }) => {
	const [text, setText] = useState(String(value));
	useEffect(() => setText(String(value)), [value]);
	// the game takes focus while you type and hands it back (as 7K's fields know): so the number is selected only when
	// clicked into (Tab selects it on its own), and a blur counts only when focus has really gone a moment later
	const selectOnUp = useRef(false);
	const left = useRef(0);
	useEffect(() => () => window.clearTimeout(left.current), []);
	const done = (input: HTMLInputElement) => {
		const root = input.getRootNode() as Document | ShadowRoot;
		if (root.activeElement === input) return;
		const n = Math.min(max, Math.max(min, Number(input.value) || 0));
		setText(String(n));
		if (n !== value) onChange(n);
		onBlur?.();
	};
	return (
		<label className="field number-field">
			{before && <span className="field-unit">{before}</span>}
			<input inputMode={decimal ? 'decimal' : 'numeric'} aria-label={label} value={text} maxLength={4}
				onChange={(e) => { const t = e.currentTarget.value.replace(decimal ? /[^0-9.]/g : /[^0-9]/g, ''); setText(t); const n = Number(t); if (t && n >= min && n <= max) onChange(n); }}
				onPointerDown={(e) => { const root = e.currentTarget.getRootNode() as Document | ShadowRoot; selectOnUp.current = root.activeElement !== e.currentTarget; }}
				onMouseUp={(e) => { if (!selectOnUp.current) return; selectOnUp.current = false; e.preventDefault(); e.currentTarget.select(); }}
				onFocus={() => { window.clearTimeout(left.current); onFocus?.(); }}
				onBlur={(e) => { const input = e.currentTarget; window.clearTimeout(left.current); left.current = window.setTimeout(() => done(input), 150); }}
				onKeyDown={(e) => { if (e.key === 'Enter') { const input = e.currentTarget; input.blur(); window.clearTimeout(left.current); done(input); } }} />
			{unit && <span className="field-unit">{unit}</span>}
		</label>
	);
};
