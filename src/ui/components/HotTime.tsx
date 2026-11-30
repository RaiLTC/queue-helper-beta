// A time with its numbers coloured by unit, as Queue Strain's Levels had it: under a minute green, minutes yellow,
// hours orange, days red, months and years purple; the unit letters small and dim ("1h40m", "~3d 5h").

import { Fragment } from 'react';

const PART = /(\d+(?:\.\d+)?[a-z]+)/;
const ONE = /^(\d+(?:\.\d+)?)([a-z]+)$/;

export const HotTime = ({ text }: { text: string }) => (
	<>{text.split(PART).map((part, i) => {
		const m = ONE.exec(part);
		return m ? <Fragment key={i}><span className={`t-num u-${m[2]}`}>{m[1]}</span><small className="t-unit">{m[2]}</small></Fragment> : part;
	})}</>
);
