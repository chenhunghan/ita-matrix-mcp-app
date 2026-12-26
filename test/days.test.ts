/** Days either way on one leg: each is a search of its own, and the answer sets them side by side. */
import { describe, expect, test } from "vitest";
import { type FakeTrip } from "./emulator/matrix.ts";
import { idOf, LEG, linkOf, pass, program, said, timed } from "./support/setup.ts";

const FAMILY = { adults: 2, children: 2 };
const BACK = { from: ["SIN"], to: ["VIE"], date: "2027-05-21" };
const days = (legs: object[] = [LEG, { ...BACK, flex_days: 2 }], more: object = {}) => ({ legs, passengers: FAMILY, ...more }) as never;
/** Prices by the day of the last leg, for an adult. A day without one has no trips */
const priced = (prices: Record<string, number | string>, more: Partial<FakeTrip> = {}) => (slices: any[]): FakeTrip[] => {
  const { date } = slices.at(-1);
  const each = prices[date.slice(8)];
  return each === undefined ? [] : [{ each: { adults: each, children: 300 }, legs: slices.map((s) => ({ from: s.origins[0], to: s.destinations[0], leaves: `${s.date}T10:05`, arrives: `${s.date}T18:15` })), ...more }];
};
const USUAL = { "19": 400, "20": 380, "21": 400, "22": 420, "23": 400 };
const searched = (at: ReturnType<typeof program>): string[] => at.matrix.heard.filter((h) => h.path === "/v1/search").map((h) => h.body!["inputs"].slices.map((s: any) => `${s.date.slice(5)}${s.dateModifier.minus || s.dateModifier.plus ? "±" : ""}`).join(" "));
const rows = (text: string): string[] => text.split("\n").filter((line) => line.startsWith("- "));
const status = (codeAt: string, status: number) => (h: any) => (h.path === "/v1/search" && h.body.inputs.slices.at(-1).date.endsWith(codeAt) ? { status, body: "" } : undefined);

