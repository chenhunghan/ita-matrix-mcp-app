/** The link that opens Matrix's own page with the same search, and one that a person copied from there. */
import { z } from "zod";
import { CABINS, codesOf, codeOf, currencyOf, dayOf, type Leg, PASSENGERS, passengersOf, TIMES, type Trips } from "../question.ts";
import { Tell } from "../tell.ts";
import { own } from "../text.ts";
import { PAGE } from "./key.ts";

const HOST = new URL(PAGE).hostname;
/** Longer ones of ours are left out: they'd fill the answer */
const MOST_OURS = 2_600;
const MOST_THEIRS = 20_000;

/** Numbers and yes or no are texts there, and "-1" is no limit. Undefined when it would be too long. */
export function linkTo({ legs, pax, cabin, extraStops, maxStops, airportChanges, onlyAvailable, currency, salesCity }: Trips, names: Record<string, string>): string | undefined {
  const form = {
    type: legs.length === 1 ? "one-way" : "multi-city",
    slices: legs.map(({ from, to, date, minus, plus, arrive, times, routing, extension }) => ({
      origin: from,
      dest: to,
      ...(routing && { routing }),
      ...(extension && { ext: extension }),
      dates: { searchDateType: "specific", departureDate: date, departureDateType: arrive ? "arrive" : "depart", departureDateModifier: String(minus * 10 + plus), departureDatePreferredTimes: times },
    })),
    options: {
      cabin,
      stops: String(maxStops ?? -1),
      extraStops: String(extraStops ?? -1),
      allowAirportChanges: String(airportChanges),
      showOnlyAvailable: String(onlyAvailable),
      ...(currency && { currency: { code: currency, displayName: currency } }),
      ...(salesCity && { salesCity: { code: salesCity, name: names[salesCity] ?? salesCity } }),
    },
    pax: Object.fromEntries(Object.entries(pax).map(([kind, n]) => [kind, String(n)])),
  };
  // The page reads one byte for each letter, so another letter goes in as its number
  const text = JSON.stringify(form).replace(/[^\0-~]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const link = `${PAGE}search?search=${encodeURIComponent(Buffer.from(text, "latin1").toString("base64"))}`;
  return link.length > MOST_OURS ? undefined : link;
}

const TEXT = z.union([z.string(), z.number(), z.boolean()]).nullish().transform((v) => (v === null || v === undefined ? "" : String(v)));
const CODES = z.array(z.string()).nullish();
const DATES = z.object({
  searchDateType: TEXT,
  departureDate: TEXT,
  departureDateType: TEXT,
  departureDateModifier: TEXT,
  departureDatePreferredTimes: z.array(z.number()).nullish(),
  returnDate: TEXT,
  returnDateType: TEXT,
  returnDateModifier: TEXT,
  returnDatePreferredTimes: z.array(z.number()).nullish(),
});
const NAMED = z.union([z.object({ code: TEXT }).transform(({ code }) => code), TEXT]);
const SLICE = z.object({ origin: CODES, dest: CODES, routing: TEXT, ext: TEXT, routingRet: TEXT, extRet: TEXT, dates: DATES });
const OPTIONS = z.object({ cabin: TEXT, stops: TEXT, extraStops: TEXT, allowAirportChanges: TEXT, showOnlyAvailable: TEXT, currency: NAMED, salesCity: NAMED });
const FORM = z.object({
  type: z.string(),
  slices: z.array(SLICE).min(1),
  options: OPTIONS,
  pax: z.record(z.string(), TEXT).nullish(),
});
type Slice = z.infer<typeof SLICE>;

const NOT_READ = "This link can't be read. Copy the address of Matrix's page once more, after its search, or give the legs instead.";

const isEmpty = (value: unknown): boolean => value === null || value === "" || (typeof value === "object" && !Object.keys(value).length);
/** The fields that this server doesn't know and that say something, in quotes: they could limit the search */
function unknownIn(json: unknown): string[] {
  const form = json as { slices: { dates: object }[]; options: object };
  const others = (value: object, known: z.ZodObject, where = ""): string[] => Object.entries(value).flatMap(([name, v]) => (Object.hasOwn(known.shape, name) || isEmpty(v) ? [] : [own(name, 40) + where]));
  return [...others(form.options, OPTIONS), ...form.slices.flatMap((slice, i) => [...others(slice, SLICE, ` (leg ${i + 1})`), ...others(slice.dates, DATES, ` (leg ${i + 1})`)]), ...others(form, FORM)];
}

/** What the person asked there, and what of it isn't known here. The link is only read, and never opened. */
export function questionOf(link: string): { question: Trips; unknown: string[] } {
  if (link.length > MOST_THEIRS) throw new Tell("This link is too long to be one of Matrix's.");
  const url = URL.parse(link.trim());
  if (!url || url.protocol !== "https:" || url.host !== HOST) throw new Tell(`Only links to ${PAGE} can be read.`);
  const text = url.searchParams.get("search");
  if (!text) throw new Tell("This link to Matrix holds no search. Copy the address after filling in the form there and searching.");
  let json: unknown;
  try {
    // A "+" that nobody encoded arrives as a space
    json = JSON.parse(Buffer.from(text.replaceAll(" ", "+"), "base64").toString("latin1"));
  } catch {
    throw new Tell(NOT_READ);
  }
  const read = FORM.safeParse(json);
  if (!read.success) throw new Tell(`${NOT_READ} Matrix's own links have the dates, the options and the passengers each in a part of its own, and this one hasn't.`);
  const { type, slices, options, pax } = read.data;
  if (!["multi-city", "one-way", "round-trip"].includes(type)) throw new Tell(NOT_READ);
  const legs = type === "round-trip" ? bothWays(slices[0]!) : type === "one-way" ? slices.slice(0, 1) : slices;
  if (legs.some(({ dates }) => dates.searchDateType !== "specific")) throw new Tell("This link is for a calendar of lowest fares. Use fares_calendar for that, or give a link with exact dates.");
  const { cabin, stops, extraStops, currency, salesCity } = options;
  if (cabin && !Object.hasOwn(CABINS, cabin)) throw new Tell(NOT_READ);
  // Somebody it doesn't know mustn't be left out in silence
  if (Object.entries(pax ?? {}).some(([kind, n]) => !Object.hasOwn(PASSENGERS, kind) && n !== "0" && n !== "")) throw new Tell(NOT_READ);
  const [most, extra] = [stops, extraStops].map((n) => (["", "-1"].includes(n) ? undefined : whole(n, 9)));
  const question: Trips = {
    what: "trips",
    legs: legs.map(legOf),
    pax: passengersOf(Object.fromEntries(Object.entries(pax ?? {}).map(([kind, n]) => [kind, whole(n || "0", 9)]))),
    cabin: (cabin || "COACH") as Trips["cabin"],
    ...(extra !== undefined && { extraStops: extra }),
    ...(most !== undefined && { maxStops: most }),
    airportChanges: options.allowAirportChanges !== "false",
    onlyAvailable: options.showOnlyAvailable !== "false",
    ...(currency && { currency: currencyOf(currency)! }),
    ...(salesCity && { salesCity: codeOf(salesCity, "The sales city") }),
  };
  return { question, unknown: unknownIn(json) };
}

const whole = (text: string, most: number): number => {
  const n = Number(text);
  if (!/^\d+$/.test(text) || n > most) throw new Tell(NOT_READ);
  return n;
};

function legOf({ origin, dest, routing, ext, dates }: Slice, i: number): Leg {
  const modifier = whole(dates.departureDateModifier || "0", 22);
  const [minus, plus] = [Math.floor(modifier / 10), modifier % 10];
  const times = [...new Set(dates.departureDatePreferredTimes ?? [])].sort();
  if (plus > 2 || times.some((t) => !TIMES[t])) throw new Tell(NOT_READ);
  return {
    from: codesOf(origin ?? [], `The origin of leg ${i + 1}`),
    to: codesOf(dest ?? [], `The destination of leg ${i + 1}`),
    date: dayOf(dates.departureDate, `The date of leg ${i + 1}`),
    minus,
    plus,
    arrive: dates.departureDateType === "arrive",
    times,
    routing: routing.trim(),
    extension: ext.trim(),
  };
}
/** The page keeps the way back in fields of its own */
const bothWays = (there: Slice): Slice[] => [
  there,
  {
    ...there,
    origin: there.dest,
    dest: there.origin,
    routing: there.routingRet,
    ext: there.extRet,
    dates: { ...there.dates, departureDate: there.dates.returnDate, departureDateType: there.dates.returnDateType, departureDateModifier: there.dates.returnDateModifier, departureDatePreferredTimes: there.dates.returnDatePreferredTimes },
  },
];
