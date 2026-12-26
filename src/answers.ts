/**
 * What the tools say. 0 trips, a failure and a part of an answer are three
 * different things, and none of them shows that there are no flights. A price is
 * always said with whom it's for.
 */
import type { Kept } from "./kept.ts";
import { FOR_FILTERS, type Matrix, SMALL } from "./matrix/ask.ts";
import { monthFor, type Months } from "./matrix/calendar.ts";
import { type Details, detailsOf, type Pricing, type Segment } from "./matrix/details.ts";
import { compare, difference, GAVE_NONE, type OneDay } from "./days.ts";
import { linkTo, questionOf } from "./matrix/link.ts";
import { type Place, Places, sayPlace } from "./matrix/places.ts";
import { adds, allOf, searchFor } from "./matrix/search.ts";
import { CABINS, canMeet, checkDays, checkLegs, type Choices, codeOf, codesOf, currencyOf, dayOf, daysOf, flexibleLegs, headcount, isFlexible, isWide, type Leg, type Month, onDay, type Passengers, passengersOf, sameText, sayOne, sayPassengers, TIMES, type Trips } from "./question.ts";
import { type Here, KEPT_MS, Searches, type Seen, type Together } from "./searches.ts";
import type { AskedDetails, AskedMonth, AskedPlaces, AskedResults, AskedTrips } from "./server.ts";
import { Paused, sayWhy, Tell, type Why, whyOf } from "./tell.ts";
import { and, count, type Line, own, plain, whole } from "./text.ts";
import { type Coverage, coverage, type Flown, type Found, grouped, inAll, mostStops, type Sort, sorted, stopsOf, type Trip } from "./trips.ts";
import { addDays, addMonth, type Day, daysBetween, HOUR, MINUTE, sayDay, sayLength, sayLongDay, sayMoment, sayWait, todayIn, weekday } from "./when.ts";

/** So long a call waits for its search, from when it came: assistants give up after about a minute */
export const PATIENCE = 50_000;
/** Characters of an answer, without what a long trip needs */
export const SIZES = { search: 3_500, results: 2_500 } as const;
const MOST_LINES = 10;
/** Other dates of a line, besides the ones it's shown with */
const MOST_DATES = 3;
/** The best trips of several days together */
const MOST_OF_DAYS = 5;

const sayAge = (ms: number): string => (ms < MINUTE ? "" : `, ${ms < HOUR ? sayWait(ms - (ms % MINUTE)) : "over an hour"} ago`);
const NOTHING_HERE = "That doesn't show that there are none";
const RESEARCH = "Prices are for research, not an offer: check with the airline.";
const FLEXIBLE = "±1 or ±2 days can miss cheaper trips. For the best price, search the dates you like as exact ones, and one city at a time.";
const WIDE = "A wide search: prices can be far too high, because Matrix stops before it has looked at everything. Ask again with one or two cities a leg, or exact dates.";

/** With what the places in it are: their names, their cities, and the zone of the first, if Matrix gives one. `days`: those of a question that's a search for each, in their order */
type Asked = { question: Trips | Month; names: Record<string, string>; cities?: Record<string, string>; zone?: string; days?: Day[] };
type Result = { what: "trips"; found: Found; seen: Coverage; missing?: Why } | { what: "month"; month: Months };
type Done = Extract<Seen<Asked, Result>, { state: "done" }>;

export class Answers {
  private now: () => number;
  private matrix: Matrix;
  private places: Places;
  private searches: Searches<Asked, Result>;

  constructor(kept: Kept, matrix: Matrix, here: Here) {
    this.now = kept.now;
    this.matrix = matrix;
    this.places = new Places(kept, matrix);
    this.searches = new Searches(kept, (asked, by) => this.run(asked, by), here);
  }

  /** The search itself, long after its question has been checked. */
  private async run({ question }: Asked, by: number): Promise<Result> {
    if (question.what === "month") return { what: "month", month: await this.matrix.search(monthFor(question), by) };
    let found = await this.matrix.search(searchFor(question), by);
    let missing: Why | undefined;
    if (found.count > found.trips.length + found.unread) {
      try {
        found = await this.matrix.small(allOf(question, found), by);
      } catch (err) {
        // What there is goes on, and says so
        missing = whyOf(err);
      }
    }
    // Which city an airport belongs to is only needed to say what's missing, so a failure here loses nothing else
    const cityOf = (code: string) => this.places.byCode(code, by).then((place) => place?.city, () => undefined);
    return { what: "trips", found, seen: await coverage(question.legs, found.trips, cityOf), ...(missing !== undefined && { missing }) };
  }

  // The tools

  async search(asked: AskedTrips): Promise<string> {
    const by = this.now() + PATIENCE;
    if (Boolean(asked.link) === Boolean(asked.legs?.length)) throw new Tell("Give either the legs of the trip or a link to Matrix.");
    const extra = asked.link && (["passengers", "cabin", "extra_stops", "airport_changes", "only_available", "currency", "sales_city"] as const).filter((name) => (name === "passengers" ? isAnybody(asked.passengers) : asked[name] !== undefined));
    if (extra && extra.length) throw new Tell(`A link already says ${and([...extra])}. Give the link alone, or the legs with everything else.`);
    const { question, unknown }: { question: Trips; unknown: string[] } = asked.link ? questionOf(asked.link) : { question: { what: "trips", legs: asked.legs!.map(legOf), ...choicesOf(asked) }, unknown: [] };
    checkLegs(question.legs);
    const legs = flexibleLegs(question).map((i) => `leg ${i + 1}`);
    // Each day is a search of its own, and two legs with five would be 25 of them. A link is asked as Matrix's page would
    if (!asked.link && legs.length > 1) throw new Tell(`Days either way go on one leg at a time, because each day is a search of its own. Ask first with flex_days on ${legs[0]} only, the others on their dates. Then on ${legs.slice(1).join(", then on ")}, with the cheapest day found so far for the others.`);
    if (asked.link) return this.ask(question, unknown.length > 0 && `This link also has ${and(unknown.slice(0, 10))}, which this server doesn't know. The search is made without that, so it can differ from the one on Matrix.`, by);
    return this.ask(question, !isAnybody(asked.passengers) && NOBODY_GIVEN, by);
  }