describe("a question over several days", () => {
  test("asks each of them exactly, the one asked for first and then the nearest, and sets them side by side", async () => {
    const at = program();
    at.matrix.trips = priced(USUAL);
    const text = await at.search(days());
    expect(searched(at)).toEqual(["05-12 05-21", "05-12 05-20", "05-12 05-22", "05-12 05-19", "05-12 05-23"]);
    expect(text).toMatch(/^Cheapest of the days known: 20 May, EUR 1360 for all 4 \(each adult EUR 380, each child EUR 300\), 40 less than on 21 May\.\nSearch [a-z0-9]{5}, each day of leg 2 by itself, made 26 December 2026, 12:00 UTC\. Economy, 2 adults and 2 children, prices for all 4 together\.\nVIE Vienna, Austria → BKK Bangkok, Thailand, Wed 12 May 2027 · SIN Singapore → VIE, Fri 21 May 2027 ±2\n/);
    expect(rows(text).map((row) => row.replace(/ \(search [a-z0-9]{5}\)$/, ""))).toEqual([
      "- Wed 19 May: EUR 1400 for all 4, the same, 1 trip",
      "- Thu 20 May: EUR 1360 for all 4, 40 less, 1 trip",
      "- Fri 21 May, the day asked for: EUR 1400 for all 4, 1 trip",
      "- Sat 22 May: EUR 1440 for all 4, 40 more, 1 trip",
      "- Sun 23 May: EUR 1400 for all 4, the same, 1 trip",
    ]);
    expect(text).not.toMatch(/Not known|Not asked|weren't looked at|±1 or/);
    expect(text.length).toBeLessThan(3_500);
  });

  test("the best trips are of all days, and each id is one of its own day's search", async () => {
    const at = program();
    at.matrix.trips = priced(USUAL);
    const text = await at.search(days());
    const id = Object.fromEntries(rows(text).map((row) => [/ (\d+) May/.exec(row)![1]!, /\(search ([a-z0-9]{5})\)/.exec(row)![1]!]));
    const best = text.split("The best trips of these days:\n")[1]!;
    expect(best).toMatch(new RegExp(`^${id["20"]}-1: EUR 1360 [^]*\\n${id["19"]}-1: EUR 1400 [^]*The same on 2 other sets of dates: 12 May / 21 May \\(${id["21"]}-1\\); 12 May / 23 May \\(${id["23"]}-1\\)\\n${id["22"]}-1: EUR 1440 `));
    expect(await said(at.answers.details({ trip: `${id["19"]}-1` }))).toContain(`Trip ${id["19"]}-1: `);
    expect(await said(at.answers.results({ search: id["22"]!, sort: "duration" }))).toContain("Sat 22 May 2027");
    // Its own link is that of the cheapest day
    expect(idOf(await at.search({ link: /https:\S+$/.exec(text)![0] }))).toBe(id["20"]);
    at.matrix.trips = Array.from({ length: 9 }, (_, i) => ({ each: { adults: 400 + i }, legs: [{ from: "VIE", to: "BKK", leaves: "2027-05-12T10:05", arrives: "2027-05-13T06:15" }] }));
    expect((await at.search({ legs: [{ ...LEG, flex_days: 1 }] })).match(/^[a-z0-9]{5}-\d+: /gm)).toHaveLength(5);
    // Five at the most, however many there are, with every date of each
    at.matrix.trips = undefined;
    at.matrix.count = 200;
    const many = await at.search(days(undefined, { cabin: "business" }));
    expect(many.match(/^[a-z0-9]{5}-\d+: /gm)!.length).toBeLessThanOrEqual(5);
    expect(many).toContain("The same on 4 other sets of dates:");
    expect(many).not.toContain("same_as");
    expect(many.length).toBeLessThan(3_500);
  });

  test("the first leg goes the same way, and a trip with one leg, one day either way, and days on one side from a link", async () => {
    const at = program();
    await at.search(days([{ ...LEG, flex_days: 1 }, BACK]));
    await at.search({ legs: [{ ...LEG, flex_days: 1, arrive: true }] });
    await at.search({ link: linkOf([{ date: "2027-05-27", minus: 0, plus: 2 }]) });
    expect(searched(at)).toEqual(["05-12 05-21", "05-11 05-21", "05-13 05-21", "05-12", "05-11", "05-13", "05-27", "05-28", "05-29"]);
    expect(at.matrix.heard.filter((h) => h.path === "/v1/search")[4]!.body!["inputs"].slices[0].isArrivalDate).toBe(true);
  });

  test("without passengers it says for whom the prices are", async () => {
    expect(await program().search({ legs: [{ ...LEG, flex_days: 1 }] })).toContain("\nNo passengers were given, so this is for 1 adult.\n");
  });

  test("on two legs it's refused before anything is asked, with the way to do it", async () => {
    const at = program();
    const two = (...flex: number[]) => at.search(days([LEG, BACK, { ...LEG, date: "2027-06-10" }].map((leg, i) => ({ ...leg, flex_days: flex[i] }))));
    expect(await two(2, 2, 0)).toBe("Days either way go on one leg at a time, because each day is a search of its own. Ask first with flex_days on leg 1 only, the others on their dates. Then on leg 2, with the cheapest day found so far for the others.");
    expect(await two(0, 1, 1)).toContain("flex_days on leg 2 only, the others on their dates. Then on leg 3, with");
    expect(await two(1, 1, 1)).toContain("on leg 1 only, the others on their dates. Then on leg 2, then on leg 3, with");
    expect(at.matrix.heard).toEqual([]);
  });

  test("a day that can't be is left out, and that's said", async () => {
    const at = program();
    const text = await at.search(days([{ ...LEG, date: "2027-05-20" }, { ...BACK, flex_days: 2 }, { ...LEG, date: "2027-05-22" }]));
    expect(searched(at)).toEqual(["05-20 05-21 05-22", "05-20 05-20 05-22", "05-20 05-22 05-22"]);
    expect(text).toContain("Not asked: 19 May and 23 May, because a day that's over, too far ahead or on the wrong side of another leg can't be.");
    await at.search({ legs: [{ ...LEG, date: "2026-12-27", flex_days: 2 }] });
    await at.search({ legs: [{ ...LEG, date: "2027-11-21", flex_days: 2 }] });
    expect(searched(at).slice(3)).toEqual(["12-27", "12-26", "12-28", "12-29", "11-21", "11-20", "11-22", "11-19"]);
    // In Bangkok, where this one starts, the 27th has begun
    const later = program("2026-12-26T18:00:00Z");
    await later.search({ legs: [{ ...LEG, from: ["BKK"], to: ["VIE"], date: "2026-12-27", flex_days: 1 }] });
    expect(searched(later)).toEqual(["12-27", "12-28"]);
  });
});

describe("what's known of a day", () => {
  const LIMITS = "at most 1 more stop than needed (extra_stops), only flights with seats left (only_available)";
  const NEVER = "That doesn't show that there are no flights then, or that another day saves nothing.";
  test("0 trips are not known, and the others still count", async () => {
    const at = program();
    at.matrix.trips = priced({ "20": 380, "22": 420, "23": 400 });
    const text = await at.search(days());
    expect(text).toMatch(/^Cheapest of the days known: 20 May, EUR 1360 for all 4 \([^)]*\)\.\nNot known for 19 May and 21 May: Matrix gave 0 trips\.\n/);
    expect(text).toContain(`${NEVER} What can have left trips out: ${LIMITS}.`);
    // Without the day asked for there's nothing to compare with
    expect(rows(text)[2]).toBe("- Fri 21 May, the day asked for: not known");
    expect(rows(text)[1]).toMatch(/^- Thu 20 May: EUR 1360 for all 4, 1 trip \(/);
  });

  test("none on any day: not known either", async () => {
    const at = program();
    at.matrix.trips = [];
    const text = await at.search(days());
    expect(text).toMatch(/^Not known for 19 May, 20 May, 21 May, 22 May and 23 May: Matrix gave 0 trips\.\nThat doesn't show/);
    expect(text).not.toMatch(/Cheapest|best trips|More of a day/);
    expect(rows(text)).toHaveLength(5);
  });

  test("a failure is told with its reason, and the others still count. All of them for one reason are one failure", async () => {
    const at = program();
    at.matrix.trips = priced(USUAL);
    at.matrix.instead = status("22", 500);
    const text = await at.search(days());
    expect(text).toContain("Not known for 22 May: its search failed. Matrix answered with an error (500). That says nothing about flights or prices.\n" + NEVER);
    expect(text).not.toContain("What can have left");
    expect(rows(text)[3]).toBe("- Sat 22 May: not known");
    at.matrix.instead = (h) => (h.path === "/v1/search" ? { status: 500, body: "" } : undefined);
    expect(await at.search(days(undefined, { cabin: "business" }))).toBe("The search failed for each of its days. Matrix answered with an error (500). That says nothing about flights or prices.");
  });

  test("a refusal by Google stops the days after it: nothing more is asked", async () => {
    const at = program();
    at.matrix.trips = priced(USUAL);
    at.matrix.instead = status("20", 429);
    const text = await at.search(days());
    expect(searched(at)).toHaveLength(2);
    expect(text).toContain("Not known for 19 May, 20 May, 22 May and 23 May: its search failed. Google turned this server's request away (429). Nothing more is asked for 15 minutes.");
    expect(text).toContain("Cheapest of the days known: 21 May, EUR 1400");
  });

  test("the cheapest at the end of what was looked at says that it can go on. In the middle, or where no day is left, it doesn't", async () => {
    const at = program();
    const first = async (prices: Record<string, number>, legs?: object[], cabin = "economy") => {
      at.matrix.trips = priced(prices);
      await pass(31 * 60_000);
      return (await at.search(days(legs, { cabin }))).split("\n")[0]!;
    };
    expect(await first({ ...USUAL, "23": 370 })).toMatch(/60 less than on 21 May\. Days later than these weren't looked at, and can be cheaper\.$/);
    expect(await first({ ...USUAL, "19": 370 })).toMatch(/ Days earlier than these weren't looked at, and can be cheaper\.$/);
    expect(await first({ "19": 400, "20": 400, "21": 400, "22": 400, "23": 400 })).toMatch(/^Cheapest of the days known: 19 May, 20 May, 21 May, 22 May and 23 May, EUR 1400 for all 4 \([^)]*\)\. Days earlier or later than these weren't/);
    expect(await first(USUAL)).not.toContain("looked at");
    // The leg before is on the 19th: there's no earlier day
    expect(await first({ ...USUAL, "19": 370 }, [{ ...LEG, date: "2027-05-19" }, { ...BACK, flex_days: 2 }])).toMatch(/19 May, .*60 less than on 21 May\.$/);
    // A next leg on the 23rd: there's no later day
    at.matrix.trips = (slices) => priced({ ...USUAL, "23": 370 })(slices.slice(0, 2)).map((t) => ({ ...t, legs: [...t.legs, { from: "VIE", to: "BKK", leaves: "2027-05-23T20:05", arrives: "2027-05-24T06:15" }] }));
    await pass(31 * 60_000);
    expect((await at.search(days([LEG, { ...BACK, flex_days: 2 }, { ...LEG, date: "2027-05-23" }]))).split("\n")[0]).toMatch(/23 May, .*60 less than on 21 May\.$/);
  });

  test("two days that cost the same in all: what each passenger pays is said only when that's the same too", async () => {
    const at = program();
    at.matrix.trips = (s) => priced({ "20": 400, "21": 500, "22": s[1].date.endsWith("22") ? 300 : 400 }, s[1].date.endsWith("22") ? { each: { adults: 300, children: 400 } } : {})(s);
    const legs = [LEG, { ...BACK, flex_days: 1 }];
    expect(await at.search(days(legs))).toMatch(/^Cheapest of the days known: 20 May and 22 May, EUR 1400 for all 4, 200 less than on 21 May\./);
    at.matrix.trips = priced({ "20": 400, "21": 500, "22": 400 });
    expect(await at.search(days(legs, { cabin: "first" }))).toMatch(/^Cheapest of the days known: 20 May and 22 May, EUR 1400 for all 4 \(each adult EUR 400, each child EUR 300\), 200 less/);
  });

  test("a difference is exact to the cent, and another currency isn't compared", async () => {
    const at = program();
    at.matrix.trips = (s) => priced({ "19": 100, "20": "399.95", "21": 400, "22": "400.10", "23": 400 }, { ...(s.at(-1).date.endsWith("19") && { currency: "USD" }) })(s);
    const text = await at.search(days());
    expect(rows(text)[3]).toContain("EUR 1400.20 for all 4, 0.20 more, ");
    expect(rows(text)[1]).toContain("EUR 1399.90 for all 4, 0.10 less, ");
    expect(rows(text)[0]).toContain("USD 800 for all 4, in another currency, so not compared, ");
    expect(text).toMatch(/^Cheapest of the days known: 20 May, /);
    expect(text.split("best trips")[1]).not.toContain("USD");
  });

  test("a day with only a part of its trips says so, and so do places that no day's trips use", async () => {
    const at = program();
    at.matrix.count = 740;
    const part = await at.search(days([LEG, { ...BACK, flex_days: 1 }]));
    expect(part).toMatch(/^NOT ALL: of 20 May, 21 May and 22 May only a part of the trips is here, and a cheaper one can be among the others\.\nCheapest of the days known: /);
    for (const row of rows(part)) expect(row).toMatch(/740 trips \(search [a-z0-9]{5}\) NOT ALL: 500 of 740 trips are here/);
    at.matrix.trips = (s) => priced({ "20": 400, "21": 400, "22": 400 })(s).map((t) => (s[1].date.endsWith("20") ? { ...t, legs: [{ ...t.legs[0]!, to: "MNL" }, t.legs[1]!] } : t));
    const text = await at.search(days([{ ...LEG, to: ["BKK", "KUL", "MNL"] }, { ...BACK, flex_days: 1 }]));
    expect(text).toContain("Not in these trips: KUL Kuala Lumpur, Malaysia as the destination of leg 1. That doesn't show");
    at.matrix.instead = (h) => (h.path.endsWith("/NRT") ? { status: 400, body: { error: { message: "x" } } } : undefined);
    at.matrix.trips = (s) => priced({ "20": 400, "21": 400, "22": 400 })(s).map((t) => ({ ...t, legs: [{ ...t.legs[0]!, to: s[1].date.endsWith("20") ? "NRT" : "BKK" }, t.legs[1]!] }));
    expect(await at.search(days([{ ...LEG, to: ["BKK", "TYO"] }, { ...BACK, flex_days: 1 }]))).toContain("Not known whether any of these trips uses TYO Tokyo, Japan as the destination of leg 1.");
  });
});

describe("while it goes on", () => {
  test("what's there can be fetched: how many days are done, the prices so far, and when to come back", async () => {
    const at = program();
    at.matrix.searchMs = 22_000;
    at.matrix.trips = priced(USUAL);
    const { text, ms } = await timed(at.answers.search(days()));
    expect(ms).toBeLessThan(50_500);
    const id = idOf(text);
    expect(text).toMatch(/^Still searching: 2 of 5 days done\. That's normal, because each is a search of its own\. It goes on by itself\. Get the rest with fares_results, search [a-z0-9]{5}, in about 150 seconds\.\nCheapest of the days known: 20 May, /);
    expect(rows(text).map((row) => row.replace(/ \(search .*/, ""))).toEqual(["- Wed 19 May: in line", "- Thu 20 May: EUR 1360 for all 4, 40 less, 1 trip", "- Fri 21 May, the day asked for: EUR 1400 for all 4, 1 trip", "- Sat 22 May: searching now", "- Sun 23 May: in line"]);
    const later = await timed(at.answers.results({ search: id }));
    expect(later.ms).toBeLessThan(50_500);
    expect(later.text).toMatch(/^Still searching: 4 of 5 days done/);
    expect(await said(at.answers.results({ search: id }))).toMatch(/^Cheapest of the days known: 20 May, [^]*made 26 December 2026, 12:00 UTC to 26 December 2026, 12:01 UTC, a minute ago\./);
    expect(searched(at)).toHaveLength(5);
    expect(at.matrix.under.most).toBe(1);
  });

  test("the same question joins, also a day that was asked by itself, and each counts once", async () => {
    const at = program();
    at.matrix.searchMs = 20_000;
    at.matrix.trips = priced(USUAL);
    const single = await at.search(days([LEG, BACK]));
    const [one, two] = await Promise.all([at.search(days()), at.search(days())]);
    expect(idOf(one)).toBe(idOf(two));
    expect(one).toContain(`(search ${idOf(single)})`);
    await pass(60_000);
    const fewer = await at.search(days([LEG, { ...BACK, flex_days: 1 }]));
    expect(fewer).toMatch(/^Cheapest of the days known: 20 May/);
    expect(idOf(fewer)).not.toBe(idOf(one));
    expect(idOf(await at.search(days()))).toBe(idOf(one));
    expect(searched(at)).toHaveLength(5);
    expect(at.kept.get<number[]>("times searches an hour")).toHaveLength(5);
    // After half an hour it's a new one, however often it was asked meanwhile, and the old one can still be read
    await pass(31 * 60_000);
    at.matrix.searchMs = 0;
    expect(idOf(await at.search(days()))).not.toBe(idOf(one));
    expect(await said(at.answers.results({ search: idOf(one) }))).toContain("Cheapest of the days known: 20 May");
  });

  test("a day that was found isn't replaced by a newer one: that's another comparison", async () => {
    const at = program();
    at.matrix.trips = priced(USUAL);
    await at.search(days([LEG, BACK]));
    await pass(20 * 60_000);
    const first = await at.search(days());
    // The one for the 21st is too old by now, the others aren't
    await pass(12 * 60_000);
    at.matrix.trips = priced({ ...USUAL, "21": 300 });
    const second = await at.search(days());
    expect(idOf(second)).not.toBe(idOf(first));
    expect(second).toContain("Cheapest of the days known: 21 May, EUR 1200");
    expect(await said(at.answers.results({ search: idOf(first) }))).toContain("Cheapest of the days known: 20 May, EUR 1360");
    expect(searched(at)).toHaveLength(6);
  });

  test("is joined after midnight too, when its first day is over", async () => {
    const at = program("2026-12-26T22:59:30Z");
    at.matrix.searchMs = 20_000;
    const text = await at.search({ legs: [{ ...LEG, date: "2026-12-26" }, { ...BACK, date: "2026-12-29", flex_days: 2 }] });
    expect(text).toMatch(/^Still searching: 2 of 5 days done/);
    const again = await at.search({ legs: [{ ...LEG, date: "2026-12-26" }, { ...BACK, date: "2026-12-29", flex_days: 2 }] });
    expect(idOf(again)).toBe(idOf(text));
    expect(again).toMatch(/^Cheapest of the days known: /);
    expect(searched(at)).toHaveLength(5);
  });

  test("sorting and filtering are for one day's search, and that's said with its id", async () => {
    const at = program();
    at.matrix.trips = priced(USUAL);
    const text = await at.search(days([LEG, { ...BACK, flex_days: 1 }]));
    const [a, b, c] = rows(text).map((row) => /\(search ([a-z0-9]{5})\)/.exec(row)![1]);
    expect(await said(at.answers.results({ search: idOf(text), max_stops: 1 }))).toBe(`Search ${idOf(text)} is several, one for each day. Sort and filter one of them: ${b} for 21 May, ${a} for 20 May, ${c} for 22 May.`);
  });

  test("is gone after 2 hours. A day that was asked earlier goes earlier, and that's said", async () => {
    const at = program();
    at.matrix.trips = priced(USUAL);
    await at.search(days([LEG, BACK]));
    await pass(20 * 60_000);
    const id = idOf(await at.search(days()));
    await pass(105 * 60_000);
    const text = await said(at.answers.results({ search: id }));
    expect(text).toContain("Not known for 21 May: its answer isn't kept any more.");
    expect(text).toContain("over an hour ago");
    await pass(16 * 60_000);
    expect(await said(at.answers.results({ search: id }))).toBe(`There's no search ${id} here. Answers are kept for 2 hours. Search again.`);
  });
});

describe("limits, the line and interruptions", () => {
  test("as many days as the limit allows, the one asked for first, and which are missing", async () => {
    const at = program();
    at.matrix.trips = priced(USUAL);
    at.kept.put("times searches an hour", Array(18).fill(Date.now() - 600_000), 3_600_000);
    const text = await at.search(days());
    expect(searched(at)).toEqual(["05-12 05-21", "05-12 05-20"]);
    expect(text).toContain("Not known for 19 May, 22 May and 23 May: its search failed. This server asks Matrix at most 20 searches an hour and 60 searches a day, and that's used up. The next one is possible in 50 minutes.");
    expect(at.kept.get<number[]>("times searches an hour")).toHaveLength(20);
    // The 19th wasn't looked at
    expect(text).toMatch(/^Cheapest of the days known: 20 May, .* Days earlier than these weren't looked at, and can be cheaper\.\n/);
    // What's there is still told when nothing more can be asked. Another question isn't
    expect(await at.search(days())).toContain("Cheapest of the days known: 20 May");
    expect(await at.search(days(undefined, { cabin: "first" }))).toMatch(/^This server asks Matrix at most 20 searches an hour/);
    // Once it's possible again, only the missing ones are asked
    await pass(25 * 60_000);
    at.kept.put("times searches an hour", [], 3_600_000);
    expect(await at.search(days())).toContain("22 May: EUR 1440 for all 4, 40 more");
    expect(searched(at)).toHaveLength(5);
  });

  test("they enter the line together or not at all, behind what's there", async () => {
    const at = program();
    at.matrix.searchMs = 10_000;
    const single = (n: number) => at.search({ legs: [{ ...LEG, date: `2027-06-0${n}` }] });
    const others = [1, 2, 3, 4, 5, 6].map(single);
    await pass(1_000);
    expect(await at.search(days())).toBe("6 searches are already under way or in line, 10 are the most, and this needs 5 more. Get their answers with fares_results first, and ask this one in about 50 seconds.");
    expect(at.kept.get<unknown[]>("line")).toHaveLength(6);
    // Days that are all there need no room, also when the line is full
    const four = [7, 8, 9].map(single);
    void at.search({ legs: [{ ...LEG, date: "2027-06-10" }] });
    await pass(0);
    expect(at.kept.get<unknown[]>("line")).toHaveLength(10);
    expect(await at.search({ legs: [{ ...LEG, date: "2027-06-05", flex_days: 1 }] })).toMatch(/^Still searching: 2 of 3 days done|^Cheapest/);
    await Promise.all(four);
    await pass(15_000);
    void at.search(days());
    await pass(100_000);
    await Promise.all(others);
    expect(searched(at)).toEqual(["06-01", "06-02", "06-03", "06-04", "06-05", "06-06", "06-07", "06-08", "06-09", "06-10", "05-12 05-21", "05-12 05-20", "05-12 05-22", "05-12 05-19", "05-12 05-23"]);
  });

  test("a restart in the middle: what's done stays, the rest is told as cut off, and only that is asked again", async () => {
    const at = program();
    at.matrix.searchMs = 20_000;
    at.matrix.trips = priced(USUAL);
    const old = at.start(() => true);
    old.search(days()).catch(() => undefined);
    await pass(45_000);
    const restarted = at.start();
    const key = (at.database.all("SELECT name FROM kept WHERE name LIKE 'together %'")[0]!["name"] as string).split(" ")[1]!;
    const text = await said(restarted.results({ search: key }));
    expect(text).toContain("Cheapest of the days known: 20 May");
    expect(text).toContain("Not known for 19 May, 22 May and 23 May: its search failed. This search was cut off, for example by an update of this server or because its program ended. Search again.");
    at.matrix.searchMs = 0;
    const again = await said(restarted.search(days()));
    expect(rows(again).filter((row) => row.includes("not known"))).toEqual([]);
    expect(idOf(again)).toBe(key);
    // The two that were done aren't asked again. The third was already with Matrix
    expect(searched(at)).toEqual(["05-12 05-21", "05-12 05-20", "05-12 05-22", "05-12 05-22", "05-12 05-19", "05-12 05-23"]);
  });

  test("everything deleted in the middle: nothing of it comes back, and no more days are asked", async () => {
    const at = program();
    at.matrix.searchMs = 20_000;
    const call = said(at.answers.search(days()));
    await pass(25_000);
    at.database.run("DELETE FROM kept");
    await call.catch(() => undefined);
    await pass(100_000);
    expect(searched(at)).toHaveLength(2);
    expect(at.rows()).not.toMatch(/search |same |together |VIE/);
  });
});
