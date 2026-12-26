/** The trips of one search, as they're kept: sorted, filtered and put together without asking Matrix. */
import type { Kind, Passengers } from "./question.ts";
import type { Day } from "./when.ts";

/** An amount as Matrix writes it, so that nothing is lost: "4582.40", "98000" */
export interface Money {
  currency: string;
  amount: string;
}

export interface Flown {
  from: string;
  to: string;
  /** "2027-05-11T16:00", as the clock at that airport says */
  leaves: string;
  arrives: string;
  /** "BR62" */
  flights: string[];
  minutes?: number;
  /** Airports in between. Undefined when there are some that Matrix didn't name */
  stops?: string[];
  cabins: string[];
  warnings: string[];
}
export interface Trip {
  /** Its place in Matrix's answer, which never changes: a part of its id */
  n: number;
  /** Matrix's own id, for the details */
  id: string;
  /** For everybody together */
  total: string;
  /** For one passenger of each kind */
  each: { pax: Passengers; price: string }[];
  airlines: string[];
  legs: Flown[];
}
export interface Found {
  /** How many Matrix has, which can be more than are here */
  count: number;
  currency: string;
  trips: Trip[];
  /** Rows that weren't understood */
  unread: number;
  /** Airports and airlines by their codes */
  names: Record<string, string>;
  session: string;
  solutionSet: string;
}

const cents = (amount: string): number => Number(amount);
const minutesOf = ({ legs }: Trip): number => legs.reduce((sum, { minutes }) => sum + (minutes ?? Infinity), 0);
export const stopsOf = ({ stops, flights }: Flown): number => stops?.length ?? flights.length - 1;
export const mostStops = ({ legs }: Trip): number => Math.max(...legs.map(stopsOf));

export const SORTS = ["price", "duration", "departure"] as const;
export type Sort = (typeof SORTS)[number];

const by: Record<Sort, (a: Trip, b: Trip) => number> = {
  price: (a, b) => cents(a.total) - cents(b.total),
  // Two unknown lengths are equal, and come last
  duration: (a, b) => (minutesOf(a) === minutesOf(b) ? 0 : minutesOf(a) - minutesOf(b)),
  departure: (a, b) => (a.legs[0]!.leaves < b.legs[0]!.leaves ? -1 : a.legs[0]!.leaves > b.legs[0]!.leaves ? 1 : 0),
};
/** By the price for everybody: Matrix's own order is only nearly by price. */
export const sorted = (trips: Trip[], sort: Sort = "price"): Trip[] => [...trips].sort((a, b) => by[sort](a, b) || by.price(a, b) || by.duration(a, b) || by.departure(a, b) || a.n - b.n);

const dayOf = (time: string): Day => time.slice(0, 10);
const clockOf = (time: string): string => time.slice(11);
const nightsBetween = (a: string, b: string): number => (Date.parse(`${dayOf(b)}T00:00Z`) - Date.parse(`${dayOf(a)}T00:00Z`)) / 86_400_000;
/** Everything that a person could choose by, but not the dates */
const same = ({ total, each, legs }: Trip): string =>
  JSON.stringify([total, each, legs.map((l) => ({ ...l, leaves: clockOf(l.leaves), arrives: clockOf(l.arrives), days: nightsBetween(l.leaves, l.arrives) }))]);

/** Those with the same price and the same flights at the same times, on other dates. Each has its whole set of dates: a mix of two may not exist. */
export function grouped(trips: Trip[]): Trip[][] {
  const groups = new Map<string, Trip[]>();
  for (const trip of trips) {
    const key = same(trip);
    const group = groups.get(key);
    if (group) group.push(trip);
    else groups.set(key, [trip]);
  }
  return [...groups.values()];
}

export type Side = "from" | "to";
/** Codes that were asked for and that no trip uses, by leg and direction. `unsure`: a city couldn't be looked up */
export interface Coverage {
  unused: { leg: number; side: Side; code: string }[];
  unsure: { leg: number; side: Side; code: string }[];
  /** The city of each airport that was looked up */
  cities: Record<string, string>;
}
export async function coverage(legs: Record<Side, string[]>[], trips: Trip[], cityOf: (airport: string) => Promise<string | undefined>): Promise<Coverage> {
  const [unused, unsure, cities]: [Coverage["unused"], Coverage["unsure"], Coverage["cities"]] = [[], [], {}];
  if (!trips.length) return { unused, unsure, cities };
  for (const [i, leg] of legs.entries()) {
    for (const side of ["from", "to"] as const) {
      const used = new Set(trips.map((t) => t.legs[i]![side]));
      const open = leg[side].filter((code) => !used.has(code));
      if (!open.length) continue;
      let isWhole = true;
      const reached = new Set<string>();
      for (const airport of used) {
        const city = (cities[airport] ??= (await cityOf(airport)) ?? "");
        if (city) reached.add(city);
        else isWhole = false;
      }
      for (const code of open) if (!reached.has(code)) (isWhole ? unused : unsure).push({ leg: i, side, code });
    }
  }
  return { unused, unsure, cities: Object.fromEntries(Object.entries(cities).filter(([, city]) => city)) };
}

/** What's missing in all of several searches for the same places */
export function inAll(all: Coverage[]): Coverage {
  const [first] = all;
  const has = (some: Coverage["unused"], one: Coverage["unused"][number]): boolean => some.some(({ leg, side, code }) => leg === one.leg && side === one.side && code === one.code);
  const open = first ? [...first.unused, ...first.unsure].filter((one) => all.every(({ unused, unsure }) => has(unused, one) || has(unsure, one))) : [];
  const { unused = [], unsure = [] } = Object.groupBy(open, (one) => (all.every(({ unused }) => has(unused, one)) ? "unused" : "unsure"));
  return { unused, unsure, cities: {} };
}

export const kindsOf = (pax: Record<string, number | undefined>, known: readonly string[]): Passengers => Object.fromEntries(Object.entries(pax).filter(([kind, n]) => known.includes(kind) && n)) as Partial<Record<Kind, number>>;