  async calendar(asked: AskedMonth): Promise<string> {
    const by = this.now() + PATIENCE;
    const { nights_min: min, nights_max: max } = asked;
    if (min !== undefined && max !== undefined && min > max) throw new Tell("nights_min is more than nights_max.");
    const nights = min ?? max;
    const [from, to] = [codeOf(asked.from, "from"), codeOf(asked.to, "to")];
    const text = asked.month_from.trim();
    const isMonth = /^\d{4}-\d\d$/.test(text);
    let start = dayOf(isMonth ? `${text}-01` : text, "month_from");
    if (isMonth) {
      // The month that has already begun
      const today = todayIn((await this.place(from, by)).zone, this.now());
      if (today.startsWith(text)) start = today;
    }
    const question: Month = { what: "month", from, to, start, ...(nights !== undefined && { nights: { min: min ?? nights, max: max ?? nights } }), ...choicesOf(asked) };
    return this.ask(question, !isAnybody(asked.passengers) && NOBODY_GIVEN, by);
  }

  async results(asked: AskedResults): Promise<string> {
    const by = this.now() + PATIENCE;
    const id = asked.search.trim().toLowerCase();
    const together = this.searches.together(id);
    if (together) {
      if (Object.entries(asked).some(([name, v]) => name !== "search" && v !== undefined)) throw new Tell(`Search ${id} is several, one for each day. Sort and filter one of them: ${together.ids.map((one, i) => `${one} for ${sayDay(together.asked.days![i]!)}`).join(", ")}.`);
      return this.sayByDay(id, await this.waitForAll(together, by), false);
    }
    const seen = await this.searches.wait(id, by);
    if (!seen) throw new Tell(notKept(id));
    if (seen.state !== "done") return sayUnfinished(id, seen, this.now());
    const choices = { sort: asked.sort, max_stops: asked.max_stops, airline: asked.airline, place: asked.place, after: asked.after, same_as: asked.same_as };
    const given = Object.entries(choices).filter(([, v]) => v !== undefined);
    if (seen.result.what === "month") {
      if (given.length) throw new Tell(`This search is a calendar, which has no ${and(given.map(([name]) => name))}.`);
      return this.say(id, seen, false);
    }
    return given.length ? this.sayMore(id, seen, seen.result, choices, by) : this.say(id, seen, false);
  }

  async details({ trip: text }: AskedDetails): Promise<string> {
    const by = this.now() + PATIENCE;
    const { id, n } = tripIdOf(text);
    const seen = this.searches.look(id);
    if (!seen) throw new Tell(notKept(id));
    const { question } = seen.asked;
    if (seen.state !== "done" || seen.result.what !== "trips" || question.what !== "trips") throw new Tell(`There's no trip ${plain(text, 20)}. ${HOW_IDS}`);
    const trip = seen.result.found.trips.find((t) => t.n === n);
    if (!trip) throw new Tell(`There's no trip ${plain(text, 20)}. ${HOW_IDS}`);
    return sayDetails(`${id}-${n}`, question, seen.result.found, trip, await this.matrix.small(detailsOf(question, seen.result.found, trip), by));
  }

  async findPlaces({ name }: AskedPlaces): Promise<string> {
    const found = await this.places.byName(name, this.now() + PATIENCE);
    if (!found.length) return `Matrix found no place by the name ${own(name, 60)}. It knows English names only: try the English one, a larger city nearby, or a part of the name.`;
    return [
      `Places by the name ${own(name, 60)}${found.length === 10 ? ", the first ten" : ""}:`,
      ...found.map((p) => `- ${p.code}: ${p.name}${p.type === "city" ? " (city, all its airports)" : p.city === p.code ? "" : ` (in ${p.cityName}, ${p.city})`}`),
    ].join("\n");
  }

  // Asking

  private async ask(question: Trips | Month, note: Line, by: number): Promise<string> {
    if (question.what === "trips" && flexibleLegs(question).length === 1) return this.askByDay(question, note, by);
    const text = sameText(question);
    // Joined before anything is looked up or counted
    let id = this.searches.same(text);
    if (id === undefined) {
      this.matrix.ready(question.what === "month" ? "calendar" : "search");
      id = this.searches.enter(text, { question, ...(await this.check(question, by)) });
    }
    const seen = await this.searches.wait(id, by);
    if (!seen) throw new Tell(notKept(id));
    if (seen.state !== "done") return [sayUnfinished(id, seen, this.now()), note].filter(Boolean).join(" ");
    return this.say(id, seen, note);
  }

  /** Matrix's own days either way were seen to give nothing, or four times the price, where the exact dates had cheap trips: docs/matrix.md. So each day is asked by itself, the one asked for first, then the nearest. */
  private async askByDay(question: Trips, note: Line, by: number): Promise<string> {
    const [leg] = flexibleLegs(question) as [number];
    const { date } = question.legs[leg]!;
    const text = sameText(question);
    const same = this.searches.sameTogether(text, ({ days }, i) => sameText(onDay(question, leg, days![i]!)));
    if (same !== undefined) return this.sayByDay(same, await this.waitForAll(this.searches.together(same)!, by), note);
    const places = await this.check(question, by);
    const days = daysOf(question, leg, places.zone, this.now()).can.sort((a, b) => Math.abs(daysBetween(date, a)) - Math.abs(daysBetween(date, b)));
    const parts = days.map((day) => onDay(question, leg, day)).map((one) => ({ question: sameText(one), asked: { question: one, ...places } }));
    // What's there already is told also when nothing more can be asked now
    if (!parts.some((part) => this.searches.same(part.question))) this.matrix.ready("search");
    const id = this.searches.enterTogether(text, { question, ...places, days }, parts);
    return this.sayByDay(id, await this.waitForAll(this.searches.together(id)!, by), note);
  }
  /** Until none of them is under way any more, or `by` has come */
  private async waitForAll(together: Together<Asked>, by: number): Promise<Together<Asked>> {
    for (const id of together.ids) await this.searches.wait(id, by);
    return together;
  }

  /** All that can be wrong with a question, found out before a search is spent on it. What the places in it are. */
  private async check(question: Trips | Month, by: number): Promise<Omit<Asked, "question">> {
    const codes = question.what === "month" ? [question.from, question.to] : question.legs.flatMap(({ from, to }) => [...from, ...to]);
    const places: Record<string, Place> = {};
    for (const code of [...codes, ...(question.salesCity ? [question.salesCity] : [])]) places[code] ??= await this.place(code, by);
    const { zone } = places[codes[0]!]!;
    checkDays(question.what === "month" ? [question.start] : question.legs.map(({ date }) => date), zone, this.now());
    return { names: Object.fromEntries(Object.entries(places).map(([code, place]) => [code, sayPlace(place)])), cities: Object.fromEntries(Object.entries(places).map(([code, { city }]) => [code, city])), ...(zone && { zone }) };
  }
  private async place(code: string, by: number): Promise<Place> {
    const place = await this.places.byCode(code, by);
    if (!place) throw new Tell(noPlace(code));
    return place;
  }

