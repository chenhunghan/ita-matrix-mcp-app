/** Searches that go on by themselves: whoever waits, gives up, asks again or restarts, Matrix is asked once. */
import { describe, expect, test } from "vitest";
import { CUT_OFF, Searches } from "../src/searches.ts";
import { Tell } from "../src/tell.ts";
import { idOf, LEG, memory, pass, program, said, timed } from "./support/setup.ts";

const searches = (asked: string[]) => asked.filter((a) => a === "search" || a === "calendar").length;
const on = (day: number) => ({ legs: [{ ...LEG, date: `2027-05-${String(day).padStart(2, "0")}` }] });

describe("one search", () => {
  test("that's done in 49 seconds is the answer", async () => {
    const at = program();
    at.matrix.searchMs = 49_000;
    const { text, ms } = await timed(at.answers.search({ legs: [LEG] }));
    expect(text).toMatch(/^Search [a-z0-9]{5}, made/);
    expect(ms).toBeGreaterThanOrEqual(49_000);
    expect(ms).toBeLessThan(50_000);
  });

  test("that takes longer goes on: the call ends after 50 seconds, and the answer is fetched later", async () => {
    const at = program();
    at.matrix.searchMs = 51_000;
    const { text, ms } = await timed(at.answers.search({ legs: [LEG] }));
    expect(text).toMatch(/^Still searching \(id [a-z0-9]{5}\): that's normal, a search takes up to a minute\. It goes on by itself\. Get the answer with fares_results in about 10 seconds\. No passengers were given/);
    expect(ms).toBeGreaterThanOrEqual(50_000);
    expect(ms).toBeLessThan(50_500);
    const later = await timed(at.answers.results({ search: idOf(text) }));
    expect(later.text).toContain("3 trips. The cheapest costs EUR 400.10.");
    expect(later.ms).toBeLessThan(2_000);
    expect(searches(at.matrix.asked)).toBe(1);
  });

  test("the wait counts from when the call came, with everything that's looked up before", async () => {
    const at = program();
    at.matrix.searchMs = 60_000;
    at.matrix.instead = async (h) => (h.path.includes("locationCodes") ? void (await new Promise((done) => setTimeout(done, 5_000))) : undefined);
    expect((await timed(at.answers.search({ legs: [LEG] }))).ms).toBeLessThan(50_500);
  });

  test("an assistant that gives up and asks the same again joins it, also in other words, and it isn't counted twice", async () => {
    const at = program();
    at.matrix.searchMs = 55_000;
    // The first call is never looked at again
    void at.answers.search({ legs: [{ ...LEG, to: ["BKK", "SIN"] }], passengers: { adults: 1 } });
    await pass(10_000);
    const again = await timed(at.answers.search({ legs: [{ from: [" vie"], to: ["sin", "BKK", "bkk"], date: LEG.date, flex_days: 0, times: [] }], cabin: "economy", currency: "", extra_stops: 1 }));
    expect(again.text).toMatch(/^Search [a-z0-9]{5}, made/);
    expect(again.ms).toBeLessThan(46_500);
    expect(searches(at.matrix.asked)).toBe(1);
    expect(at.kept.get<number[]>("times searches an hour")).toHaveLength(1);
  });

  test("two that ask the same at the same moment share one", async () => {
    const at = program();
    at.matrix.searchMs = 20_000;
    const [one, two] = await Promise.all([at.search(), at.search()]);
    expect(idOf(one)).toBe(idOf(two));
    expect(searches(at.matrix.asked)).toBe(1);
  });

  test("its answer is given again for 30 minutes, with its age, and then it's searched anew", async () => {
    const at = program();
    const first = await at.search();
    expect(first).not.toContain("ago");
    await pass(12 * 60_000);
    expect(await at.search()).toContain("made 26 December 2026, 12:00 UTC, 12 minutes ago.");
    expect(searches(at.matrix.asked)).toBe(1);
    await pass(19 * 60_000);
    expect(idOf(await at.search())).not.toBe(idOf(first));
    expect(searches(at.matrix.asked)).toBe(2);
    // The older one can still be read
    expect(await said(at.answers.results({ search: idOf(first) }))).toContain("31 minutes ago");
  });

  test("is there for 2 hours, and then gone", async () => {
    const at = program();
    const id = idOf(await at.search());
    await pass(119 * 60_000);
    expect(await said(at.answers.results({ search: id.toUpperCase() }))).toContain("over an hour ago");
    await pass(61_000);
    expect(await said(at.answers.results({ search: id }))).toBe(`There's no search ${id} here. Answers are kept for 2 hours. Search again.`);
  });

  test.each([
    ["another number of passengers", { passengers: { adults: 2 } }],
    ["another cabin", { cabin: "business" }],
    ["another currency", { currency: "USD" }],
    ["days either way", { legs: [{ ...LEG, flex_days: 1 }] }],
    ["the arrival's date", { legs: [{ ...LEG, arrive: true }] }],
    ["a time", { legs: [{ ...LEG, times: ["8-11"] }] }],
    ["a routing", { legs: [{ ...LEG, routing: "N" }] }],
  ])("%s is another question", async (_, asked) => {
    const at = program();
    await at.search();
    await at.search(asked);
    expect(searches(at.matrix.asked)).toBe(2);
  });
});

describe("several searches", () => {
  test("take turns, and those behind hear their place and how long", async () => {
    const at = program();
    at.matrix.searchMs = 40_000;
    const [one, two, three] = await Promise.all([1, 2, 3].map((n) => at.search(on(n))));
    expect(one).toMatch(/^Search/);
    expect(two).toMatch(/^Still searching/);
    expect(three).toMatch(/^Search [a-z0-9]{5} waits in line, with 1 search before it\. It goes on by itself\. Get the answer with fares_results in about 90 seconds\./);
    await pass(75_000);
    for (const text of [two!, three!]) expect(await said(at.answers.results({ search: idOf(text) }))).toContain("3 trips");
    expect(at.matrix.under.most).toBe(1);
    expect(searches(at.matrix.asked)).toBe(3);
  });

  test("six at the most: the seventh is refused before it costs anything", async () => {
    const at = program();
    at.matrix.searchMs = 30_000;
    const all = [1, 2, 3, 4, 5, 6].map((n) => at.search(on(n)));
    await pass(1_000);
    expect(await at.search(on(7))).toBe("6 searches are already under way or in line. Get their answers with fares_results first, and ask this one in about 50 seconds.");
    // One that's there already is joined all the same
    expect(await at.search(on(3))).toContain("in line");
    await Promise.all(all);
    await pass(200_000);
    expect(searches(at.matrix.asked)).toBe(6);
  });

  test("beside a search only one small question is out, however many come at once", async () => {
    const at = program();
    await at.search();
    at.matrix.searchMs = 30_000;
    at.matrix.instead = async (h) => {
      if (h.path !== "/v1/search") await new Promise((done) => setTimeout(done, 1_000));
      return undefined;
    };
    await Promise.all([at.search({ cabin: "business" }), at.search({ cabin: "first" }), ...["Lisbon", "Manila", "Singapore", "Vienna"].map((name) => said(at.answers.findPlaces({ name })))]);
    expect(at.matrix.under.most).toBe(1);
    expect(at.matrix.out.most).toBe(2);
  });

  test("whoever runs it hears of the work, so that it isn't ended before the search is", async () => {
    const at = program();
    at.matrix.searchMs = 60_000;
    const works: Promise<unknown>[] = [];
    const answers = at.start(undefined, (work) => works.push(work));
    let isOver = false;
    expect(await said(answers.search({ legs: [LEG] }))).toContain("Still searching");
    expect(works).toHaveLength(1);
    void works[0]!.then(() => (isOver = true));
    await pass(5_000);
    expect(isOver).toBe(false);
    await pass(10_000);
    expect(isOver).toBe(true);
    // Whoever joins brings no work
    await said(answers.search({ legs: [LEG] }));
    expect(works).toHaveLength(1);
  });

  test("a place that's looked up doesn't wait for the search", async () => {
    const at = program();
    at.matrix.searchMs = 45_000;
    void at.answers.search({ legs: [LEG] });
    await pass(1_000);
    expect((await timed(at.answers.findPlaces({ name: "Lisbon" }))).ms).toBeLessThan(500);
  });
});

describe("a search that's cut off", () => {
  test("by a restart is told as such, and never as no flights. Asked again, it's a new one", async () => {
    const at = program();
    at.matrix.searchMs = 40_000;
    // It lives on here, and leaves the new one's searches alone, as one that has ended would
    const old = at.start(() => true);
    old.search({ legs: [LEG] }).catch(() => undefined);
    await pass(10_000);
    const { id } = at.kept.get<{ id: string }[]>("line")![0]!;
    const restarted = at.start();
    expect(await said(restarted.results({ search: id }))).toBe(`Search ${id} failed. ${CUT_OFF}`);
    const { text } = await timed(restarted.search({ legs: [LEG] }));
    expect(text).toContain("3 trips");
    // What the old one still brought is dropped
    expect(await said(restarted.results({ search: id }))).toContain("was cut off");
  });

  test("while its process can still be at work, another one waits for it", async () => {
    const at = program();
    at.matrix.searchMs = 40_000;
    void at.answers.search({ legs: [LEG] });
    await pass(10_000);
    const { text, ms } = await timed(at.start(() => true).search({ legs: [LEG] }));
    expect(text).toContain("3 trips");
    expect(ms).toBeLessThan(31_500);
    expect(searches(at.matrix.asked)).toBe(1);
  });

  test("Matrix that takes the question and never answers: it's given up after 100 seconds, and the next one goes on", async () => {
    const at = program();
    at.matrix.instead = (h) => (h.path === "/v1/search" && at.matrix.asked.filter((a) => a === "search").length === 1 ? new Promise(() => undefined) : undefined);
    const first = await at.search();
    expect(first).toMatch(/^Still searching/);
    const second = at.search(on(20));
    expect(await said(at.answers.results({ search: idOf(first) }))).toBe(`Search ${idOf(first)} failed. Matrix didn't answer in time, or the connection broke. That says nothing about flights or prices.`);
    const text = await second;
    expect(text.startsWith("Search ") ? text : await said(at.answers.results({ search: idOf(text) }))).toContain("3 trips");
    expect(at.matrix.cut).toBe(1);
  });

  test("one that never ends leaves the line after 150 seconds, and had to be done 5 seconds earlier", async () => {
    program();
    const { kept } = memory();
    const by: number[] = [];
    const line = new Searches<string, string>(kept, (_, end) => (by.push(end), new Promise(() => undefined)), { me: "me" });
    const start = Date.now();
    const [one, two] = [line.enter("one", "one"), line.enter("two", "two")];
    await pass(149_000);
    expect([line.look(one)?.state, line.look(two)?.state]).toEqual(["asking", "waiting"]);
    await pass(2_000);
    expect(line.look(one)).toMatchObject({ state: "failed", why: CUT_OFF });
    expect(line.look(two)?.state).toBe("asking");
    expect(by[0]).toBe(start + 145_000);
  });

  test("a fault of this program is told without its words, and the same question is a new search at once", async () => {
    program();
    const { kept } = memory();
    const why: Error[] = [new TypeError("Vienna is undefined"), new Tell("Matrix said no.")];
    const line = new Searches<string, string>(kept, () => Promise.reject(why.shift()!), { me: "me" });
    const fault = line.enter("one", "one");
    await pass(0);
    expect(line.look(fault)).toMatchObject({ state: "failed", why: "Something in this program went wrong." });
    const no = line.enter("one", "one");
    await pass(0);
    expect(no).not.toBe(fault);
    expect(line.look(no)).toMatchObject({ state: "failed", why: "Matrix said no." });
    expect(line.enter("one", "one")).toBe(no);
  });

  test("everything around it is slow: what's there is told in time, and the search isn't cut off", async () => {
    const at = program();
    at.matrix.searchMs = 98_000;
    const to = ["HND", "NRT", "DMK", "KUL"];
    at.matrix.trips = Array.from({ length: 30 }, (_, i) => ({ each: { adults: 400 + i }, legs: [{ from: "VIE", to: to[i % 4]!, leaves: "2027-05-12T10:05", arrives: "2027-05-13T06:15" }] }));
    at.matrix.instead = async (h) => (/summarize|(HND|NRT|DMK|KUL)$/.test(h.path) ? void (await new Promise((done) => setTimeout(done, 19_000))) : undefined);
    const id = idOf(await at.search({ legs: [{ ...LEG, to: ["TYO", "MNL"] }] }));
    await pass(120_000);
    const text = await said(at.answers.results({ search: id }));
    expect(text).toContain("30 trips");
    expect(text).toContain("Not known whether any of these trips uses");
  });

  test("an answer that comes after its time in the line is dropped", async () => {
    const at = program();
    at.matrix.searchMs = 1_000;
    // Everything is slow, also what's asked after the search
    at.matrix.count = 30;
    at.matrix.instead = async (h) => (h.path === "/v1/search" ? void (await new Promise((done) => setTimeout(done, 98_000))) : undefined);
    const id = idOf(await at.search());
    // As if the clock had gone on while the computer slept
    const line = at.kept.get<{ until: number }[]>("line")!;
    at.kept.put("line", line.map((e) => ({ ...e, until: Date.now() + 5_000 })));
    expect(await said(at.answers.results({ search: id }))).toContain("was cut off");
    await pass(100_000);
    expect(await said(at.answers.results({ search: id }))).toContain("was cut off");
  });

  test("a failure is told again for 2 minutes instead of asked again, and then it's asked", async () => {
    const at = program();
    at.matrix.instead = (h) => (h.path === "/v1/search" ? { status: 500, body: "x" } : undefined);
    const first = await at.search();
    expect(first).toMatch(/failed\. Matrix answered with an error \(500\)\. That says nothing about flights or prices\.$/);
    expect(await at.search()).toBe(first);
    // Another question isn't held up by it
    at.matrix.instead = undefined;
    expect(await at.search(on(20))).toContain("3 trips");
    await pass(120_000);
    expect(await at.search()).toContain("3 trips");
  });

  test("how long nothing is asked is worked out when it's told, not when it happened", async () => {
    const at = program();
    at.matrix.instead = (h) => (h.path === "/v1/search" ? { status: 429, body: "" } : undefined);
    const first = await at.search();
    const id = idOf(first);
    expect(first).toBe(`Search ${id} failed. Google turned this server's request away (429). Nothing more is asked for 15 minutes. That says nothing about flights or prices.`);
    await pass(5 * 60_000);
    expect(await said(at.answers.results({ search: id }))).toContain("Nothing more is asked for 10 minutes.");
    await pass(100 * 60_000);
    expect(await said(at.answers.results({ search: id }))).toBe(`Search ${id} failed. Google turned this server's request away (429). Nothing was asked for a while then, and that's over. That says nothing about flights or prices.`);
  });

  test("the same goes for why some trips aren't there", async () => {
    const at = program();
    at.matrix.count = 60;
    at.matrix.instead = (h) => (h.path === "/v1/summarize" ? { status: 503, body: "" } : undefined);
    expect(await at.search()).toMatch(/^NOT ALL: 25 of 60 trips are here, because the others couldn't be fetched\. Matrix answered with an error \(503\)\. Nothing more is asked for 2 minutes\./);
    await pass(25 * 60_000);
    expect(await at.search()).toMatch(/^NOT ALL: 25 of 60 [^]*\(503\)\. Nothing was asked for a while then, and that's over\./);
  });

  test("a search that came too late for the limit is asked as soon as the next one is possible", async () => {
    const at = program();
    await at.search(on(9));
    // 19 of 20 are used up, and the oldest will be an hour old in 60 seconds
    at.kept.put("times searches an hour", Array(19).fill(Date.now() - 3_600_000 + 60_000), 3_600_000);
    const [one, two] = await Promise.all([at.search(on(1)), at.search(on(2))]);
    expect(one).toContain("3 trips");
    expect(two).toMatch(/failed\. This server asks Matrix at most 20 searches an hour and 60 searches a day, and that's used up\. The next one is possible in a minute\.$/);
    await pass(30_000);
    expect(await at.search(on(2))).toBe(two);
    await pass(31_000);
    expect(await said(at.answers.results({ search: idOf(two) }))).toMatch(/and that was used up\. Now one is possible again\.$/);
    expect(await at.search(on(2))).toContain("3 trips");
  });

  test("an answer that can't be kept is told as a failure, and nobody waits for it", async () => {
    const at = program();
    const put = at.kept.put.bind(at.kept);
    // Cloudflare's storage takes 2 MB for a row
    at.kept.put = (name, value, ms) => {
      if (JSON.stringify(value).includes('"done"')) throw new Error("string or blob too big");
      put(name, value, ms);
    };
    expect(await at.search()).toMatch(/^Search [a-z0-9]{5} failed\. Matrix answered, but the answer couldn't be kept\. Ask with fewer cities or exact dates\.$/);
    at.kept.put = put;
    expect(await at.search()).toContain("3 trips");
  });

  test("everything deleted while it's under way: it writes nothing afterwards", async () => {
    const at = program();
    at.matrix.searchMs = 30_000;
    void at.answers.search({ legs: [LEG] }).catch(() => undefined);
    await pass(10_000);
    at.database.run("DELETE FROM kept");
    await pass(60_000);
    expect(at.rows()).not.toMatch(/search |same |VIE/);
  });
});
