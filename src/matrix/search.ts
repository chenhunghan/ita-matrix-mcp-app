/** A search and all of its trips: what's asked, and what's made of the answers. */
import { z } from "zod";
import { type Choices, headcount, type Leg, type Passengers, PASSENGERS, TIMES, type Trips } from "../question.ts";
import { plain } from "../text.ts";
import { type Flown, type Found, kindsOf, type Money, type Trip } from "../trips.ts";
import type { Question } from "./ask.ts";

/** The first answer has so many trips, and one more question brings the rest */
export const FIRST = 25;
export const MOST_TRIPS = 500;

export const choicesOf = ({ pax, cabin, extraStops, maxStops, airportChanges, onlyAvailable, currency, salesCity }: Choices) => ({
  pax,
  cabin,
  ...(extraStops !== undefined && { maxLegsRelativeToMin: extraStops }),
  ...(maxStops !== undefined && { maxStopCount: maxStops }),
  changeOfAirport: airportChanges,
  checkAvailability: onlyAvailable,
  ...(currency && { currency }),
  ...(salesCity && { salesCity }),
});

const sliceOf = ({ from, to, date, minus, plus, arrive, times, routing, extension }: Leg) => ({
  origins: from,
  destinations: to,
  date,
  dateModifier: { minus, plus },
  isArrivalDate: arrive,
  filter: { warnings: { values: [] } },
  selected: false,
  ...(times.length > 0 && { timeRanges: times.map((t) => ({ min: TIMES[t]!.min, max: TIMES[t]!.max })) }),
  ...(routing && { routeLanguage: routing }),
  ...(extension && { commandLine: extension }),
});
/** The same for the search and for what's asked of it later */
export const inputsOf = (question: Trips) => ({ filter: {}, page: { current: 1, size: FIRST }, sorts: "default", firstDayOfWeek: "SUNDAY", sliceIndex: 0, slices: question.legs.map(sliceOf), ...choicesOf(question) });

// What comes back

/** "EUR4582.40" */
export const MONEY = z
  .string()
  .regex(/^[A-Z]{3}\d+(\.\d+)?$/)
  .transform((text): Money => ({ currency: text.slice(0, 3), amount: text.slice(3) }));
/** "2027-05-12T07:15+07:00": what the clock there says. The rest isn't needed */
export const TIME = z
  .string()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d/)
  .transform((text) => text.slice(0, 16));
const PLACE = z.object({ code: z.string().min(1), name: z.string().optional() });
const CARRIER = z.object({ code: z.string().min(1), shortName: z.string().optional() });
export const PAX = z.record(z.string(), z.number().optional());

const SLICE = z.object({
  origin: PLACE,
  destination: PLACE,
  departure: TIME,
  arrival: TIME,
  flights: z.array(z.string()).min(1),
  cabins: z.array(z.string()).optional(),
  duration: z.number().positive().optional(),
  stops: z.array(PLACE).optional(),
  ext: z.object({ warnings: z.object({ types: z.array(z.string()).optional(), overnight: z.boolean().optional() }).optional() }).optional(),
});
const SOLUTION = z.object({
  id: z.string().min(1),
  displayTotal: MONEY,
  pricings: z.array(z.object({ displayPrice: MONEY, ext: z.object({ pax: PAX }) })).optional(),
  itinerary: z.object({
    slices: z.array(SLICE),
    carriers: z.array(CARRIER).optional(),
    ext: z.object({ warnings: z.object({ changeOfAirportTrip: z.boolean().optional() }).optional() }).optional(),
  }),
});
const ANSWER = z.object({
  session: z.string().min(1),
  solutionSet: z.string().min(1),
  // Without a list and its count it's a failure, and never "none"
  solutionList: z.object({ solutionCount: z.number().int().nonnegative(), solutions: z.array(z.unknown()).optional() }),
});

const names = (all: { code: string; name?: string | undefined; shortName?: string | undefined }[]): [string, string][] => all.flatMap(({ code, name, shortName }) => ((name ?? shortName) ? [[plain(code, 5), plain((name ?? shortName)!)]] : []));