  // Saying

  private say(id: string, { at, asked, result }: Done, note: Line): string {
    const made = `Search ${id}, made ${sayMoment(at)}${sayAge(this.now() - at)}.`;
    const { question, names } = asked;
    if (question.what === "month") return sayMonth(made, question, names, (result as Extract<Result, { what: "month" }>).month, note);
    const { found, seen, missing } = result as Extract<Result, { what: "trips" }>;
    const head = [`${made} ${sayChoices(question)}`, note, sayLegs(question, names)];
    const link = linkTo(question, names);
    const last = link ? `${RESEARCH} The same search on Matrix: ${link}` : RESEARCH;
    if (!found.count) return whole([sayNone(question), ...head, link && `The same search on Matrix: ${link}`]);

    const groups = grouped(sorted(found.trips));
    const best = groups[0]![0]!;
    const before: Line[] = [
      isWide(question) && WIDE,
      sayMissing(found, missing, this.now()),
      ...head,
      `${count(found.trips.length, "trip")}${groups.length < found.trips.length ? `, in ${count(groups.length, "group")} with the same price and flights` : ""}. The cheapest costs ${sayPrice(found, best, question.pax)}${sayEach(found, best, question.pax)}.`,
      sayCoverage(seen, names),
      isFlexible(question) && FLEXIBLE,
    ];
    return sayGroups(id, found, asked, groups, 0, before, [last], SIZES.search, "");
  }

  /** One question as a search for each day: how they compare, then the best trips of all of them. */
  private sayByDay(id: string, { asked, ids }: Together<Asked>, note: Line): string {
    const now = this.now();
    const [question, days] = [asked.question as Trips, asked.days!];
    const { pax } = question;
    const [leg] = flexibleLegs(question) as [number];
    const { date, minus, plus } = question.legs[leg]!;
    const all = ids.map((one, i): OneDay => {
      const seen = this.searches.look(one);
      return { id: one, day: days[i]!, went: seen?.state === "done" ? { state: "done", at: seen.at, ...(seen.result as Extract<Result, { what: "trips" }>) } : seen };
    });
    const { can } = daysOf({ ...question, legs: question.legs.map((l, i) => (i === leg ? { ...l, minus: minus + 1, plus: plus + 1 } : l)) }, leg, asked.zone, now);
    const { known, comparable, cheapest, usual, open, unknown, goesOn } = compare(all, date, (day) => can.includes(day), now);
    const [best] = cheapest;
    const partial = known.filter(({ found, missing }) => sayMissing(found, missing, now));
    // The same in all can still be another price for an adult
    const each = new Set(cheapest.map((one) => sayEach(one.found, one.best, pax)));
    const isUsual = cheapest.some(({ day }) => day === date);

    const row = ({ day, id, went }: OneDay): string => {
      const its = known.find((one) => one.day === day);
      const head = `- ${weekday(day)} ${sayDay(day)}${day === date ? ", the day asked for" : ""}: `;
      if (!its) return `${head}${went?.state === "asking" ? "searching now" : went?.state === "waiting" ? "in line" : "not known"}`;
      const against = day === date ? undefined : !comparable.includes(its) ? "in another currency, so not compared" : usual !== undefined && (difference(its.best.total, usual) ?? "the same");
      return `${head}${[sayPrice(its.found, its.best, pax), against, count(its.found.count, "trip")].filter(Boolean).join(", ")} (search ${id}) ${sayMissing(its.found, its.missing, now) || ""}`.trim();
    };
    const times = all.flatMap(({ went }) => (went && "at" in went ? [went.at] : [])).sort((a, b) => a - b);
    const [from, to] = [times[0], times.at(-1)].map((at) => at !== undefined && sayMoment(at));
    const waitMs = Math.max(10_000, ...open.map(({ went }) => (went && "waitMs" in went ? went.waitMs : 0)));
    const notAsked = Array.from({ length: minus + plus + 1 }, (_, n) => addDays(date, n - minus)).filter((day) => !days.includes(day));
    const limits = unknown.has(GAVE_NONE) && limitsOf(question).join(", ");
    const link = best && linkTo(onDay(question, leg, best.day), asked.names);
    const before: Line[] = [
      open.length > 0 && `Still searching: ${all.length - open.length} of ${count(all.length, "day")} done. That's normal, because each is a search of its own. It goes on by itself. Get the rest with fares_results, search ${id}, in about ${Math.ceil(waitMs / 10_000) * 10} seconds.`,
      isWide(onDay(question, leg, date)) && WIDE,
      partial.length > 0 && `NOT ALL: of ${and(partial.map(({ day }) => sayDay(day)))} only a part of the trips is here, and a cheaper one can be among the others.`,
      best && `Cheapest of the days known: ${and(cheapest.map(({ day }) => sayDay(day)))}, ${sayPrice(best.found, best.best, pax)}${each.size === 1 ? [...each][0] : ""}${usual === undefined || isUsual ? "" : `, ${difference(best.best.total, usual)} than on ${sayDay(date)}`}.${goesOn.length ? ` Days ${goesOn.join(" or ")} than these weren't looked at, and can be cheaper.` : ""}`,
      ...[...unknown].map(([why, some]) => `Not known for ${and(some.map(sayDay))}: ${why}${why.endsWith(".") ? "" : "."}`),
      unknown.size > 0 && `That doesn't show that there are no flights then, or that another day saves nothing.${limits ? ` What can have left trips out: ${limits}.` : ""}`,
      notAsked.length > 0 && `Not asked: ${and(notAsked.map(sayDay))}, because a day that's over, too far ahead or on the wrong side of another leg can't be.`,
      `Search ${id}, each day of leg ${leg + 1} by itself${from ? `, made ${from}${from === to ? "" : ` to ${to}`}${sayAge(now - times[0]!)}` : ""}. ${sayChoices(question)}`,
      note,
      sayLegs(question, asked.names),
      ...[...all].sort((a, b) => (a.day < b.day ? -1 : 1)).map(row),
      sayCoverage(inAll(known.map(({ seen }) => seen)), asked.names),
    ];
    const after = `${RESEARCH}${link ? ` The cheapest day on Matrix: ${link}` : ""}`;
    if (!best) return whole([...before, after]);

    const owners = new Map(comparable.flatMap((one) => one.found.trips.map((trip) => [trip, one.id] as const)));
    const found = { currency: best.found.currency, names: Object.assign({}, ...comparable.map((one) => one.found.names)) as Record<string, string> };
    const groups = grouped(sorted([...owners.keys()]));
    const answer = (n: number): Line[] => {
      const shown = groups.slice(0, n);
      return [...before, "The best trips of these days:", ...shown.map((g) => sayGroup((t) => `${owners.get(t)}-${t.n}`, found, asked, g, Infinity)), "More of a day, sorted or filtered: fares_results with its own search.", sayAirports(question, found.names, shown), after];
    };
    return fitting(answer, Math.min(MOST_OF_DAYS, groups.length), SIZES.search);
  }

