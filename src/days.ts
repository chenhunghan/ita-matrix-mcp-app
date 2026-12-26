/** The days of one leg, each searched by itself, side by side. A day without a price is "not known", never "no flights" or "no saving". */
import { sayWhy, Tell, type Why } from "./tell.ts";
import { type Coverage, type Found, sorted, type Trip } from "./trips.ts";
import { addDays, type Day } from "./when.ts";

/** How the search of a day went. Undefined when its answer isn't kept any more */
export type Went = { state: "asking" | "waiting"; waitMs: number } | { state: "failed"; at: number; why: Why } | { state: "done"; at: number; found: Found; seen: Coverage; missing?: Why } | undefined;
export interface OneDay {
  day: Day;
  /** Its search */
  id: string;
  went: Went;
}
export interface Known {
  day: Day;
  id: string;
  found: Found;
  seen: Coverage;
  missing?: Why | undefined;
  /** Its cheapest trip */
  best: Trip;
}

export interface Compared {
  /** Those with trips, in the order of their dates */
  known: Known[];
  /** The ones in the same currency. Without one in the question it's that of the first origin, so another isn't expected */
  comparable: Known[];
  /** More than one when they cost the same */
  cheapest: Known[];
  /** The price on the day that was asked for */
  usual: string | undefined;
  open: OneDay[];
  /** By what's said of them */
  unknown: Map<string, Day[]>;
  /** Where the cheapest is the first or last that was looked at, and there are more */
  goesOn: ("earlier" | "later")[];
}

export const GAVE_NONE = "Matrix gave 0 trips";

/** `date`: the one asked for. `possible`: whether a day could be asked too. */
export function compare(all: OneDay[], date: Day, possible: (day: Day) => boolean, now: number): Compared {
  const inOrder = [...all].sort((a, b) => (a.day < b.day ? -1 : 1));
  const known = inOrder.flatMap(({ day, id, went }): Known[] => (went?.state === "done" && went.found.count ? [{ day, id, found: went.found, seen: went.seen, missing: went.missing, best: sorted(went.found.trips)[0]! }] : []));
  const open = inOrder.filter(({ went }) => went?.state === "asking" || went?.state === "waiting");
  const others = inOrder.filter((one) => !open.includes(one) && !known.some(({ day }) => day === one.day));
  const unknown = Map.groupBy(others, ({ went }) => (went?.state === "failed" ? `its search failed. ${sayWhy(went.why, now)}` : went ? GAVE_NONE : "its answer isn't kept any more"));
  // Nothing to compare, and one reason for all of it
  const went = others[0]?.went;
  if (unknown.size === 1 && others.length === all.length && went?.state === "failed") throw new Tell(`The search failed for each of its days. ${sayWhy(went.why, now)}`);
  const currency = (known.find(({ day }) => day === date) ?? known[0])?.found.currency;
  const comparable = known.filter(({ found }) => found.currency === currency);
  const least = Math.min(...comparable.map(({ best }) => Number(best.total)));
  const cheapest = comparable.filter(({ best }) => Number(best.total) === least);
  // Those that failed weren't looked at
  const looked = inOrder.filter(({ went }) => went && went.state !== "failed");
  const [first, last] = [looked[0]?.day ?? date, looked.at(-1)?.day ?? date];
  const isCheapest = (day: Day): boolean => cheapest.some((one) => one.day === day);
  return {
    known,
    comparable,
    cheapest,
    usual: comparable.find(({ day }) => day === date)?.best.total,
    open,
    unknown: new Map([...unknown].map(([reason, some]) => [reason, some.map(({ day }) => day)])),
    goesOn: [...(isCheapest(first) && possible(addDays(first, -1)) ? (["earlier"] as const) : []), ...(isCheapest(last) && possible(addDays(last, 1)) ? (["later"] as const) : [])],
  };
}

/** "56.40 less", "120 more". Undefined for the same */
export function difference(total: string, usual: string): string | undefined {
  const more = Number(total) - Number(usual);
  const decimals = Math.max(...[total, usual].map((t) => t.split(".")[1]?.length ?? 0));
  return more ? `${Math.abs(more).toFixed(decimals)} ${more < 0 ? "less" : "more"}` : undefined;
}
