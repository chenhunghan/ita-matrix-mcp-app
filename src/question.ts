/** What can be asked of Matrix, in one form, however it was asked: two questions that mean the same are the same text. */
import { Tell } from "./tell.ts";
import { and, count } from "./text.ts";
import { addDays, type Day, daysBetween, isDay, sayLongDay, todayIn } from "./when.ts";

/** By Matrix's own names */
export const PASSENGERS = {
  adults: ["adult", "adults"],
  seniors: ["senior", "seniors"],
  youth: ["youth", "youths"],
  children: ["child", "children"],
  infantsInSeat: ["infant with a seat", "infants with a seat"],
  infantsInLap: ["infant on a lap", "infants on a lap"],
} as const;
export type Kind = keyof typeof PASSENGERS;
export type Passengers = Partial<Record<Kind, number>>;
const KINDS = Object.keys(PASSENGERS) as Kind[];

export const CABINS = { COACH: "economy", "PREMIUM-COACH": "premium economy", BUSINESS: "business", FIRST: "first" } as const;
export type Cabin = keyof typeof CABINS;

/** The page's six windows, by their place there */
export const TIMES = [
  { said: "before 8", min: "00:00", max: "8:00" },
  { said: "8-11", min: "8:00", max: "11:00" },
  { said: "11-14", min: "11:00", max: "14:00" },
  { said: "14-17", min: "14:00", max: "17:00" },
  { said: "17-21", min: "17:00", max: "21:00" },
  { said: "after 21", min: "21:00", max: "23:59" },
] as const;

export const MOST = { legs: 6, passengers: 9, daysAhead: 331, codes: 10, letters: 120, stops: 3 } as const;

export interface Leg {
  from: string[];
  to: string[];
  date: Day;
  minus: number;
  plus: number;
  /** The date is the arrival's */
  arrive: boolean;
  /** Places in TIMES */
  times: number[];
  routing: string;
  extension: string;
}
export interface Choices {
  pax: Passengers;
  cabin: Cabin;
  /** More stops than the least possible. Undefined: any number */
  extraStops?: number;
  /** Only from a link */
  maxStops?: number;
  airportChanges: boolean;
  onlyAvailable: boolean;
  /** Undefined: Matrix takes those of the first origin */
  currency?: string;
  salesCity?: string;
}
export interface Trips extends Choices {
  what: "trips";
  legs: Leg[];
}
export interface Month extends Choices {
  what: "month";
  from: string;
  to: string;
  start: Day;
  /** For a round trip. Undefined: one way */
  nights?: { min: number; max: number };
}

/** "vie" and " VIE " are the same */
export function codeOf(text: string, what: string): string {
  const code = text.trim().toUpperCase();
  if (!/^[A-Z0-9]{3}$/.test(code)) throw new Tell(`${what} has to be a code of three letters, such as VIE. fares_places finds the code of a city or airport.`);
  return code;
}
export function codesOf(texts: string[], what: string): string[] {
  const codes = [...new Set(texts.map((t) => codeOf(t, what)))].sort();
  if (!codes.length) throw new Tell(`${what} is missing.`);
  if (codes.length > MOST.codes) throw new Tell(`${what} can have at most ${MOST.codes} codes, and one or two give the best prices.`);
  return codes;
}
export function currencyOf(text: string | undefined): string | undefined {
  const code = text?.trim().toUpperCase();
  if (!code) return undefined;
  if (!/^[A-Z]{3}$/.test(code)) throw new Tell("The currency has to be a code of three letters, such as EUR.");
  return code;
}
export function dayOf(text: string, what: string): Day {
  if (!isDay(text.trim())) throw new Tell(`${what} has to be a day that exists, written as 2027-05-12.`);
  return text.trim();
}

