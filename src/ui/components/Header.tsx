import { useEffect, useRef, useState } from 'react';
import { TEXT } from '../../text.js';
import { type Store, type View, useStore } from '../store.js';
import { Icon, type IconName } from './Icon.js';

const T = TEXT.header;

type Props = { store: Store, version: string, view: View, unread: boolean, onView: (view: View) => void, onClose: () => void, onCharacter: (id: number) => void, onUnlock: () => void };

/** A header menu: open or shut, and shut by a click anywhere else. */
const useMenu = () => {
	const [open, setOpen] = useState(false);
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) return;
		const away = (e: PointerEvent) => { if (!box.current?.contains(e.composedPath()[0] as Node)) setOpen(false); };
		window.addEventListener('pointerdown', away, true);
		return () => window.removeEventListener('pointerdown', away, true);
	}, [open]);
	return { open, setOpen, box };
};

/** The character picker, beside the version (as 7K Score Tracker has it): the game's character, and a menu of the
 *  others. Picking one asks first, then switches the game to it. Shown with two or more characters. */
const CharacterPicker = ({ store, onPick }: { store: Store, onPick: (id: number) => void }) => {
	const characters = useStore(store, (s) => s.characters);
	const busy = useStore(store, (s) => s.scan.status === 'scanning' || s.suggest.status === 'running');
	const { open, setOpen, box } = useMenu();
	// the character being asked about
	const [asking, setAsking] = useState(0);
	useEffect(() => { if (!open) setAsking(0); }, [open]);
	if (characters.length < 2) return null;
	const shown = characters.find((c) => c.inGame) ?? characters[0]!;
	const name = (c: { id: number, name: string }) => c.name || TEXT.header.charUnknown(c.id);
	return (
		<div className="char" ref={box}>
			<button type="button" className="char-btn" aria-haspopup="menu" aria-expanded={open} title={TEXT.header.charPick} onClick={() => setOpen(!open)}>
				<span className="ellipsis">{name(shown)}</span><span className="muted">{TEXT.header.charGen(shown.generation)}</span>
				<span className="char-caret" aria-hidden="true"><Icon name="chevron" /></span>
			</button>
			{open && (
				<div className="char-menu" role="menu">
					{characters.map((c) => (c.id === asking ? (
						// the same row, its name faded behind Cancel and Switch
						<div key={c.id} className="char-ask" role="group" aria-label={TEXT.header.switchAsk(name(c))}>
							<span className="ellipsis char-ask-name">{name(c)}</span>
							<button type="button" className="btn-outline" onClick={() => setAsking(0)}>{TEXT.header.switchCancel}</button>
							<button type="button" className="btn" disabled={busy} title={busy ? TEXT.header.switchBusy : undefined} onClick={() => { setOpen(false); onPick(c.id); }}>{TEXT.header.switchButton}</button>
						</div>
					) : (
						<button key={c.id} type="button" role="menuitemradio" aria-checked={c.id === shown.id} onClick={() => { if (c.id === shown.id) setOpen(false); else setAsking(c.id); }}>
							<span className="ellipsis">{name(c)}</span>
							{c.inGame && <span className="char-now">{TEXT.header.charInGame}</span>}
							<span className="muted">{TEXT.header.charGen(c.generation)}</span>
						</button>
					)))}
				</div>
			)}
		</div>
	);
};

const HeaderButton = ({ icon, label, on, dot, onClick }: { icon: IconName, label: string, on?: boolean, dot?: boolean, onClick: () => void }) => (
	<button type="button" className={on ? 'icon-btn on' : 'icon-btn'} aria-label={dot ? `${label} (${TEXT.header.unread})` : label} aria-pressed={on} title={label} onClick={onClick}>
		<Icon name={icon} />
		{dot && <span className="dot" aria-hidden="true" />}
	</button>
);

/** The version: clicked 5 times (each within 2 s of the last), it unlocks Debug in Settings. */
const Version = ({ version, onUnlock }: { version: string, onUnlock: () => void }) => {
	const clicks = useRef({ n: 0, at: 0 });
	const click = () => {
		const c = clicks.current, now = Date.now();
		c.n = now - c.at < 2000 ? c.n + 1 : 1;
		c.at = now;
		if (c.n >= 5) { c.n = 0; onUnlock(); }
	};
	return <button type="button" className="head-version muted" tabIndex={-1} onClick={click}>v{version}</button>;
};

export const Header = ({ store, version, view, unread, onView, onClose, onCharacter, onUnlock }: Props) => (
	<header className="head">
		<span className="title">{TEXT.name}</span>
		<Version version={version} onUnlock={onUnlock} />
		<CharacterPicker store={store} onPick={onCharacter} />
		<span className="muted head-keys">{TEXT.shortcut}</span>
		<HeaderButton icon="news" label={TEXT.header.whatsNew} on={view === 'whatsnew'} dot={unread} onClick={() => onView(view === 'whatsnew' ? 'overview' : 'whatsnew')} />
		<HeaderButton icon="settings" label={TEXT.header.settings} on={view === 'settings'} onClick={() => onView(view === 'settings' ? 'overview' : 'settings')} />
		<span className="head-sep" />
		<HeaderButton icon="close" label={TEXT.close} onClick={onClose} />
	</header>
);
