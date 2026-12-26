/**
 * The only way to Google: the key, how often is asked, how long nothing is asked
 * after a no, and what an answer that isn't one means. Counts and pauses are in the
 * storage, so another process, or the server after a restart, knows them too.
 */
import type { Kept, Limit } from "../kept.ts";
import { NOTHING_KNOWN, type Pause, Paused, Tell } from "../tell.ts";
import { own } from "../text.ts";
import { DAY, HOUR, MINUTE } from "../when.ts";
import { API, findKey, withoutKeys } from "./key.ts";
import { type Answer, isNo, NoAnswer, type Request, type Send } from "./send.ts";

/** Searches and calendars. Google's own limit isn't known */
export const SEARCHES: Limit[] = [
  { what: "searches an hour", most: 20, ms: HOUR },
  { what: "searches a day", most: 60, ms: DAY },
];
/** Everything else: places, details, more trips, and the key */
export const SMALL: Limit[] = [{ what: "small questions", most: 120, ms: HOUR }];
/** What a filter may use of them, on the same count: it can want many at once, and details, places and new searches need some too */
export const FOR_FILTERS: Limit[] = [{ ...SMALL[0]!, most: 80 }];
export const SEARCH_MS = 100_000;
const SMALL_MS = 20_000;
/** With less time left than this, nothing is asked */
const LEAST_MS = 5_000;
const TOO_SLOW = "Matrix was too slow, and the time for this answer is over. Ask again.";
const MOST_BYTES = 10_000_000;

/** After silence or a 5xx to a small question. Waiting for a service that's down takes long each time */
export const AWAY = 2 * MINUTE;
const PAUSE: Record<number, number> = { 403: HOUR, 429: 15 * MINUTE };
const KEY_LASTS = DAY;

/** Runs one at a time: on a computer over all of its processes */
export type Alone = <T>(run: () => Promise<T>) => Promise<T>;
/** One at a time in this process, in the order they came. */
export function inTurn(): Alone {
  let last: Promise<unknown> = Promise.resolve();
  return (run) => {
    const next = last.then(run);
    last = next.catch(() => undefined);
    return next;
  };
}

/** What's asked, and what's made of the answer. `read` throws at what it can't use, and never returns less. */
export interface Question<T> {
  /** When Matrix doesn't know this one's form any more, only this one rests */
  name: "search" | "calendar" | "more" | "details" | "places";
  path: string;
  body?: unknown;
  read: (answer: unknown) => T;
  /** What an error means here, when it's about something that Matrix keeps only for a time */
  gone?: string;
}
type Kind = { limits: Limit[]; ms: number; small: boolean };
const KINDS = { small: { limits: SMALL, ms: SMALL_MS, small: true }, search: { limits: SEARCHES, ms: SEARCH_MS, small: false } } satisfies Record<string, Kind>;

/** Words of an answer that asks for more than a program can give */
const BOT_CHECK = /captcha|bgProgram|bgRequest|botguard|bot check|unusual traffic|automated (queries|requests)|attestation|not a robot/i;
/** Google's own words for a field or an address that it doesn't have */
const CHANGED = /Unknown name|Invalid JSON payload|Cannot find field|Invalid value at/i;

interface Fault {
  message?: string;
  /** "input" when it's about what was asked, such as an extension code that there isn't */
  type?: string;
  details?: { reason?: string }[];
}
const faultOf = (json: unknown): Fault | undefined => {
  const error = (json as { error?: unknown } | null | undefined)?.error;
  if (error === undefined || error === null) return undefined;
  return typeof error === "object" ? (error as Fault) : { message: String(error) };
};
const words = ({ message }: Fault): string => (typeof message === "string" && message.trim() ? `: ${own(withoutKeys(message))}` : "");

export class Matrix {
  private kept: Kept;
  private send: Send;
  private alone: Alone;
  private key: { value: string; until: number } | undefined;

  constructor(kept: Kept, send: Send, alone: Alone) {
    this.kept = kept;
    this.send = send;
    this.alone = alone;
  }

  /** A place, details, more trips: one at a time, beside a search. `by` is when its answer has to be there. */
  small = <T>(question: Question<T>, by: number, limits = SMALL): Promise<T> => this.ask(question, { ...KINDS.small, limits }, by, this.alone);
  /** Those who call it take care that there's one at a time. */
  search = <T>(question: Question<T>, by: number): Promise<T> => this.ask(question, KINDS.search, by, (run) => run());

  /** Throws when a search couldn't be asked now, before anybody waits for it. */
  ready(name: "search" | "calendar"): void {
    this.check(name, SEARCHES);
  }

  private async ask<T>({ name, path, body, read, gone }: Question<T>, kind: Kind, by: number, alone: Alone): Promise<T> {
    // Told without looking for a key first
    this.check(name, kind.limits);
    let key = await this.keyNow(by);
    for (let tries = 1; ; tries++) {
      const { status, text } = await this.turn(alone, by, () => this.once({ url: API + path, key, ...(body !== undefined && { body }) }, name, kind, by));
      const json = parsed(text);
      const fault = faultOf(json);
      if (fault && isBadKey(fault)) {
        const next = tries === 1 ? await this.keyNow(by, key) : key;
        // Refused for its key, so nothing was searched yet
        if (next !== key) {
          key = next;
          continue;
        }
        throw this.rest("Matrix doesn't take the key of its own page from this server.", HOUR);
      }
      if (BOT_CHECK.test(json === undefined ? text : (fault?.message ?? ""))) throw this.botCheck();
      if (status === 400 && CHANGED.test(fault?.message ?? "")) throw this.rest("Matrix's form has changed, and this server doesn't know the new one. It needs an update.", HOUR, name);
      if (gone && fault) throw new Tell(gone);
      if (status !== 200) throw new Tell(`Matrix answered with an error (${status})${fault ? words(fault) : ""}.${NOTHING_KNOWN}`);
      if (fault?.type === "input") throw new Tell(`Matrix doesn't accept this question${words(fault)}. Correct it and search again.${NOTHING_KNOWN}`);
      if (fault) throw new Tell(`Matrix answered with an error${words(fault)}.${NOTHING_KNOWN}`);
      try {
        if (json === undefined) throw new Error("not JSON");
        return read(json);
      } catch {
        // Not what was thrown: its text could hold a part of the answer
        throw new Tell(`Matrix answered in a form that this server doesn't know.${NOTHING_KNOWN}`);
      }
    }
  }