  private async sayMore(id: string, { at, asked }: Done, { found, seen, missing }: Extract<Result, { what: "trips" }>, choices: Pick<AskedResults, "sort" | "max_stops" | "airline" | "place" | "after" | "same_as">, by: number): Promise<string> {
    const question = asked.question as Trips;
    // Whoever reads on has seen the start. Without a trip to go on from, this can be the first that's read of it
    const isFirst = choices.after === undefined && choices.same_as === undefined;
    const head = [
      isWide(question) && WIDE,
      sayMissing(found, missing, this.now()),
      `Search ${id}, made ${sayMoment(at)}. ${sayChoices(question)}`,
      ...(isFirst ? [sayLegs(question, asked.names), sayCoverage(seen, asked.names), isFlexible(question) && FLEXIBLE] : []),
    ];
    if (!found.count) return whole([sayNone(question), ...head]);
    const sort: Sort = choices.sort ?? "price";
    const all = sorted(found.trips, sort);
    if (choices.same_as !== undefined) return this.sayDates(id, found, asked, all, choices.same_as, head);

    const airlines = choices.airline === undefined ? undefined : airlinesOf(found, choices.airline);
    const place = choices.place === undefined ? undefined : codeOf(choices.place, "place");
    const others = all.filter((t) => (choices.max_stops === undefined || mostStops(t) <= choices.max_stops) && (!airlines || t.airlines.some((code) => airlines.includes(code))));
    const { fits, unsure, why } = place === undefined ? { fits: others, unsure: 0, why: undefined } : await this.through(place, others, seen.cities, by);
    const chosen = [choices.max_stops !== undefined && `with at most ${count(choices.max_stops, "stop")} on each leg`, airlines && `with a flight of ${airlines.map((code) => airlineOf(found, code)).join(" or ")}`, place && `through ${place}`].filter(Boolean).join(" and ");
    const hidden = all.length - fits.length - unsure;
    if (!fits.length && unsure) return whole([...head, `Not known for ${count(unsure, "trip")} whether ${unsure === 1 ? "it goes" : "they go"} ${chosen}, because ${why}${hidden ? ` The other ${hidden} of this search ${hidden === 1 ? "doesn't" : "don't"}.` : ""} ${NOTHING_HERE}.`]);
    if (!fits.length) return whole([...head, `None of the ${all.length} trips of this search goes ${chosen}. ${NOTHING_HERE}: search again with that as a routing or extension code.`]);
    const groups = grouped(fits);
    const from = choices.after === undefined ? 0 : 1 + groups.findIndex((g) => g.some((t) => t.n === numberIn(id, choices.after!)));
    if (choices.after !== undefined && !from) throw new Tell(`${plain(choices.after, 20)} isn't in this list. Give the last trip that was shown, with the same choices as then.`);
    const filters = chosen && `Only trips ${chosen}: ${fits.length} of ${all.length}, so ${hidden} hidden.${unsure ? ` Not known for ${unsure} more, because ${why}` : ""}`;
    if (from >= groups.length) return whole([...head, filters, "That was the last one: there are no more in this search."]);
    return sayGroups(id, found, asked, groups, from, [...head, filters, `Sorted by ${sort}${sort === "duration" ? ", all legs together" : ""}.`], [RESEARCH], SIZES.results, sayAgain(choices));
  }

  /** Those that go through a place, also where they only stop. A city is all of its airports, so the city of each is looked up; where that can't be done, it isn't known. */
  private async through(place: string, trips: Trip[], known: Record<string, string>, by: number): Promise<{ fits: Trip[]; unsure: number; why: string }> {
    const cities = { ...known };
    const failed = new Set<string>();
    let trouble: Tell | undefined;
    const cityOf = async (code: string): Promise<Place | undefined> =>
      this.places.byCode(code, by, FOR_FILTERS).catch((err: unknown) => {
        failed.add(code);
        trouble = err instanceof Tell ? err : undefined;
        return undefined;
      });
    const codesIn = ({ legs }: Trip): string[] => legs.flatMap((l) => [l.from, l.to, ...(l.stops ?? [])]);
    const isThere = (t: Trip): boolean => codesIn(t).some((code) => code === place || cities[code] === place);
    if (!trips.every(isThere)) {
      const its = await cityOf(place);
      if (!its && !failed.delete(place)) throw new Tell(noPlace(place));
      // TYO is HND and NRT. HND is only itself, and so is SIN, a city with one airport
      if (!its || its.type === "city") {
        const uses = Map.groupBy(trips.flatMap((t) => [...new Set(codesIn(t))]), (code) => code);
        for (const [code] of [...uses].sort(([, a], [, b]) => b.length - a.length)) {
          if (cities[code] || !trips.some((t) => codesIn(t).includes(code) && !isThere(t))) continue;
          const city = (await cityOf(code))?.city;
          if (city) cities[code] = city;
          // Matrix can also not know it
          else failed.add(code);
        }
      }
    }
    const others = trips.filter((t) => !isThere(t));
    const isUnnamed = (t: Trip): boolean => t.legs.some((l) => !l.stops);
    const open = [...failed].filter((code) => others.some((t) => codesIn(t).includes(code)));
    const shown = open.length > 6 ? [...open.slice(0, 5), `${open.length - 5} others`] : open;
    const why = [open.length > 0 && `the city of ${and(shown)} couldn't be looked up`, others.some(isUnnamed) && "Matrix doesn't say where a trip stops"].filter(Boolean).join(" and ");
    return { fits: trips.filter(isThere), unsure: others.filter((t) => isUnnamed(t) || codesIn(t).some((code) => failed.has(code))).length, why: [`${why}.`, open.length > 0 && trouble && sayTrouble(trouble, this.now())].filter(Boolean).join(" ") };
  }

  /** Every set of dates with the same price and flights. */
  private sayDates(id: string, found: Found, asked: Asked, all: Trip[], as: string, head: Line[]): string {
    const n = numberIn(id, as);
    const group = grouped(all).find((g) => g.some((t) => t.n === n));
    if (!group) throw new Tell(`There's no trip ${plain(as, 20)}. ${HOW_IDS}`);
    const shown = group.find((t) => t.n === n)!;
    const dates = byDate(group).map((t) => `${sayDates(t)} (${id}-${t.n})`);
    return whole([...head, `The same price and flights as ${id}-${n} on ${count(dates.length, "set")} of dates. Only these sets, not a mix of them:`, sayTrip(`${id}-${n}`, found, asked, shown), dates.join("; "), RESEARCH], SIZES.results);
  }
}

