/** Cities and airports by name and code, and a trip's details, a month's calendar, and links to Matrix. */
import { describe, expect, test } from "vitest";
import { linkTo, questionOf } from "../src/matrix/link.ts";
import { sameText, type Trips } from "../src/question.ts";
import type { AskedMonth } from "../src/server.ts";
import { idOf, LEG, pass, program, said } from "./support/setup.ts";

describe("places", () => {
  test("by name, with what each code covers. Kept for a day", async () => {
    const at = program();
    expect(await said(at.answers.findPlaces({ name: " Tokyo " }))).toBe("Places by the name “Tokyo”:\n- TYO: Tokyo, Japan (city, all its airports)\n- HND: Tokyo International (Haneda), Japan (in Tokyo, TYO)\n- NRT: Tokyo Narita, Japan (in Tokyo, TYO)");
    expect(at.matrix.heard.at(-1)!.path).toBe("/v1/locationTypes/CITIES_AND_AIRPORTS/partialNames/Tokyo/locations?pageSize=10");
    const heard = at.matrix.heard.length;
    await said(at.answers.findPlaces({ name: "TOKYO" }));
    expect(at.matrix.heard).toHaveLength(heard);
    await pass(24 * 3_600_000);
    await said(at.answers.findPlaces({ name: "Tokyo" }));
    expect(at.matrix.heard.length).toBeGreaterThan(heard);
  });

  test("the imitation has Matrix's trap: without pageSize there seems to be nothing", async () => {
    const at = program();
    const path = "https://alkalimatrix-pa.googleapis.com/v1/locationTypes/CITIES_AND_AIRPORTS/partialNames/Tokyo/locations";
    const ask = async (url: string) => (await at.matrix.fetch(url, { headers: { "X-Goog-Api-Key": at.matrix.key } })).json();
    expect(await ask(path)).toEqual({});
    expect(await ask(`${path}?pageSize=1`)).toHaveProperty("locations");
  });

  test("one that isn't found: the English name could do it. It's asked again the next time", async () => {
    const at = program();
    expect(await said(at.answers.findPlaces({ name: "Wien" }))).toBe("Matrix found no place by the name “Wien”. It knows English names only: try the English one, a larger city nearby, or a part of the name.");
    const heard = at.matrix.heard.length;
    await said(at.answers.findPlaces({ name: "Wien" }));
    expect(at.matrix.heard).toHaveLength(heard + 1);
  });

  test.each([
    ["a/b", "a%2Fb"],
    ["../../search?x=1#y", "..%2F..%2Fsearch%3Fx%3D1%23y"],
    ["São Paulo", "S%C3%A3o%20Paulo"],
  ])("a name such as %j can't lead to another address", async (name, sent) => {
    const at = program();
    await said(at.answers.findPlaces({ name }));
    expect(at.matrix.heard.at(-1)!.path).toBe(`/v1/locationTypes/CITIES_AND_AIRPORTS/partialNames/${sent}/locations?pageSize=10`);
  });

  test.each(["..", ".", "/", "123", "\u200b"])("%j is no name, and isn't asked for", async (name) => {
    const at = program();
    expect(await said(at.answers.findPlaces({ name }))).toBe("Give the name of a city or airport, in English.");
    expect(at.matrix.heard).toHaveLength(0);
  });

  test("an answer in another form is a failure, and not a name that isn't found", async () => {
    const at = program();
    at.matrix.instead = (h) => (h.path.startsWith("/v1") ? { status: 200, body: { places: [] } } : undefined);
    expect(await said(at.answers.findPlaces({ name: "Lisbon" }))).toContain("in a form that this server doesn't know");
    expect(await at.search()).toContain("in a form that this server doesn't know");
  });
});

