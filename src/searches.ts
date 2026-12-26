/**
 * Searches that go on by themselves. One takes up to a minute, and assistants
 * give up at about the same time, so a search belongs to nobody's call: it
 * stands in a line in the storage, one of them asks Matrix at a time, and
 * whoever wants its answer waits for it a while or comes back later. The same
 * question again joins the search that's there.
 *
 * Everything here that reads and then writes does so in one step of the storage,
 * where several processes on a computer, or several requests on Cloudflare, can't meet.
 */
import { randomInt } from "node:crypto";
import type { Kept } from "./kept.ts";
import { Tell, type Why, whyOf } from "./tell.ts";
import { HOUR, MINUTE } from "./when.ts";

/** One that asks, and nine behind it: two questions over five days each */
export const LINE = 10;
/** So long a search can take with everything around it. Whatever comes later is too late */
export const ASKING_MS = 150_000;
/** And so much earlier it has to be done by itself */
const MARGIN_MS = 5_000;
/** An answer is good for whoever asks the same within this time */
const SAME_MS = 30 * MINUTE;
/** And a failure, so that a service in trouble isn't asked again at once */
const FAILED_MS = 2 * MINUTE;
/** How long an answer is kept */
export const KEPT_MS = 2 * HOUR;
const LOOK_MS = 500;
/** What one usually takes, to tell how long the wait is */
const USUAL_MS = 50_000;

export const CUT_OFF = "This search was cut off, for example by an update of this server or because its program ended. Search again. That says nothing about flights or prices.";

interface InLine<A> {
  id: string;
  /** What was asked, as a mark that says nothing about it */
  key: string;
  asked: A;
  /** Which process or object asks it */
  by: string;
  state: "waiting" | "asking";
  /** Since when it's in this state */
  since: number;
  /** After this it's over, whatever still comes */
  until: number;
}
type Ended<A, R> = { at: number; asked: A } & ({ state: "done"; result: R } | { state: "failed"; why: Why });
export type Seen<A, R> = Ended<A, R> | { state: "asking" | "waiting"; asked: A; waitMs: number; ahead: number };

export interface Part<A> {
  question: string;
  asked: A;
}
export interface Together<A> {
  asked: A;
  /** Its searches, in the order they're asked */
  ids: string[];
}

/** Easy to read out: no letters or digits that look alike */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const newId = (): string => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

/** Who runs the searches */
export interface Here {
  /** This process or object, by a name that's never used again */
  me: string;
  /** Whether another one can still be at work */
  isThere?: (who: string) => boolean;
  /** Hears of each search's work, which nobody waits for */
  goesOn?: (work: Promise<void>) => void;
}

export class Searches<A, R> {
  private kept: Kept;
  private run: (asked: A, by: number) => Promise<R>;
  private me: string;
  private isThere: (who: string) => boolean;
  private goesOn: (work: Promise<void>) => void;

  constructor(kept: Kept, run: (asked: A, by: number) => Promise<R>, { me, isThere = () => false, goesOn = () => undefined }: Here) {
    this.kept = kept;
    this.run = run;
    this.me = me;
    this.isThere = (who) => who === me || isThere(who);
    this.goesOn = goesOn;
  }

  /** The search for the same, when it's under way or its answer is new enough. */
  same(question: string): string | undefined {
    const key = this.keyOf(question);
    const under = this.line().find((e) => e.key === key);
    if (under) return under.id;
    const id = this.kept.get<string>(`same ${key}`);
    return id !== undefined && this.kept.get(`search ${id}`) ? id : undefined;
  }

  /** Throws when there are too many. Everything else must have been checked. */
  enter(question: string, asked: A): string {
    const { ids, added } = this.kept.whole(() => this.enterEach([{ question, asked }]));
    this.start(added);
    return ids[0]!;
  }

  /** One question that's several searches, asked in this order. They enter the line together or not at all, and those that are there already are joined. The same question again keeps its id while what was found is new enough, with a new search for each that failed. */
  enterTogether(question: string, asked: A, parts: Part<A>[]): string {
    const { id, added } = this.kept.whole(() => {
      const { ids, added } = this.enterEach(parts);
      const key = `same ${this.keyOf(question)}`;
      const had = this.kept.get<string>(key);
      // What was found stays under its id: only what failed is replaced there
      const isKept = (one: string): boolean => ids.includes(one) || this.look(one)?.state !== "done";
      const id = had !== undefined && this.together(had)?.ids.every(isKept) ? had : this.unusedId(this.line());
      this.kept.put(`together ${id}`, { asked, ids } satisfies Together<A>, KEPT_MS);
      this.kept.put(key, id, SAME_MS);
      return { id, added };
    });
    this.start(added);
    return id;
  }

  /** Inside a step of the storage */
  private enterEach(parts: Part<A>[]): { ids: string[]; added: { id: string; asked: A }[] } {
    // Somebody else can have asked it since the first look
    const had = parts.map(({ question }) => this.same(question));
    let line = this.line();
    const more = had.filter((id) => id === undefined).length;
    const over = line.length + more - LINE;
    if (over > 0) throw new Tell(`${line.length} searches are already under way or in line, ${LINE} are the most, and this needs ${more} more. Get their answers with fares_results first, and ask this one in about ${Math.ceil((over * USUAL_MS) / 1000)} seconds.`);
    const added: { id: string; asked: A }[] = [];
    const ids = parts.map(({ question, asked }, i) => {
      if (had[i] !== undefined) return had[i];
      const id = this.unusedId(line);
      const now = this.kept.now();
      line = [...line, { id, key: this.keyOf(question), asked, by: this.me, state: "waiting", since: now, until: now + LINE * ASKING_MS }];
      added.push({ id, asked });
      return id;
    });
    if (added.length) this.save(line);
    return { ids, added };
  }
  private unusedId(line: InLine<A>[]): string {
    for (;;) {
      const id = newId();
      if (!line.some((e) => e.id === id) && !this.kept.get(`search ${id}`) && !this.kept.get(`together ${id}`)) return id;
    }
  }
  /** Only once they're written down */
  private start = (added: { id: string; asked: A }[]): void => added.forEach(({ id, asked }) => this.goesOn(this.go(id, asked)));