// What was asked

const NOBODY_GIVEN = "No passengers were given, so this is for 1 adult.";
/** Assistants send all kinds as null, or as 0 */
const isAnybody = (passengers: AskedTrips["passengers"]): boolean => Object.values(passengers ?? {}).some(Boolean);
const noPlace = (code: string): string => `Matrix knows no city or airport with the code ${code}. fares_places finds the right one.`;
const HOW_IDS = "Trips have ids such as k7m2x-17, given with each of them: not their place in a list.";
const notKept = (id: string): string => `There's no search ${plain(id, 20)} here. Answers are kept for ${KEPT_MS / HOUR} hours. Search again.`;

function tripIdOf(text: string): { id: string; n: number } {
  const [, id, n] = /^([a-z0-9]{5})-(\d{1,4})$/.exec(text.trim().toLowerCase()) ?? [];
  if (!id) throw new Tell(`${own(text, 20)} isn't a trip's id. ${HOW_IDS}`);
  return { id, n: Number(n) };
}
/** Only of this search: another one's trip with the same number is another trip */
function numberIn(search: string, text: string): number {
  const { id, n } = tripIdOf(text);
  if (id !== search) throw new Tell(`Trip ${plain(text, 20)} is of another search, not of ${search}.`);
  return n;
}

function legOf(leg: NonNullable<AskedTrips["legs"]>[number], i: number): Leg {
  const n = i + 1;
  return {
    from: codesOf(leg.from, `from of leg ${n}`),
    to: codesOf(leg.to, `to of leg ${n}`),
    date: dayOf(leg.date, `The date of leg ${n}`),
    minus: leg.flex_days ?? 0,
    plus: leg.flex_days ?? 0,
    arrive: leg.arrive ?? false,
    times: [...new Set(leg.times ?? [])].map((said) => TIMES.findIndex((t) => t.said === said)).sort(),
    routing: (leg.routing ?? "").trim(),
    extension: (leg.extension ?? "").trim(),
  };
}
const CABIN_CODES = Object.fromEntries(Object.entries(CABINS).map(([code, said]) => [said, code])) as Record<string, Trips["cabin"]>;
function choicesOf({ passengers, cabin, extra_stops, airport_changes, only_available, currency, sales_city }: Pick<AskedTrips, "passengers" | "cabin" | "extra_stops" | "airport_changes" | "only_available" | "currency" | "sales_city">): Choices {
  const { adults, children, youths, seniors, infants_in_seat, infants_in_lap } = passengers ?? {};
  const pax = { adults, children, youth: youths, seniors, infantsInSeat: infants_in_seat, infantsInLap: infants_in_lap };
  const money = currencyOf(currency);
  return {
    pax: passengersOf(Object.fromEntries(Object.entries(pax).filter(([, n]) => n))),
    cabin: CABIN_CODES[cabin ?? "economy"]!,
    extraStops: extra_stops ?? 1,
    airportChanges: airport_changes ?? true,
    onlyAvailable: only_available ?? true,
    ...(money && { currency: money }),
    ...(sales_city && { salesCity: codeOf(sales_city, "sales_city") }),
  };
}

/** Everything that isn't as usual is said, so that nobody compares two prices that aren't for the same. */
function sayChoices({ pax, cabin, extraStops, maxStops, airportChanges, onlyAvailable, currency, salesCity }: Choices, forWhom = `prices for all ${headcount(pax)} together`): string {
  return [
    `${CABINS[cabin][0]!.toUpperCase()}${CABINS[cabin].slice(1)}, ${sayPassengers(pax)}${headcount(pax) > 1 ? `, ${forWhom}` : ""}.`,
    extraStops !== 1 && (extraStops === undefined ? maxStops === undefined && "Any number of stops." : `At most ${count(extraStops, "more stop")} than needed.`),
    maxStops !== undefined && `At most ${count(maxStops, "stop")}.`,
    !airportChanges && "No change of airport.",
    !onlyAvailable && "Also flights that may be sold out.",
    currency && `In ${currency}.`,
    salesCity && `Sold in ${salesCity}.`,
  ].filter(Boolean).join(" ");
}
/** With the arrival's date they're the arrival's too: seen in docs/matrix.md */
const sayTimes = (times: number[]): string => times.map((t) => TIMES[t]!.said).join(" or ");
function sayLegs({ legs }: Trips, names: Record<string, string>): string {
  const said = new Set<string>();
  const name = (code: string): string => {
    if (said.has(code)) return code;
    said.add(code);
    return `${code} ${names[code] ?? ""}`.trim();
  };
  return legs
    .map(({ from, to, date, minus, plus, arrive, times, routing, extension }) =>
      [
        `${from.map(name).join(" or ")} → ${to.map(name).join(" or ")}`,
        `${arrive ? "arriving " : ""}${sayLongDay(date)}${minus && minus === plus ? ` ±${minus}` : minus || plus ? ` (${[minus && `or up to ${count(minus, "day")} before`, plus && `or up to ${count(plus, "day")} after`].filter(Boolean).join(", ")})` : ""}${arrive && times.length ? ` ${sayTimes(times)}` : ""}`,
        !arrive && times.length > 0 && `leaving ${sayTimes(times)}`,
        routing && `routing ${own(routing)}`,
        extension && `extension ${own(extension)}`,
      ].filter(Boolean).join(", "),
    )
    .join(" · ");
}

// How it went

function sayUnfinished(id: string, seen: Exclude<Seen<Asked, Result>, { state: "done" }>, now: number): string {
  if (seen.state === "failed") throw new Tell(`Search ${id} failed. ${sayWhy(seen.why, now)}`);
  const seconds = Math.max(10, Math.ceil(seen.waitMs / 10_000) * 10);
  const place = seen.ahead ? `Search ${id} waits in line, with ${count(seen.ahead, "search", "searches")} before it.` : `Still searching (id ${id}): that's normal, a search takes up to a minute.`;
  return `${place} It goes on by itself. Get the answer with fares_results in about ${seconds} seconds.`;
}