describe("details", () => {
  const FAMILY = { adults: 2, children: 2 };
  test("each flight, who flies it, prices for one of each kind, fares, taxes and notes", async () => {
    const at = program();
    at.matrix.trips = [{ each: { adults: "400.10", children: "300.20" }, airlines: ["OS", "BR"], legs: [{ from: "VIE", to: "BKK", leaves: "2027-05-12T10:05", arrives: "2027-05-13T06:15", flights: ["OS25", "BR62"], stops: ["KUL"] }] }];
    const id = idOf(await at.search({ passengers: FAMILY }));
    expect(await said(at.answers.details({ trip: ` ${id.toUpperCase()}-1` }))).toBe(
      [
        `Trip ${id}-1: EUR 1400.60 for all 4. Economy, 2 adults and 2 children, prices for all 4 together.`,
        "Leg 1:",
        "  OS25 Austrian · VIE Vienna 12 May 10:05 → KUL Kuala Lumpur 13 May 06:15 · 10 h 15 min · Boeing 777 · class V, economy · “OPERATED BY EVA AIR” (BR7)",
        "  Then 1 h 35 min in KUL",
        "  BR62 EVA Air · KUL Kuala Lumpur 12 May 10:05 → BKK Bangkok 13 May 06:15 · 10 h 15 min · Boeing 777 · class V, economy",
        "Each adult (2 of them): EUR 400.10. Fares VLXAT (BR VIE–BKK). In it, taxes and charges: Carrier-imposed surcharge 120.00, Austrian Passenger Service Charge 21.55, Thai Passenger Service Charge 19.05, Austrian Security Charge 9.10, and 2 others 1.85. Fare calculation: “VIE BR BKK 180.00VLXAT NUC180.00END”",
        "Each child (2 of them): EUR 300.20. The same taxes. Fares VLXAT/CH25 (BR VIE–BKK).",
        "Notes: “This ticket is non-refundable.” “Changes to this ticket will incur a penalty fee.”",
        "Prices are for research, not an offer: check with the airline.",
      ].join("\n"),
    );
    expect(at.matrix.heard.at(-1)!.body).toMatchObject({ summarizers: ["bookingDetails"], summarizerSet: "viewDetails", inputs: { solution: expect.stringMatching(/^set-\d+\/sol-0$/) } });
  });

  test("a price that has changed since the search is told", async () => {
    const at = program();
    at.matrix.now = { adults: 410 };
    const id = idOf(await at.search({ passengers: { adults: 2 } }));
    const text = await said(at.answers.details({ trip: `${id}-1` }));
    expect(text).toContain("EUR 820.00 for all 2");
    expect(text).toContain("The price has changed: in the search it was EUR 800.20 for all 2.");
  });

  test("a price in another currency than the search's has changed too", async () => {
    const at = program();
    const id = idOf(await at.search());
    at.matrix.change = (body) => (body.bookingDetails.displayTotal = "USD400.10");
    expect(await said(at.answers.details({ trip: `${id}-1` }))).toContain("The price has changed: in the search it was EUR 400.10.");
  });

  test("prices for each that don't add up to the total aren't shown, nor the taxes in them", async () => {
    const at = program();
    const id = idOf(await at.search({ passengers: FAMILY }));
    const text = async (change: typeof at.matrix.change) => ((at.matrix.change = change), said(at.answers.details({ trip: `${id}-1` })));
    const wrong = [
      // For all of a kind, instead of one
      (b: any) => b.bookingDetails.tickets[0].pricings.forEach((p: any) => (p.ext.totalPrice = `EUR${(2 * Number(p.ext.totalPrice.slice(3))).toFixed(2)}`)),
      (b: any) => b.bookingDetails.tickets[0].pricings.forEach((p: any) => (p.ext.totalPrice = p.ext.totalPrice.replace("EUR", "USD"))),
      (b: any) => b.bookingDetails.tickets[0].pricings.pop(),
      (b: any) => (b.bookingDetails.tickets[0].pricings[1].ext.pax = { pets: 2 }),
    ];
    for (const change of wrong) {
      const said = await text(change);
      expect(said).toContain("EUR 1400.60 for all 4.");
      expect(said).toContain("What each passenger pays isn't shown: Matrix's prices for each don't add up to the total.");
      expect(said).toContain("Fares VLXAT (BR VIE–BKK).");
      expect(said).not.toMatch(/Each |800\.20|USD|taxes and charges/);
    }
    expect(await text(undefined)).toContain("Each adult (2 of them): EUR 400.10.");
  });

  test("several tickets are told apart, and their prices add up together", async () => {
    const at = program();
    const id = idOf(await at.search({ passengers: { adults: 2 } }));
    at.matrix.change = ({ bookingDetails: { tickets } }) => {
      tickets.push(structuredClone(tickets[0]));
      tickets[0].pricings[0].ext.totalPrice = "EUR150.10";
      tickets[1].pricings[0].ext.totalPrice = "EUR250.00";
    };
    const text = await said(at.answers.details({ trip: `${id}-1` }));
    expect(text).toMatch(/Ticket 1 of 2, bought apart:\nEach adult \(2 of them\): EUR 150\.10\.[^]*Ticket 2 of 2, bought apart:\nEach adult \(2 of them\): EUR 250\.00\./);
  });

  test("another airline that isn't named, landings on the way, a change of airport and of terminal, two classes", async () => {
    const at = program();
    at.matrix.trips = [{ each: { adults: 400 }, airlines: ["BR"], legs: [{ from: "VIE", to: "BKK", leaves: "2027-05-12T10:05", arrives: "2027-05-13T06:15", flights: ["BR1", "BR2"], stops: ["KUL"] }] }];
    const id = idOf(await at.search());
    at.matrix.change = ({ bookingDetails: { itinerary } }) => {
      const [one, two] = itinerary.slices[0].segments;
      one.codeshare = true;
      one.connection = { duration: 200, changeOfAirport: true, changeOfTerminal: true };
      one.bookingInfos = [{ bookingCode: "V", cabin: "COACH" }, { bookingCode: "J", cabin: "BUSINESS" }];
      two.legs = [{ ...two.legs[0], destination: { code: "SIN" } }, { ...two.legs[0], destination: { code: "MNL" } }, two.legs[0]];
    };
    const text = await said(at.answers.details({ trip: `${id}-1` }));
    expect(text).toContain("class V, economy / class J, business · flown by another airline, which isn't named\n  Then 3 h 20 min in KUL, change of airport, change of terminal\n  BR2");
    expect(text).toContain("lands in SIN and MNL on the way");
    expect(text.match(/another airline/g)).toHaveLength(1);
  });

  test("without fares, that's said", async () => {
    const at = program();
    const id = idOf(await at.search());
    at.matrix.change = ({ bookingDetails }) => delete bookingDetails.tickets;
    const text = await said(at.answers.details({ trip: `${id}-1` }));
    expect(text).toContain("EUR 400.10");
    expect(text).toContain("Fares and taxes weren't in the answer.");
  });

  test("a search that Matrix no longer has: said so, and never searched again by itself", async () => {
    const at = program();
    const id = idOf(await at.search());
    at.matrix.forget();
    expect(await said(at.answers.details({ trip: `${id}-1` }))).toBe("Matrix no longer has this search, or couldn't give this trip's details. Search again: the price can have changed.");
    expect(at.matrix.asked.filter((a) => a === "search")).toHaveLength(1);
  });

  test("details of another trip aren't shown as this one's", async () => {
    const at = program();
    const legs = [LEG, { from: ["BKK"], to: ["VIE"], date: "2027-05-21" }];
    const id = idOf(await at.search({ legs }));
    const slice = { origin: { code: "VIE" }, destination: { code: "BKK" }, segments: [{ carrier: { code: "BR" }, origin: { code: "VIE" }, destination: { code: "BKK" }, departure: "2027-05-12T10:05", arrival: "2027-05-13T06:15" }] };
    at.matrix.instead = (h) => (h.path === "/v1/summarize" ? { status: 200, body: { bookingDetails: { displayTotal: "EUR1.00", itinerary: { slices: [slice] } } } } : undefined);
    expect(await said(at.answers.details({ trip: `${id}-1` }))).toContain("in a form that this server doesn't know");
  });

  test("a trip that isn't there, and one of a search that's still going on", async () => {
    const at = program();
    const id = idOf(await at.search());
    expect(await said(at.answers.details({ trip: `${id}-4` }))).toMatch(new RegExp(`^There's no trip ${id}-4\\. Trips have ids`));
    expect(await said(at.answers.details({ trip: "zzzzz-1" }))).toContain("There's no search zzzzz here.");
    expect(await said(at.answers.details({ trip: "2" }))).toContain("isn't a trip's id");
    at.matrix.searchMs = 60_000;
    const going = idOf(await at.search({ passengers: { adults: 2 } }));
    expect(await said(at.answers.details({ trip: `${going}-1` }))).toContain(`There's no trip ${going}-1.`);
  });

  test("of a trip with six legs are short enough", async () => {
    const at = program();
    const id = idOf(await at.search({ legs: [1, 2, 3, 4, 5, 6].map((n) => ({ ...LEG, date: `2027-05-1${n}` })), passengers: { ...FAMILY, seniors: 1, infants_in_lap: 1 } }));
    expect((await said(at.answers.details({ trip: `${id}-1` }))).length).toBeLessThan(3_500);
  });
});