  /** The id of the same question, if each of its searches would be joined. `partOf`: what each of them asked. */
  sameTogether(question: string, partOf: (asked: A, i: number) => string): string | undefined {
    const id = this.kept.get<string>(`same ${this.keyOf(question)}`);
    const had = id === undefined ? undefined : this.together(id);
    return had?.ids.every((one, i) => this.same(partOf(had.asked, i)) === one) ? id : undefined;
  }

  /** Undefined when the id isn't one of several searches together, or not any more. */
  together = (id: string): Together<A> | undefined => this.kept.get<Together<A>>(`together ${id}`);

  /** Undefined when there's none of that name, or not any more. */
  look(id: string): Seen<A, R> | undefined {
    const line = this.line();
    const ahead = line.findIndex((e) => e.id === id);
    const entry = line[ahead];
    // One that has left the line meanwhile was written down in the same step
    if (!entry) return this.kept.get<Ended<A, R>>(`search ${id}`);
    const [first] = line;
    const left = first!.state === "asking" ? Math.max(USUAL_MS - (this.kept.now() - first!.since), 0) : USUAL_MS;
    return { state: entry.state, asked: entry.asked, ahead, waitMs: left + ahead * USUAL_MS };
  }

  /** The same, once it has ended or `by` has come. */
  async wait(id: string, by: number): Promise<Seen<A, R> | undefined> {
    for (;;) {
      const seen = this.look(id);
      if (!seen || seen.state === "done" || seen.state === "failed") return seen;
      const left = by - this.kept.now();
      if (left <= 0) return seen;
      await delay(Math.min(LOOK_MS, left));
    }
  }

  // The search itself, which nobody has to wait for

  private async go(id: string, asked: A): Promise<void> {
    try {
      for (;;) {
        const by = this.begin(id);
        if (by === "gone") return;
        if (by !== "not yet") {
          this.end(id, await this.answer(asked, by));
          return;
        }
        await delay(LOOK_MS);
      }
    } catch {
      // Nothing could be written down. Then its time in the line ends it
    }
  }
  private async answer(asked: A, by: number): Promise<{ result: R } | { why: Why; isFault: boolean }> {
    try {
      return { result: await this.run(asked, by) };
    } catch (err) {
      return { why: whyOf(err), isFault: !(err instanceof Tell) };
    }
  }

  /** The first in the line asks, and nobody else. Says by when it must be done. */
  private begin(id: string): number | "not yet" | "gone" {
    return this.kept.whole(() => {
      const [first, ...others] = this.line();
      if (first?.id !== id) return others.some((e) => e.id === id) ? "not yet" : "gone";
      const now = this.kept.now();
      this.save([{ ...first, state: "asking", since: now, until: now + ASKING_MS }, ...others]);
      return now + ASKING_MS - MARGIN_MS;
    });
  }

  /** What came after its time, or after everything was deleted, is dropped: it has been told as cut off. */
  private end(id: string, how: { result: R } | { why: Why; isFault: boolean }): void {
    const write = (ended: (at: number, asked: A) => Ended<A, R>, sameMs: number): void =>
      this.kept.whole(() => {
        const line = this.line();
        const entry = line.find((e) => e.id === id);
        if (!entry) return;
        this.kept.put(`search ${id}`, ended(this.kept.now(), entry.asked), KEPT_MS);
        if (sameMs) this.kept.put(`same ${entry.key}`, id, sameMs);
        this.save(line.filter((e) => e !== entry));
      });
    if ("why" in how) {
      const { why, isFault } = how;
      // Once the pause is over, the same question may be asked again
      const sameMs = typeof why === "string" ? FAILED_MS : Math.min(FAILED_MS, Math.max(why.until - this.kept.now(), 0));
      return write((at, asked) => ({ at, asked, state: "failed", why }), isFault ? 0 : sameMs);
    }
    try {
      write((at, asked) => ({ at, asked, state: "done", result: how.result }), SAME_MS);
    } catch {
      write((at, asked) => ({ at, asked, state: "failed", why: "Matrix answered, but the answer couldn't be kept. Ask with fewer cities or exact dates." }), 0);
    }
  }

  // The line

  private keyOf = (question: string): string => this.kept.named("question", question);
  private save = (line: InLine<A>[]): void => this.kept.put("line", line);
  private read = (): InLine<A>[] => this.kept.get<InLine<A>[]>("line") ?? [];
  private isOver = ({ by, until }: InLine<A>): boolean => until <= this.kept.now() || !this.isThere(by);

  /** Only those that somebody still works on. The others are written down as cut off, so that nobody waits for them. */
  private line(): InLine<A>[] {
    const line = this.read();
    if (!line.some(this.isOver)) return line;
    return this.kept.whole(() => {
      const [over, going] = [[] as InLine<A>[], [] as InLine<A>[]];
      for (const entry of this.read()) (this.isOver(entry) ? over : going).push(entry);
      for (const { id, asked } of over) this.kept.put(`search ${id}`, { at: this.kept.now(), asked, state: "failed", why: CUT_OFF } satisfies Ended<A, R>, KEPT_MS);
      this.save(going);
      return going;
    });
  }
}

const delay = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