/** Only those there are, always in the same order. Nobody at all is one adult */
export function passengersOf(given: Passengers | undefined): Passengers {
  const some = KINDS.flatMap((kind) => (given?.[kind] ? [[kind, given[kind]] as const] : []));
  const pax: Passengers = some.length ? Object.fromEntries(some) : { adults: 1 };
  const all = headcount(pax);
  if (all > MOST.passengers) throw new Tell(`Matrix takes at most ${MOST.passengers} passengers, and these are ${all}.`);
  return pax;
}
export const headcount = (pax: Passengers): number => Object.values(pax).reduce((sum, n) => sum + n, 0);
/** "2 adults and 2 children" */
export const sayPassengers = (pax: Passengers): string => and(KINDS.flatMap((kind) => (pax[kind] ? [count(pax[kind], PASSENGERS[kind][0], PASSENGERS[kind][1])] : [])));
/** "adult", for one of them */
export const sayOne = (pax: Passengers): string => KINDS.flatMap((kind) => (pax[kind] ? [PASSENGERS[kind][0]] : [])).join(" or ") || "passenger";

/** What can be said without asking anybody: how many legs, and in which order. */
export function checkLegs(legs: Leg[]): void {
  if (!legs.length || legs.length > MOST.legs) throw new Tell(`A trip has 1 to ${MOST.legs} legs, and this one has ${legs.length}.`);
  legs.forEach(({ date, routing, extension }, i) => {
    const before = legs[i - 1];
    if (before && daysBetween(before.date, date) < 0) throw new Tell(`Leg ${i + 1} is on ${sayLongDay(date)}, before leg ${i}, on ${sayLongDay(before.date)}. Give the legs in the order they're flown.`);
    if ([routing, extension].some((t) => t.length > MOST.letters)) throw new Tell(`Routing and extension codes can have at most ${MOST.letters} characters for a leg.`);
  });
}
/** Which legs have days either way, by their place */
export const flexibleLegs = ({ legs }: Trips): number[] => legs.flatMap(({ minus, plus }, i) => (minus + plus ? [i] : []));
/** The days of one leg that can be asked for while the others keep theirs, in their order, and those that can't: the two checks here would refuse them. */
export function daysOf({ legs }: Trips, i: number, zone: string | undefined, now: number): { can: Day[]; cannot: Day[] } {
  const { date, minus, plus } = legs[i]!;
  const today = todayIn(zone, now);
  const [first, last] = [legs[i - 1]?.date ?? today, legs[i + 1]?.date ?? addDays(today, MOST.daysAhead)];
  const { can = [], cannot = [] } = Object.groupBy(Array.from({ length: minus + plus + 1 }, (_, n) => addDays(date, n - minus)), (day) => (day >= first && day <= last ? "can" : "cannot"));
  return { can, cannot };
}
/** The same question with one leg exactly on a day */
export const onDay = (question: Trips, i: number, date: Day): Trips => ({ ...question, legs: question.legs.map((leg, n) => (n === i ? { ...leg, date, minus: 0, plus: 0 } : leg)) });
/** Whether a leg could start where the one before ended, going by the places that were asked for. A city is all of its airports: `cities` has the city of each code. */
export const canMeet = (to: string[], from: string[], cities: Record<string, string>): boolean => to.some((a) => from.some((b) => a === b || a === cities[b] || b === cities[a]));
/** Today is what it is where the trip begins. */
export function checkDays(days: Day[], zone: string | undefined, now: number): void {
  const today = todayIn(zone, now);
  for (const day of days) {
    if (day < today) throw new Tell(`${sayLongDay(day)} is over. Give a day from today on.`);
    if (daysBetween(today, day) > MOST.daysAhead) throw new Tell(`${sayLongDay(day)} is too far ahead: Matrix knows ${MOST.daysAhead} days, up to ${sayLongDay(addDays(today, MOST.daysAhead))}.`);
  }
}

/** Matrix stops after a time, and a wide search then misses even cheap trips. From ten searches, so a first guess. */
export const isWide = ({ legs }: Trips): boolean =>
  legs.some(({ from, to, minus, plus }) => {
    const pairs = from.length * to.length;
    return pairs > 3 || (pairs > 1 && minus + plus > 0);
  });
export const isFlexible = (question: Trips): boolean => flexibleLegs(question).length > 0;

/** The same for every way to ask the same: whoever makes a question writes its parts in the same order. */
export const sameText = (question: Trips | Month): string => JSON.stringify(question);