/** What each pays, times how many they are, has to be the total. Otherwise it isn't what it's taken for, and is left out. */
export function adds(total: string, each: { pax: Passengers; price: string }[]): boolean {
  const sum = each.reduce((all, { pax, price }) => all + headcount(pax) * Number(price), 0);
  return Math.abs(sum - Number(total)) <= 0.01 * each.reduce((n, { pax }) => n + headcount(pax), 1);
}

function flownOf(slice: z.infer<typeof SLICE>): Flown {
  const { origin, destination, departure, arrival, flights, cabins, duration, stops, ext } = slice;
  const warnings = [...new Set([...(ext?.warnings?.types ?? []), ...(ext?.warnings?.overnight ? ["OVERNIGHT"] : [])])].map((w) => plain(w, 40)).sort();
  return {
    from: plain(origin.code, 5),
    to: plain(destination.code, 5),
    leaves: departure,
    arrives: arrival,
    flights: flights.map((f) => plain(f, 12)),
    ...(duration !== undefined && { minutes: duration }),
    ...(stops ? { stops: stops.map((s) => plain(s.code, 5)) } : flights.length === 1 && { stops: [] }),
    cabins: [...new Set(cabins ?? [])].map((c) => plain(c, 20)),
    warnings,
  };
}

/** The trips that can be used. A row that can't is counted, and never left out in silence. */
function readTrips(answer: unknown, legs: number): Found {
  const { session, solutionSet, solutionList } = ANSWER.parse(answer);
  const rows = solutionList.solutions ?? [];
  // Many without one, or one of none, isn't an answer
  if ((solutionList.solutionCount === 0) !== (rows.length === 0)) throw new Error("the count isn't true");
  const all: Record<string, string> = {};
  const trips: Trip[] = [];
  let currency = "";
  for (const [i, row] of rows.entries()) {
    const read = SOLUTION.safeParse(row);
    if (!read.success) continue;
    const { id, displayTotal, pricings = [], itinerary } = read.data;
    currency ||= displayTotal.currency;
    if (itinerary.slices.length !== legs || displayTotal.currency !== currency) continue;
    Object.assign(all, Object.fromEntries([...names(itinerary.slices.flatMap((s) => [s.origin, s.destination, ...(s.stops ?? [])])), ...names(itinerary.carriers ?? []).map(([code, name]) => [`airline ${code}`, name])]));
    const each = pricings.map(({ displayPrice, ext }) => ({ pax: kindsOf(ext.pax, Object.keys(PASSENGERS)), price: displayPrice.amount }));
    trips.push({
      n: i + 1,
      id,
      total: displayTotal.amount,
      each: pricings.every((p) => p.displayPrice.currency === currency) && adds(displayTotal.amount, each) ? each : [],
      airlines: (itinerary.carriers ?? []).map((c) => plain(c.code, 5)),
      legs: itinerary.slices.map(flownOf),
      warnings: itinerary.ext?.warnings?.changeOfAirportTrip ? ["CHANGE_OF_AIRPORT_TRIP"] : [],
    });
  }
  if (rows.length && !trips.length) throw new Error("no row was understood");
  return { count: solutionList.solutionCount, currency, trips, unread: rows.length - trips.length, names: all, session, solutionSet };
}

export const searchFor = (question: Trips): Question<Found> => ({
  name: "search",
  path: "/v1/search",
  body: { summarizers: ["solutionList", "currencyNotice"], summarizerSet: "wholeTrip", name: "specificDatesSlice", inputs: inputsOf(question) },
  read: (answer) => readTrips(answer, question.legs.length),
});

/** All trips of a search that has been made, up to 500. */
export const allOf = (question: Trips, { session, solutionSet, trips }: Found): Question<Found> => ({
  name: "more",
  path: "/v1/summarize",
  body: { summarizers: ["solutionList"], summarizerSet: "wholeTrip", inputs: { ...inputsOf(question), page: { current: 1, size: MOST_TRIPS } }, session, solutionSet },
  read(answer) {
    const found = readTrips(answer, question.legs.length);
    // Another search's, or one that has ended: what's here already is better
    if (found.trips.length < trips.length) throw new Error("not the same search");
    return { ...found, session, solutionSet };
  },
});