describe("a month", () => {
  const MONTH: AskedMonth = { from: "vie", to: "BKK", month_from: "2027-05" };
  test("one way: the lowest price of each day, said as what it is", async () => {
    const at = program();
    const text = await said(at.answers.calendar(MONTH));
    expect(text).toContain("Economy, 1 adult.\nNo passengers were given, so this is for 1 adult.\nVIE Vienna, Austria → BKK Bangkok, Thailand, one way. The lowest price that Matrix found for each day of departure, Sat 1 May 2027 to Tue 1 June 2027:\nLowest: EUR 400.00 on Sat 1 May 2027.\nSat 1 May 400.00 · Sun 2 May 437.00");
    expect(text).toContain("Without a price: 7 May, 14 May, 21 May, 28 May. That doesn't show that there are none.");
    expect(text).toMatch(/This is a first look\. Search the best days exactly with fares_search/);
    expect(text.length).toBeLessThan(2_500);
    expect(at.matrix.heard.at(-1)!.body).toMatchObject({ name: "calendar", summarizerSet: "calendarOneWay", inputs: { startDate: "2027-05-01", endDate: "2027-06-01", slices: [{ origins: ["VIE"], destinations: ["BKK"] }] } });
  });

  test("there and back, for several: an average for one, never told as everybody's price", async () => {
    const at = program();
    const text = await said(at.answers.calendar({ ...MONTH, nights_min: 14, nights_max: 15, passengers: { adults: 2, children: 1 } }));
    expect(text).toContain("2 adults and 1 child, each price an average for one of them.");
    expect(text).toContain("and back after 14 to 15 nights.");
    expect(text).toContain("Lowest: EUR 400.00 for one passenger on average on Sat 1 May 2027, 14 nights.");
    expect(text).toContain("Sun 2 May 437.00 (15)");
    expect(text).not.toMatch(/together|for all/);
    expect(text.length).toBeLessThan(2_500);
    const { inputs } = at.matrix.heard.at(-1)!.body!;
    expect(inputs.layover).toEqual({ min: 14, max: 15 });
    expect(inputs.slices.map((s: { origins: string[]; date?: string }) => [s.origins, s.date])).toEqual([[["VIE"], undefined], [["BKK"], undefined]]);
  });

  test("one number of nights is enough, and more at least than at most is refused", async () => {
    const at = program();
    expect(await said(at.answers.calendar({ ...MONTH, nights_max: 7 }))).toContain("and back after 7 nights.");
    expect(at.matrix.heard.at(-1)!.body!["inputs"].layover).toEqual({ min: 7, max: 7 });
    expect(await said(at.answers.calendar({ ...MONTH, nights_min: 8, nights_max: 7 }))).toBe("nights_min is more than nights_max.");
  });

  test("from any day, also from the end of January, and this month from today on", async () => {
    const at = program();
    await said(at.answers.calendar({ ...MONTH, month_from: "2027-01-31" }));
    expect(at.matrix.heard.at(-1)!.body!["inputs"]).toMatchObject({ startDate: "2027-01-31", endDate: "2027-02-28" });
    const text = await said(at.answers.calendar({ ...MONTH, month_from: "2026-12" }));
    expect(text).toContain("Sat 26 December 2026 to Tue 26 January 2027");
    expect(await said(at.answers.calendar({ ...MONTH, month_from: "2026-11" }))).toContain("Sun 1 November 2026 is over.");
    expect(await said(at.answers.calendar({ ...MONTH, month_from: "May" }))).toContain("month_from has to be a day that exists");
  });

  test("no price at all isn't told as no flights", async () => {
    const at = program();
    at.matrix.days = () => undefined;
    const text = await said(at.answers.calendar(MONTH));
    expect(text).toContain("No day has a price. That doesn't show that there are none: ask fares_search for the days you like.");
  });

  test("an answer without a calendar is a failure, and a day in another form is told", async () => {
    const at = program();
    at.matrix.days = (day) => ({ price: day === "2027-05-03" ? "free" : "EUR10.00" });
    expect(await said(at.answers.calendar(MONTH))).toMatch(/^NOT ALL: 1 of 32 days is missing or wasn't understood: 3 May\. A cheaper one can be among them\./);
    at.matrix.instead = (h) => (h.path === "/v1/search" ? { status: 200, body: { session: "s" } } : undefined);
    expect(await said(at.answers.calendar({ ...MONTH, to: "SIN" }))).toContain("in a form that this server doesn't know");
  });

  test("days that Matrix leaves out are told, and the lowest is only that of the others", async () => {
    const at = program();
    at.matrix.change = (body) => body.calendarOneWay.months[0].weeks.splice(2, 1);
    const text = await said(at.answers.calendar(MONTH));
    expect(text).toMatch(/^NOT ALL: 7 of 32 days are missing or weren't understood: 9 May, 10 May, 11 May, 12 May, 13 May, 14 May, 15 May\. A cheaper one can be among them\./);
    expect(text).toContain("Lowest of the others: EUR 400.00 on Sat 1 May 2027.");
    // Also at the end
    at.matrix.change = (body) => body.calendarOneWay.months.pop();
    const cut = await said(at.answers.calendar({ ...MONTH, to: "SIN" }));
    expect(cut).toMatch(/^NOT ALL: 1 of 32 days is missing or wasn't understood: 1 June\./);
    expect(cut).toContain("Sat 1 May 2027 to Tue 1 June 2027");
  });

  test("only days of the months beside it is a failure", async () => {
    const at = program();
    at.matrix.change = (body) => body.calendarOneWay.months.forEach((m: any) => m.weeks.forEach((w: any) => w.days.forEach((d: any) => (d.disabled = true))));
    expect(await said(at.answers.calendar(MONTH))).toContain("in a form that this server doesn't know");
  });

  test("a day in another currency isn't compared with the others", async () => {
    const at = program();
    at.matrix.days = (_, i) => ({ price: i === 4 ? "USD10.00" : "EUR400.00" });
    const text = await said(at.answers.calendar(MONTH));
    expect(text).toMatch(/^NOT ALL: 1 of 32 days is missing or wasn't understood: 5 May\./);
    expect(text).not.toContain("10.00");
    // Also when it's the first one, and the currency was asked for
    at.matrix.days = (_, i) => ({ price: i === 0 ? "USD10.00" : "EUR400.00" });
    expect(await said(at.answers.calendar({ ...MONTH, currency: "eur" }))).toMatch(/^NOT ALL: 1 of 32 days is missing or wasn't understood: 1 May\./);
  });

  test("days that weren't asked for aren't told, though Matrix gives them", async () => {
    const at = program();
    at.matrix.change = (body) => body.calendarOneWay.months.forEach((m: any) => m.weeks.forEach((w: any) => w.days.forEach((d: any) => (d.minPrice = "EUR1.00"))));
    expect((await said(at.answers.calendar({ ...MONTH, month_from: "2027-05-10" }))).match(/ 1\.00/g)).toHaveLength(33);
  });

  test("goes on by itself like every search, and has nothing to sort", async () => {
    const at = program();
    at.matrix.searchMs = 55_000;
    const text = await said(at.answers.calendar(MONTH));
    expect(text).toMatch(/^Still searching/);
    const id = idOf(text);
    expect(await said(at.answers.results({ search: id }))).toContain("Lowest: EUR 400.00");
    expect(await said(at.answers.results({ search: id, sort: "price", max_stops: 1 }))).toBe("This search is a calendar, which has no sort and max_stops.");
    expect(await said(at.answers.details({ trip: `${id}-1` }))).toContain("There's no trip");
  });
});

describe("a link to Matrix", () => {
  const LEGS: Trips = {
    what: "trips",
    legs: [
      { from: ["VIE"], to: ["BKK", "SIN"], date: "2027-05-12", minus: 2, plus: 2, arrive: false, times: [0, 4], routing: "BR+", extension: "MAXSTOPS 1" },
      { from: ["SIN"], to: ["VIE"], date: "2027-05-21", minus: 0, plus: 1, arrive: true, times: [], routing: "", extension: "" },
    ],
    pax: { adults: 2, children: 2 },
    cabin: "BUSINESS",
    extraStops: 1,
    airportChanges: false,
    onlyAvailable: true,
    currency: "EUR",
    salesCity: "VIE",
  };
  const inside = (link: string) => JSON.parse(atob(new URL(link).searchParams.get("search")!));
  const around = (form: unknown) => `https://matrix.itasoftware.com/search?search=${encodeURIComponent(btoa(JSON.stringify(form)))}`;

  test("has the form that filled in Matrix's page", () => {
    expect(inside(linkTo(LEGS, { VIE: "Vienna, Austria" })!)).toEqual({
      type: "multi-city",
      slices: [
        { origin: ["VIE"], dest: ["BKK", "SIN"], routing: "BR+", ext: "MAXSTOPS 1", dates: { searchDateType: "specific", departureDate: "2027-05-12", departureDateType: "depart", departureDateModifier: "22", departureDatePreferredTimes: [0, 4] } },
        { origin: ["SIN"], dest: ["VIE"], dates: { searchDateType: "specific", departureDate: "2027-05-21", departureDateType: "arrive", departureDateModifier: "1", departureDatePreferredTimes: [] } },
      ],
      options: { cabin: "BUSINESS", stops: "-1", extraStops: "1", allowAirportChanges: "false", showOnlyAvailable: "true", currency: { code: "EUR", displayName: "EUR" }, salesCity: { code: "VIE", name: "Vienna, Austria" } },
      pax: { adults: "2", children: "2" },
    });
  });

  test("there and back is the same question, with letters of any kind", () => {
    const strange = { ...LEGS, legs: [{ ...LEGS.legs[0]!, routing: "ä→\u{1f600}" }] };
    for (const question of [LEGS, strange]) expect(sameText(questionOf(linkTo(question, {})!).question)).toBe(sameText(question));
  });

  test("a search by link is the same as one by legs, and joins it", async () => {
    const at = program();
    const text = await at.search({ legs: [{ ...LEG, flex_days: 1 }], passengers: { adults: 2 }, currency: "EUR" });
    const link = /https:\S+$/.exec(text)![0];
    expect(idOf(await at.search({ link }))).toBe(idOf(text));
    expect(at.matrix.asked.filter((a) => a === "search")).toHaveLength(1);
    // It's only read
    expect(at.matrix.heard.some((h) => h.path.startsWith("/search"))).toBe(false);
  });

  test("a round trip of the page has its way back in fields of its own", () => {
    const { question: { legs, maxStops, extraStops, pax }, unknown } = questionOf(
      around({
        type: "round-trip",
        slices: [{ origin: ["VIE"], dest: ["BKK"], routing: "BR", ext: "", routingRet: "TG", extRet: "MAXSTOPS 0", dates: { searchDateType: "specific", departureDate: "2027-05-12", departureDateType: "depart", departureDateModifier: "0", departureDatePreferredTimes: [], returnDate: "2027-05-30", returnDateType: "arrive", returnDateModifier: "11", returnDatePreferredTimes: [2] } }],
        options: { cabin: "COACH", stops: "2", extraStops: "-1", allowAirportChanges: "true", showOnlyAvailable: "true" },
        pax: { adults: "1", children: "0" },
      }),
    );
    expect(legs[1]).toEqual({ from: ["BKK"], to: ["VIE"], date: "2027-05-30", minus: 1, plus: 1, arrive: true, times: [2], routing: "TG", extension: "MAXSTOPS 0" });
    expect([maxStops, extraStops, pax]).toEqual([2, undefined, { adults: 1 }]);
    expect(unknown).toEqual([]);
  });

  const form = inside(linkTo(LEGS, {})!);
  test.each<[string, string, RegExp]>([
    ["cabin, passengers and dates side by side", around({ type: "multi-city", slices: [{ origin: ["VIE"], dest: ["BKK"], date: "2027-05-12" }], cabin: "COACH", pax: { adults: "1" } }), /Matrix's own links have the dates, the options and the passengers each in a part of its own, and this one hasn't\./],
    ["another host", "https://matrix.itasoftware.com.example/search?search=e30", /^Only links to https:\/\/matrix\.itasoftware\.com\/ can be read\.$/],
    ["another host behind a name", "https://matrix.itasoftware.com@elsewhere.example/?search=e30", /^Only links to/],
    ["another page of the same company", "https://www.itasoftware.com/search?search=e30", /^Only links to/],
    ["no HTTPS", "http://matrix.itasoftware.com/search?search=e30", /^Only links to/],
    ["no link at all", "VIE-BKK", /^Only links to/],
    ["the page without a search", "https://matrix.itasoftware.com/search", /holds no search/],
    ["a calendar", around({ ...form, slices: [{ ...form.slices[0], dates: { ...form.slices[0].dates, searchDateType: "calendar" } }] }), /for a calendar of lowest fares\. Use fares_calendar/],
    ["broken base64", "https://matrix.itasoftware.com/search?search=%%%", /can't be read/],
    ["base64 of something else", `https://matrix.itasoftware.com/search?search=${btoa("null")}`, /can't be read/],
    ["100 KB", `https://matrix.itasoftware.com/search?search=${"A".repeat(100_000)}`, /too long to be one of Matrix's/],
    ["passengers that nobody knows", around({ ...form, pax: { adults: "1", pets: "1" } }), /can't be read/],
    ["±3 days", around({ ...form, slices: [{ ...form.slices[0], dates: { ...form.slices[0].dates, departureDateModifier: "33" } }] }), /can't be read/],
    ["a wrong day", around({ ...form, slices: [{ ...form.slices[0], dates: { ...form.slices[0].dates, departureDate: "2027-02-30" } }] }), /has to be a day that exists/],
  ])("%s is refused with a reason", async (_, link, words) => {
    const at = program();
    expect(await at.search({ link })).toMatch(words);
    expect(at.matrix.heard).toHaveLength(0);
  });

  test("what a link has and this server doesn't know is named, and not dropped in silence", async () => {
    const at = program();
    const strange = structuredClone(form);
    Object.assign(strange.options, { maxPrice: "300", nothing: "", none: null, empty: [] });
    strange.slices[1].avoid = ["DOH"];
    strange.slices[0].dates.weekend = true;
    strange["re\nfund"] = { only: true };
    const words = "This link also has “maxPrice”, “weekend” (leg 1), “avoid” (leg 2) and “re fund”, which this server doesn't know. The search is made without that, so it can differ from the one on Matrix.";
    expect(await at.search({ link: around(strange) })).toContain(words);
    // Also while it's still searching
    at.matrix.searchMs = 55_000;
    strange.pax = { adults: "1" };
    expect(await at.search({ link: around(strange) })).toMatch(/^Still searching[^]*This link also has “maxPrice”/);
    expect(await at.search({ link: around(form) })).not.toContain("also has");
  });

  test("passengers that are all empty are the same as none", async () => {
    const at = program();
    const { clean } = await import("../src/server.ts");
    const empty = clean({ passengers: { adults: null, children: null } }) as object;
    expect(await at.search({ legs: [LEG], ...empty })).toContain("No passengers were given, so this is for 1 adult.");
    expect(await said(at.answers.calendar({ from: "VIE", to: "BKK", month_from: "2027-05", ...empty }))).toContain("No passengers were given, so this is for 1 adult.");
    expect(await at.search({ link: linkTo(LEGS, {})!, ...empty })).toContain("2 adults and 2 children");
    expect(await at.search({ legs: [LEG], passengers: { adults: 0, children: 0 } })).toContain("No passengers were given, so this is for 1 adult.");
    expect(await at.search({ legs: [LEG], passengers: { adults: 1 } })).not.toContain("No passengers were given");
  });

  test("a link and something else at once is refused, not half used", async () => {
    const at = program();
    const link = linkTo(LEGS, {})!;
    expect(await at.search({ link, legs: [LEG] })).toBe("Give either the legs of the trip or a link to Matrix.");
    expect(await at.search({ link, passengers: { adults: 1 }, cabin: "first" })).toBe("A link already says passengers and cabin. Give the link alone, or the legs with everything else.");
  });

  test("one that would be too long is left out, not cut", async () => {
    const at = program();
    const text = await at.search({ legs: [1, 2, 3, 4, 5, 6].map((n) => ({ ...LEG, date: `2027-05-1${n}`, routing: "N".repeat(120), extension: "MAXSTOPS 1".padEnd(120, ";") })) });
    expect(text).toMatch(/check with the airline\.$/);
    expect(text).not.toContain("https:");
  });
});