/** Whatever can have left a trip out, also when it wasn't asked for but is usual here */
function limitsOf({ legs, cabin, extraStops, maxStops, airportChanges, onlyAvailable }: Trips): string[] {
  const on = (what: string, isOn: (leg: Leg) => unknown): string | false => {
    const all = legs.flatMap((leg, i) => (isOn(leg) ? [String(i + 1)] : []));
    return all.length > 0 && `the ${what} of ${all.length === 1 ? "leg" : "legs"} ${and(all)}`;
  };
  return [
    extraStops !== undefined && `at most ${count(extraStops, "more stop")} than needed (extra_stops)`,
    maxStops !== undefined && `at most ${count(maxStops, "stop")}`,
    !airportChanges && "no change of airport (airport_changes)",
    onlyAvailable && "only flights with seats left (only_available)",
    cabin !== "COACH" && `${CABINS[cabin]} (cabin)`,
    on("times", (l) => l.times.length),
    on("routing", (l) => l.routing),
    on("extension", (l) => l.extension),
  ].filter((limit) => limit !== false);
}
/** With the next question to ask. What helped was seen: docs/matrix.md, "Days either way" */
function sayNone(question: Trips): string {
  const limits = limitsOf(question).join(", ");
  const none = `0 trips: Matrix gave none. ${NOTHING_HERE}.`;
  const next = question.legs.some(({ from, to }) => from.length * to.length > 1)
    ? "It stops after about 45 seconds, and wide searches often end with nothing. Next: one city for each leg, with exact dates."
    : isFlexible(question) && "With days either way it can give nothing where exact dates have trips, so this also doesn't show whether another day is cheaper. Next: give the legs instead of the link, with flex_days on one leg at a time. Each day is then asked by itself.";
  if (next) return `${none} ${next}${limits && ` If that gives none either, ask with fewer limits. Now: ${limits}.`}`;
  return `${none} ${limits && `Limits: ${limits}. Ask with fewer of them. `}Check the codes and the dates, or try another day.`;
}
function sayMissing({ count: all, trips, unread }: Found, missing: Why | undefined, now: number): Line {
  const here = trips.length + unread;
  return [
    all > here && `NOT ALL: ${here} of ${all} trips are here${missing ? `, because the others couldn't be fetched. ${sayWhy(missing, now)}` : ", and a cheaper one can be among the others."}`,
    unread > 0 && `NOT ALL: ${count(unread, "trip")} of Matrix's answer ${unread === 1 ? "wasn't" : "weren't"} understood and ${unread === 1 ? "is" : "are"} left out.`,
  ].filter(Boolean).join(" ");
}
function sayCoverage({ unused, unsure }: Coverage, names: Record<string, string>): Line {
  const said = new Set<string>();
  const name = (code: string): string => (said.has(code) || !names[code] ? code : (said.add(code), `${code} ${names[code]}`));
  const say = (all: Coverage["unused"]): string => {
    const places = Map.groupBy(all, ({ leg, side }) => `as the ${side === "from" ? "origin" : "destination"} of leg ${leg + 1}`);
    return [...places].map(([where, codes]) => `${codes.map(({ code }) => name(code)).join(" or ")} ${where}`).join("; ");
  };
  return [unused.length > 0 && `Not in these trips: ${say(unused)}. ${NOTHING_HERE}.`, unsure.length > 0 && `Not known whether any of these trips uses ${say(unsure)}.`].filter(Boolean).join(" ");
}

/** What stopped a filter's questions, and whether it helps to ask again */
function sayTrouble(trouble: Tell, now: number): string {
  if (!(trouble instanceof Paused)) return "What was found is kept for a day, so asking again can help.";
  const { why, until, isLimit } = trouble.pause;
  const what = isLimit ? `Filters may use ${FOR_FILTERS[0]!.most} of the ${SMALL[0]!.most} small questions that this server asks Matrix in an hour, and those are used up.` : why;
  return `${what} Asking again in ${sayWait(until - now)} can help.`;
}

// Prices

const money = (currency: string, amount: string): string => `${currency} ${amount}`;
/** For everybody, and it says so */
function sayPrice({ currency }: Pick<Found, "currency">, { total }: Trip, pax: Passengers): string {
  const all = headcount(pax);
  return `${money(currency, total)}${all > 1 ? ` for all ${all}` : ""}`;
}
/** What one of each kind pays */
const sayEach = ({ currency }: Found, { each }: Trip, pax: Passengers): string => (headcount(pax) > 1 && each.length ? ` (${each.map((e) => `each ${sayOne(e.pax)} ${money(currency, e.price)}`).join(", ")})` : "");

// Trips

const WARNINGS: Record<string, string> = {
  LONG_LAYOVER: "long layover",
  OVERNIGHT: "overnight",
  RISKY_CONNECTION: "risky connection",
  TIGHT_CONNECTION: "tight connection",
  CHANGE_OF_AIRPORT_SLICE: "change of airport",
  CHANGE_OF_TERMINAL: "change of terminal",
  PROP_PLANE: "propeller plane",
  SMALL_PROP_PLANE: "small propeller plane",
  NON_PREFERRED_CABIN: "not all in the cabin asked for",
};
const sayWarning = (code: string): string => WARNINGS[code] ?? code.toLowerCase().replaceAll("_", " ");
const sayCabin = (code: string): string => (Object.hasOwn(CABINS, code) ? CABINS[code as keyof typeof CABINS] : code.toLowerCase());
const airlineOf = ({ names }: Pick<Found, "names">, code: string): string => names[`airline ${code}`] ?? code;
/** "12 May 07:15": the date always stands with the time */
const sayTime = (time: string): string => `${sayDay(time.slice(0, 10))} ${time.slice(11)}`;

function sayLeg(leg: Flown, cabin: Trips["cabin"]): string {
  const n = stopsOf(leg);
  const others = leg.cabins.filter((c) => c !== cabin);
  return [
    `${leg.from} ${sayTime(leg.leaves)} → ${leg.to} ${sayTime(leg.arrives)}`,
    leg.flights.join(" "),
    `${leg.minutes === undefined ? "length not given" : sayLength(leg.minutes)}, ${n ? `${count(n, "stop")}${leg.stops ? ` ${leg.stops.join(", ")}` : ", where isn't said"}` : "direct"}`,
    others.length > 0 && `${leg.cabins.includes(cabin) ? "partly" : "all"} in ${and(others.map(sayCabin))}`,
    // The cabins say it better
    ...leg.warnings.filter((w) => w !== "NON_PREFERRED_CABIN" || !others.length).map(sayWarning),
  ].filter(Boolean).join(" · ");
}
/** The days on which its legs leave */
const sayDates = ({ legs }: Trip): string => legs.map((l) => sayDay(l.leaves.slice(0, 10))).join(" / ");
/** In the order of their dates, each set of them once: two trips can differ in what isn't shown */
const byDate = (group: Trip[]): Trip[] => {
  const leaves = ({ legs }: Trip): string => legs.map((l) => l.leaves).join();
  const all = [...group].sort((a, b) => (leaves(a) < leaves(b) ? -1 : 1));
  return all.filter((t, i) => !i || leaves(t) !== leaves(all[i - 1]!));
};

