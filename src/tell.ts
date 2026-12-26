import { sayWait } from "./when.ts";

/** Something the person should hear; the message is written for their assistant. Any other error's text could hold personal data. */
export class Tell extends Error {}

/** Why nothing is asked for a while. Kept as it is, and put into words when it's said: a search's failure can be read two hours later */
export interface Pause {
  why: string;
  until: number;
  /** A limit of this server is used up. Otherwise Matrix or Google said no */
  isLimit?: boolean;
}
export type Why = string | Pause;
/** After every failure: it's no answer to the question */
export const NOTHING_KNOWN = " That says nothing about flights or prices.";

export function sayWhy(why: Why, now: number): string {
  if (typeof why === "string") return why;
  const wait = why.until > now && sayWait(why.until - now);
  if (why.isLimit) return `${why.why}, and that${wait ? `'s used up. The next one is possible in ${wait}` : " was used up. Now one is possible again"}.`;
  return `${why.why} ${wait ? `Nothing more is asked for ${wait}` : "Nothing was asked for a while then, and that's over"}.${NOTHING_KNOWN}`;
}

export class Paused extends Tell {
  readonly pause: Pause;
  constructor(pause: Pause, now: number) {
    super(sayWhy(pause, now));
    this.pause = pause;
  }
}
/** What can be kept of an error. Another one's text could hold what was asked */
export const whyOf = (err: unknown): Why => (err instanceof Paused ? err.pause : err instanceof Tell ? err.message : "Something in this program went wrong.");