  /** Runs when it's its turn, unless that comes so late that nobody waits for the answer any more. */
  private turn<T>(alone: Alone, by: number, run: () => Promise<T>): Promise<T> {
    return new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Tell(TOO_SLOW)), by - LEAST_MS - this.kept.now());
      alone(() => (clearTimeout(timer), run())).then(done, fail);
    });
  }

  /** One request that may go out, is counted before it does, and got an answer that isn't a no. */
  private async once(what: Request, name: string, { limits, ms, small }: Kind, by: number): Promise<{ status: number; text: string }> {
    this.check(name, limits);
    const left = by - this.kept.now();
    if (left < LEAST_MS) throw new Tell(TOO_SLOW);
    const allowed = this.kept.allow(...limits);
    if (!allowed.ok) throw this.full(limits, allowed.waitMs);
    let answer: Answer;
    try {
      answer = await this.send(what, { ms: Math.min(ms, left), bytes: MOST_BYTES });
    } catch (err) {
      if (!(err instanceof NoAnswer)) throw err;
      // When it had less time than usual, that says little about Matrix
      if (small && left >= ms) throw this.rest("Matrix didn't answer.", AWAY);
      throw new Tell(`Matrix didn't answer in time, or the connection broke.${NOTHING_KNOWN}`);
    }
    const { status, headers } = answer;
    const text = new TextDecoder().decode(answer.body);
    if (isNo(status) || (status >= 300 && status < 400)) {
      if (BOT_CHECK.test(text) || /\/sorry\b/.test(headers["location"] ?? "")) throw this.botCheck();
      if (isNo(status)) throw this.rest(`Google turned this server's request away (${status}).`, pauseOf(answer, this.kept.now()));
    }
    if (status >= 500 && small) throw this.rest(`Matrix answered with an error (${status}).`, AWAY);
    return { status, text };
  }

  // What's allowed

  private check(name: string, limits: Limit[]): void {
    for (const what of ["all", name]) {
      const rest = this.kept.get<Pause>(`rest ${what}`);
      if (rest) throw new Paused(rest, this.kept.now());
    }
    const waitMs = this.kept.full(...limits);
    if (waitMs !== undefined) throw this.full(limits, waitMs);
  }
  private full(limits: Limit[], waitMs: number): Paused {
    const now = this.kept.now();
    return new Paused({ why: `This server asks Matrix at most ${limits.map(({ what, most }) => `${most} ${what}`).join(" and ")}`, until: now + waitMs, isLimit: true }, now);
  }

  /** Remembers that nothing should be asked, and says so. A shorter pause never ends a longer one. */
  private rest(why: string, ms: number, what = "all"): Paused {
    const name = `rest ${what}`;
    const now = this.kept.now();
    const had = this.kept.get<Pause>(name);
    if (had && had.until >= now + ms) return new Paused({ why, until: had.until }, now);
    const rest = { why, until: now + ms };
    this.kept.put(name, rest, ms);
    return new Paused(rest, now);
  }
  private botCheck = (): Tell => this.rest("Google now asks for its bot check. This server can't pass it and doesn't try. Matrix's own page still works.", DAY);

  // The key

  private known(): string | undefined {
    const now = this.kept.now();
    // Written down only where the storage hides it. A computer's file doesn't, and there it's found anew by each process
    const key = this.key ?? (this.kept.hides ? this.kept.get<{ value: string; until: number }>("key") : undefined);
    return key && key.until > now ? key.value : undefined;
  }
  /** `not`: the one that Matrix has just refused. The same one again means that the page has no other. */
  private async keyNow(by: number, not?: string): Promise<string> {
    const usable = (): string | undefined => {
      const key = this.known();
      return key === not ? undefined : key;
    };
    return (
      usable() ??
      this.turn(this.alone, by, async () => {
        // Another question can have found it meanwhile
        const meanwhile = usable();
        if (meanwhile) return meanwhile;
        const value = await findKey(async (url) => {
          const { status, text } = await this.once({ url }, "key", KINDS.small, by);
          return status === 200 ? text : "";
        });
        if (!value) throw this.rest("Matrix's page has changed, and this server doesn't find its way there any more. It needs an update.", HOUR);
        this.key = { value, until: this.kept.now() + KEY_LASTS };
        if (this.kept.hides) this.kept.put("key", this.key, KEY_LASTS);
        return value;
      })
    );
  }
}

/** Google's servers can put this before JSON */
const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text.replace(/^\)\]\}'\s*/, ""));
  } catch {
    return undefined;
  }
};
const isBadKey = ({ message, details }: Fault): boolean =>
  (Array.isArray(details) && details.some((d) => d?.reason === "API_KEY_INVALID")) || (typeof message === "string" && /API key (not valid|expired|not found)/i.test(message));

/** How long nothing is asked after a no, unless Google asks for longer */
function pauseOf({ status, headers }: Answer, now: number): number {
  const after = headers["retry-after"] ?? "";
  const asked = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - now || 0;
  return Math.min(Math.max(asked, PAUSE[status] ?? 0), DAY);
}