/** Where a trip goes on from another airport, unless the question asks for just that. Matrix marks both the same, also what was asked for */
function sayAirportChanges({ legs }: Trip, { question, cities = {} }: Asked): string[] {
  const asked = (question as Trips).legs;
  const isOdd = (i: number, next: number): boolean => legs[i]!.to !== legs[next]!.from && canMeet(asked[i]!.to, asked[next]!.from, cities);
  const last = legs.length - 1;
  return [legs.slice(1).some((_, i) => isOdd(i, i + 1)) && "a leg starts at another airport than the one before ended", last > 0 && isOdd(last, 0) && "it ends at another airport than it began"].filter((text) => text !== false);
}
const sayTrip = (id: string, found: Pick<Found, "currency" | "names">, asked: Asked, trip: Trip): string => {
  const { pax, cabin } = asked.question as Trips;
  return [`${id}: ${[sayPrice(found, trip, pax), trip.airlines.map((a) => airlineOf(found, a)).join(", "), ...sayAirportChanges(trip, asked)].filter(Boolean).join(" · ")}`, ...trip.legs.map((l) => `  ${sayLeg(l, cabin)}`)].join("\n");
};

/** One line of the list: a trip, and on which other dates it's the same. */
function sayGroup(idOf: (trip: Trip) => string, found: Pick<Found, "currency" | "names">, asked: Asked, group: Trip[], most = MOST_DATES): string {
  const [first, ...others] = byDate(group) as [Trip, ...Trip[]];
  if (!others.length) return sayTrip(idOf(first), found, asked, first);
  const more = others.length - most;
  return `${sayTrip(idOf(first), found, asked, first)}\n  The same on ${count(others.length, "other set")} of dates: ${others.slice(0, most).map((t) => `${sayDates(t)} (${idOf(t)})`).join("; ")}${more > 0 ? `, and ${more} more: same_as ${idOf(first)}` : ""}`;
}
/** The names of airports that weren't in the question */
function sayAirports({ legs }: Trips, names: Record<string, string>, shown: Trip[][]): Line {
  const asked = new Set(legs.flatMap((l) => [...l.from, ...l.to]));
  const codes = [...new Set(shown.flatMap(([t]) => t!.legs.flatMap((l) => [l.from, l.to, ...(l.stops ?? [])])))].filter((code) => !asked.has(code) && names[code]);
  return codes.length > 0 && `Airports: ${codes.map((code) => `${code} ${names[code]}`).join(", ")}.`;
}

/** The most that fit, at least one */
function fitting(answer: (n: number) => Line[], most: number, characters: number): string {
  let n = Math.min(1, most);
  while (n < most && answer(n + 1).filter(Boolean).join("\n").length <= characters) n++;
  return whole(answer(n));
}
/** As many as fit, and how to get the rest. `again`: the choices to repeat for that */
function sayGroups(id: string, found: Found, asked: Asked, groups: Trip[][], from: number, before: Line[], after: Line[], most: number, again: string): string {
  const idOf = (t: Trip): string => `${id}-${t.n}`;
  const answer = (n: number): Line[] => {
    const shown = groups.slice(from, from + n);
    const left = groups.length - from - n;
    // Any trip of the last group would do
    const last = byDate(shown.at(-1)!)[0]!;
    return [...before, ...shown.map((g) => sayGroup(idOf, found, asked, g)), left > 0 && `${count(left, "more line")}: fares_results with search ${id}, after ${idOf(last)}${again}.`, sayAirports(asked.question as Trips, found.names, shown), ...after];
  };
  return fitting(answer, Math.min(MOST_LINES, groups.length - from), most);
}
const sayAgain = (choices: Pick<AskedResults, "sort" | "max_stops" | "airline" | "place">): string => {
  const given = (["sort", "max_stops", "airline", "place"] as const).filter((name) => choices[name] !== undefined);
  return given.length ? ` and the same ${and([...given])}` : "";
};

/** By its code, else by its name: whole if there's one, else a part of it, and then all that fit. Two letters are a code, never a part: "AI" is in Air India's and in Austrian's name. */
function airlinesOf(found: Found, text: string): string[] {
  const wanted = text.trim().toLowerCase();
  const all = [...new Set(found.trips.flatMap((t) => t.airlines))].map((code) => ({ code, name: airlineOf(found, code).toLowerCase() }));
  for (const fits of [(a: { code: string }) => a.code.toLowerCase() === wanted, (a: { name: string }) => a.name === wanted, (a: { name: string }) => wanted.length > 2 && a.name.includes(wanted)]) {
    const some = all.filter(fits);
    if (some.length) return some.map((a) => a.code);
  }
  throw new Tell(`No trip of this search is with ${own(text, 40)}. ${NOTHING_HERE}. These have: ${and(all.map((a) => `${airlineOf(found, a.code)} (${a.code})`))}.`);
}

// Details

/** The largest of them, and the rest together */
const MOST_TAXES = 4;

function sayDetails(id: string, question: Trips, found: Found, trip: Trip, { total, legs, tickets }: Details): string {
  const all = headcount(question.pax);
  const isNew = total.currency !== found.currency || Number(total.amount) !== Number(trip.total);
  // Else they aren't what they're taken for, and each would be told a wrong price
  const fits = tickets.flat().every((p) => p.price.currency === total.currency) && adds(total.amount, tickets.flat().map(({ pax, price }) => ({ pax, price: price.amount })));
  const notes = [...new Set(tickets.flatMap((t) => t.flatMap((p) => p.notes)))].map((n) => own(n, 160));
  return whole([
    `Trip ${id}: ${money(total.currency, total.amount)}${all > 1 ? ` for all ${all}` : ""}. ${sayChoices(question)}`,
    isNew && `The price has changed: in the search it was ${sayPrice(found, trip, question.pax)}.`,
    ...legs.map((segments, i) => [`Leg ${i + 1}:`, ...segments.map((s, n) => saySegment(s, n < segments.length - 1))].join("\n  ")),
    tickets.length > 0 && !fits && "What each passenger pays isn't shown: Matrix's prices for each don't add up to the total.",
    ...(tickets.length ? tickets.flatMap((pricings, i) => [tickets.length > 1 && `Ticket ${i + 1} of ${tickets.length}, bought apart:`, ...sayPricings(pricings, fits)]) : ["Fares and taxes weren't in the answer."]),
    notes.length > 0 && `Notes: ${notes.join(" ")}`,
    RESEARCH,
  ]);
}

function saySegment({ carrier, flight, origin, destination, departure, arrival, duration, bookingInfos = [], legs = [], connection, codeshare, operationalFlight, ext }: Segment, goesOn: boolean): string {
  const city = (p: Segment["origin"]): string => (p.city?.name ? `${plain(p.code, 5)} ${plain(p.city.name, 40)}` : plain(p.code, 5));
  const classes = [...new Set(bookingInfos.map(({ bookingCode, cabin }) => [bookingCode && `class ${plain(bookingCode, 5)}`, cabin && sayCabin(plain(cabin, 20))].filter(Boolean).join(", ")).filter(Boolean))];
  const planes = [...new Set(legs.flatMap((l) => (l.aircraft?.shortName ? [plain(l.aircraft.shortName, 40)] : [])))];
  const real = operationalFlight?.carrier;
  const its = real && operationalFlight?.number ? `${plain(real.code, 5)}${operationalFlight.number}` : "";
  const flown = ext?.operationalDisclosure ? `${own(ext.operationalDisclosure, 120)}${its && ` (${its})`}` : real ? `flown by ${plain(real.shortName ?? real.code)}${its && ` as ${its}`}` : codeshare && "flown by another airline, which isn't named";
  // Landings on the way with the same flight number
  const via = legs.slice(0, -1).flatMap((l) => (l.destination ? [plain(l.destination.code, 5)] : []));
  return [
    [`${plain(carrier.code, 5)}${flight?.number ?? ""} ${plain(carrier.shortName ?? "")}`.trim(), `${city(origin)} ${sayTime(departure)} → ${city(destination)} ${sayTime(arrival)}`, duration !== undefined && sayLength(duration), via.length > 0 && `lands in ${and(via)} on the way`, planes.join(", "), classes.join(" / "), flown].filter(Boolean).join(" · "),
    goesOn && `Then ${[connection?.duration === undefined ? "a connection, how long isn't said" : `${sayLength(connection.duration)} in ${plain(destination.code, 5)}`, connection?.changeOfAirport && "change of airport", connection?.changeOfTerminal && "change of terminal"].filter(Boolean).join(", ")}`,
  ].filter(Boolean).join("\n  ");
}

/** What's the same as for the first kind of passenger isn't said again. */
function sayPricings(all: Pricing[], fits: boolean): string[] {
  const [first] = all.map((p) => sayPricing(p, fits));
  return all.map((p, i) => {
    const { price, fares, taxes, lines } = sayPricing(p, fits);
    if (!i) return [price, fares, taxes, lines].filter(Boolean).join(" ");
    const isSame = [fares && fares === first!.fares && "fares", taxes && taxes === first!.taxes && "taxes"].filter(Boolean) as string[];
    return [price, isSame.length > 0 && `The same ${and(isSame)}.`, fares !== first!.fares && fares, taxes !== first!.taxes && taxes].filter(Boolean).join(" ");
  });
}
function sayPricing({ pax, price, taxes, fares, lines }: Pricing, fits: boolean) {
  const top = [...taxes].sort((a, b) => Number(b.amount) - Number(a.amount));
  const decimals = Math.max(...[price, ...taxes].map((t) => t.amount.split(".")[1]?.length ?? 0));
  const rest = top.slice(MOST_TAXES).reduce((sum, t) => sum + Number(t.amount), 0);
  const codes = fares.map((f) => `${plain(f.code, 20)}${f.originCity && f.destinationCity ? ` (${[f.carrier, `${f.originCity}–${f.destinationCity}`].filter(Boolean).map((t) => plain(t!, 12)).join(" ")})` : ""}`);
  return {
    price: `${fits ? "Each" : "For each"} ${sayOne(pax)}${headcount(pax) > 1 ? ` (${headcount(pax)} of them)` : ""}:${fits ? ` ${money(price.currency, price.amount)}.` : ""}`,
    fares: codes.length ? `Fares ${codes.join(", ")}.` : "",
    taxes: fits && top.length ? `In it, taxes and charges: ${top.slice(0, MOST_TAXES).map((t) => `${plain(t.name, 60)} ${t.amount}`).join(", ")}${top.length > MOST_TAXES ? `, and ${top.length - MOST_TAXES} others ${rest.toFixed(decimals)}` : ""}.` : "",
    lines: lines.length ? `Fare calculation: ${own(lines.join(" "), 500)}` : "",
  };
}

// The calendar

function sayMonth(made: string, question: Month, names: Record<string, string>, { days, missing }: Months, note: Line): string {
  const { from, to, nights, start } = question;
  const priced = days.flatMap((d) => (d.low ? [{ ...d, low: d.low }] : []));
  const none = days.length - priced.length;
  const best = [...priced].sort((a, b) => Number(a.low.amount) - Number(b.low.amount))[0];
  const length = nights ? `and back after ${nights.min === nights.max ? count(nights.min, "night") : `${nights.min} to ${nights.max} nights`}` : "one way";
  return whole([
    missing.length > 0 && `NOT ALL: ${missing.length} of ${days.length + missing.length} days ${missing.length === 1 ? "is missing or wasn't" : "are missing or weren't"} understood: ${missing.map(sayDay).join(", ")}. A cheaper one can be among them.`,
    `${made} ${sayChoices(question, "each price an average for one of them")}`,
    note,
    `${from} ${names[from]} → ${to} ${names[to]}, ${length}. The lowest price that Matrix found for each day of departure, ${sayLongDay(start)} to ${sayLongDay(addMonth(start))}:`,
    best ? `Lowest${missing.length ? " of the others" : ""}: ${money(best.low.currency, best.low.amount)}${headcount(question.pax) > 1 ? " for one passenger on average" : ""} on ${sayLongDay(best.day)}${best.nights === undefined ? "" : `, ${count(best.nights, "night")}`}.` : `No day has a price. ${NOTHING_HERE}: ask fares_search for the days you like.`,
    priced.map((d) => `${weekday(d.day)} ${sayDay(d.day)} ${d.low.amount}${d.nights === undefined || nights?.min === nights?.max ? "" : ` (${d.nights})`}`).join(" · "),
    priced.length > 0 && nights && nights.min !== nights.max && "In brackets: for how many nights.",
    best && none > 0 && `Without a price: ${days.filter((d) => !d.low).map((d) => sayDay(d.day)).join(", ")}. ${NOTHING_HERE}.`,
    "This is a first look. Search the best days exactly with fares_search, which gives the flights and the price for everybody.",
  ]);
}

