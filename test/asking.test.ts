/** How Matrix is asked: the key, how often, and how long nothing is asked after a no. */
import { describe, expect, test } from "vitest";
import { SEARCHES, SMALL } from "../src/matrix/ask.ts";
import { BAD_KEY, type Heard, KEY, type Said } from "./emulator/matrix.ts";
import { idOf, LEG, memory, pass, program, said } from "./support/setup.ts";

const on = (n: number) => ({ legs: [{ ...LEG, date: new Date(Date.UTC(2027, 0, 10 + n)).toISOString().slice(0, 10) }] });
const isSearch = ({ path }: Heard): boolean => path === "/v1/search";
type Program = ReturnType<typeof program>;
/** Every way to ask Matrix something */
const all = async (at: Program) => [await at.search(), await said(at.answers.findPlaces({ name: "Lisbon" })), await said(at.answers.calendar({ from: "VIE", to: "BKK", month_from: "2027-05-01" }))];

describe("the key", () => {
  test("is looked for once a day, on Matrix's own page", async () => {
    const at = program();
    await at.search();
    await at.search(on(1));
    expect(at.matrix.asked.slice(0, 2)).toEqual(["page", "script"]);
    expect(at.matrix.asked.filter((a) => a === "page")).toHaveLength(1);
    await pass(24 * 3_600_000);
    await at.search(on(2));
    expect(at.matrix.asked.filter((a) => a === "page")).toHaveLength(2);
  });

  test("two questions at once look for it once", async () => {
    const at = program();
    await Promise.all([at.search(), at.search(on(1)), said(at.answers.findPlaces({ name: "Lisbon" }))]);
    expect(at.matrix.asked.filter((a) => a === "script")).toHaveLength(1);
  });

  test("another name of the script is followed", async () => {
    const at = program();
    at.matrix.script = "0123456789abcdef0123456789abcdef01234567";
    expect(await at.search()).toContain("3 trips");
  });

  test("only the one named matrix is ever used", async () => {
    const at = program();
    await at.search();
    const sent = new Set(at.matrix.heard.flatMap(({ headers }) => headers["x-goog-api-key"] ?? []));
    expect([...sent]).toEqual([KEY]);
  });

  test.each<[string, (h: Heard, at: Program) => Said | undefined]>([
    ["a script without it", (h) => (h.host === "www.gstatic.com" ? { status: 200, body: `a.people="AIza${"y".repeat(35)}";b.matrix="https://alkalimatrix-pa.googleapis.com";` } : undefined)],
    ["another host for it", (h) => (h.host === "www.gstatic.com" ? { status: 200, body: `a.matrix="${KEY}";b.matrix="https://elsewhere.example";` } : undefined)],
    ["another page", (h) => (h.host === "matrix.itasoftware.com" ? { status: 200, body: "<p>Moved" } : undefined)],
    ["a page that isn't there", (h) => (h.host === "matrix.itasoftware.com" ? { status: 404, body: `<script src="//www.gstatic.com/alkali/${"a".repeat(40)}.js">` } : undefined)],
  ])("%s means a changed page: nothing is guessed, and nothing asked for an hour", async (_, instead) => {
    const at = program();
    at.matrix.instead = (h) => instead(h, at);
    expect(await at.search()).toBe("Matrix's page has changed, and this server doesn't find its way there any more. It needs an update. Nothing more is asked for 60 minutes. That says nothing about flights or prices.");
    const heard = at.matrix.heard.length;
    await all(at);
    expect(at.matrix.heard).toHaveLength(heard);
    expect(at.matrix.heard.some((h) => h.host.includes("elsewhere") || h.path.startsWith("/v1"))).toBe(false);
    await pass(3_600_000);
    at.matrix.instead = undefined;
    expect(await at.search()).toContain("3 trips");
  });

  test("one that has ended is looked for again, and the question goes on", async () => {
    const at = program();
    await at.search();
    at.matrix.key = `AIza${"w".repeat(35)}`;
    expect(await at.search(on(1))).toContain("3 trips");
    expect(at.matrix.asked.slice(-4)).toEqual(["search", "page", "script", "search"]);
  });

  test("when the page still has the one that was refused, that's a no, and no other one is tried", async () => {
    const at = program();
    at.matrix.instead = (h) => (h.path.startsWith("/v1") ? BAD_KEY : undefined);
    expect(await at.search()).toBe("Matrix doesn't take the key of its own page from this server. Nothing more is asked for 60 minutes. That says nothing about flights or prices.");
    expect(at.matrix.asked).toEqual(["page", "script", "code VIE", "page", "script"]);
  });

  test("when the page has another one each time, that's a no after the second", async () => {
    const at = program();
    let n = 0;
    at.matrix.instead = (h) => {
      if (h.path.startsWith("/alkali")) at.matrix.key = `AIza${String.fromCharCode(97 + n++).repeat(35)}`;
      return h.path.startsWith("/v1") ? BAD_KEY : undefined;
    };
    expect(await at.search()).toContain("Matrix doesn't take the key of its own page from this server. Nothing more is asked for 60 minutes.");
    expect(at.matrix.asked).toEqual(["page", "script", "code VIE", "page", "script", "code VIE"]);
  });

  test("an answer that leads elsewhere isn't followed: the key would go along", async () => {
    const at = program();
    at.matrix.instead = (h) => (h.host === "elsewhere.example" ? { status: 200, body: {} } : isSearch(h) ? { status: 302, headers: { location: "https://elsewhere.example/v1/search" } } : undefined);
    expect(await at.search()).toMatch(/^Search [a-z0-9]{5} failed\. Matrix answered with an error \(302\)\. That says nothing about flights or prices\.$/);
    expect(at.matrix.heard.some((h) => h.host === "elsewhere.example")).toBe(false);
  });

  test("shows in no answer, error, address or row, whatever Matrix says", async () => {
    const at = program();
    const texts = await all(at);
    const id = idOf(texts[0]!);
    texts.push(await said(at.answers.details({ trip: `${id}-1` })));
    const leaks: Said[] = [
      { status: 400, body: { error: { message: `Bad request with key=${KEY} here` } } },
      { status: 200, body: { error: { message: `${KEY}` } } },
      { status: 500, body: KEY },
      { status: 200, body: `<p>${KEY}` },
      { status: 200, breaks: true, body: { key: KEY } },
    ];
    for (const [i, leak] of leaks.entries()) {
      at.matrix.instead = (h) => (isSearch(h) ? leak : undefined);
      texts.push(await at.search(on(i)));
    }
    at.matrix.instead = () => {
      throw new Error(`fetch failed: https://x/?key=${KEY}`);
    };
    texts.push(await at.search(on(9)));
    expect(texts.slice(4)).toHaveLength(6);
    for (const text of texts.slice(4)) expect(text).toContain("That says nothing about flights or prices.");
    expect(texts[4]).toContain("with key=(key) here");
    for (const text of [...texts, at.rows(), ...at.matrix.heard.map((h) => h.path + JSON.stringify(h.body ?? ""))]) expect(text).not.toContain("AIza");
  });
});

describe("limits", () => {
  test("20 searches an hour, counted before they go out, and the 21st waits until the first is an hour old", async () => {
    const at = program();
    for (let i = 0; i < 20; i++) expect(await at.search(on(i))).toContain("3 trips");
    await pass(10 * 60_000);
    const refused = await at.search(on(20));
    expect(refused).toMatch(/^This server asks Matrix at most 20 searches an hour and 60 searches a day, and that's used up\. The next one is possible in (49|50) minutes\.$/);
    // What was found can still be read, and the same question isn't counted
    expect(await at.search(on(3))).toContain("3 trips");
    expect(at.matrix.asked.filter((a) => a === "search")).toHaveLength(20);
    // Also after a restart
    expect(await said(at.start().search(on(20)))).toBe(refused);
    await pass(50 * 60_000);
    expect(await at.search(on(20))).toContain("3 trips");
  });

  test("60 a day", async () => {
    const at = program();
    for (let i = 0; i < 60; i++) {
      if (i && i % 20 === 0) await pass(3_600_000);
      expect(await at.search(on(i))).toContain("3 trips");
    }
    await pass(3_600_000);
    expect(await at.search(on(60))).toMatch(/used up\. The next one is possible in 2[01] hours\.$/);
    // A calendar is a search too, and small questions aren't
    expect(await said(at.answers.calendar({ from: "VIE", to: "BKK", month_from: "2027-05-01" }))).toContain("used up");
    expect(await said(at.answers.findPlaces({ name: "Lisbon" }))).toContain("LIS");
    await pass(21 * 3_600_000);
    expect(await at.search(on(60))).toContain("3 trips");
  });

  test("a search that failed counts too", async () => {
    const at = program();
    at.matrix.instead = (h) => (isSearch(h) ? { status: 500, body: "" } : undefined);
    for (let i = 0; i < 20; i++) await at.search(on(i));
    expect(await at.search(on(20))).toContain("used up");
  });

  test("120 small questions an hour", async () => {
    const at = program();
    const { kept } = at;
    await said(at.answers.findPlaces({ name: "Lisbon" }));
    expect(kept.get<number[]>("times small questions")).toHaveLength(3);
    kept.put("times small questions", Array(120).fill(Date.now()), 3_600_000);
    expect(await said(at.answers.findPlaces({ name: "Vienna" }))).toMatch(/^This server asks Matrix at most 120 small questions, and that's used up/);
    expect(at.matrix.heard).toHaveLength(3);
  });

  test("are counted exactly: the last one is allowed, and all of them or none", () => {
    let now = 1_000_000;
    const { kept } = memory(() => now);
    const [hour, day] = SEARCHES;
    for (let i = 0; i < hour!.most; i++) expect(kept.allow(...SEARCHES).ok).toBe(true);
    expect(kept.allow(...SEARCHES)).toEqual({ ok: false, waitMs: hour!.ms });
    expect(kept.get<number[]>(`times ${day!.what}`)).toHaveLength(20);
    now += hour!.ms - 1;
    expect(kept.allow(...SEARCHES).ok).toBe(false);
    now += 1;
    expect(kept.allow(...SEARCHES).ok).toBe(true);
    expect([hour!.most, day!.most, SMALL[0]!.most]).toEqual([20, 60, 120]);
  });
});

describe("after a no", () => {
  test.each([
    [403, {}, 60],
    [429, {}, 15],
    [429, { "retry-after": "3600" }, 60],
    [429, { "retry-after": "60" }, 15],
    [429, { "retry-after": "Sat, 26 Dec 2026 12:45:00 GMT" }, 45],
    [403, { "retry-after": "99999999" }, 24 * 60],
  ])("%i with %o: nothing at all is asked for %i minutes, also after a restart", async (status, headers, minutes) => {
    const at = program();
    at.matrix.instead = (h) => (isSearch(h) ? { status, headers, body: "No" } : undefined);
    expect(await at.search()).toMatch(new RegExp(`^Search [a-z0-9]{5} failed\\. Google turned this server's request away \\(${status}\\)\\. Nothing more is asked for`));
    at.matrix.instead = undefined;
    const heard = at.matrix.heard.length;
    for (const text of await all(at)) expect(text).toContain("Nothing more is asked for");
    expect(await said(at.start().search(on(3)))).toContain("Nothing more is asked for");
    await pass((minutes - 1) * 60_000);
    expect(await at.search(on(4))).toContain("Nothing more is asked for");
    expect(at.matrix.heard).toHaveLength(heard);
    await pass(61_000);
    expect(await at.search(on(5))).toContain("3 trips");
  });

  test("a no whose page never comes to its end is one too", async () => {
    const at = program();
    at.matrix.instead = (h) => (isSearch(h) ? { status: 429, breaks: true, body: "x".repeat(100) } : undefined);
    expect(await at.search()).toContain("turned this server's request away (429)");
  });

  test.each<[string, Said]>([
    ["a 403 that names it", { status: 403, body: { error: { message: "bgProgramResponse is required" } } }],
    ["a 400 that names it", { status: 400, body: { error: { message: "Missing botguard response" } } }],
    ["a page with a captcha", { status: 200, body: "<html>Our systems have detected unusual traffic. <div class=g-recaptcha>" }],
    ["a way to one", { status: 302, headers: { location: "https://www.google.com/sorry/index?continue=x" }, body: "" }],
  ])("the bot check, as %s: said as it is, and nothing is asked for a day", async (_, answer) => {
    const at = program();
    at.matrix.instead = (h) => (isSearch(h) ? answer : undefined);
    expect(await at.search()).toContain("Google now asks for its bot check. This server can't pass it and doesn't try. Matrix's own page still works. Nothing more is asked for 24 hours.");
    const heard = at.matrix.heard.length;
    at.matrix.instead = undefined;
    await pass(23 * 3_600_000);
    await all(at);
    expect(at.matrix.heard).toHaveLength(heard);
  });

  test("a shorter pause never ends a longer one", async () => {
    const at = program();
    // Its places are known, so nothing small stands in front of the search
    await at.search();
    // A place gets its answer after the search has got a 403
    at.matrix.instead = async (h) => {
      if (isSearch(h)) return { status: 403, body: "" };
      if (!h.path.includes("partialNames")) return undefined;
      await new Promise((done) => setTimeout(done, 5_000));
      return { status: 503, body: "" };
    };
    const place = said(at.answers.findPlaces({ name: "Lisbon" }));
    await pass(1_000);
    await at.search(on(1));
    // The 503 would be over in 2 minutes, and the 403 isn't
    expect(await place).toContain("(503). Nothing more is asked for 60 minutes.");
    await pass(10 * 60_000);
    expect(await said(at.answers.findPlaces({ name: "Lisbon" }))).toMatch(/\(403\)\. Nothing more is asked for 50 minutes/);
  });

  test("a form that has changed: only that question rests, for an hour", async () => {
    const at = program();
    at.matrix.instead = (h) => (isSearch(h) && h.body!["name"] !== "calendar" ? { status: 400, body: { error: { code: 400, message: `Invalid JSON payload received. Unknown name "sorts" at 'inputs': Cannot find field.` } } } : undefined);
    expect(await at.search()).toContain("Matrix's form has changed, and this server doesn't know the new one. It needs an update. Nothing more is asked for 60 minutes.");
    const heard = at.matrix.heard.length;
    expect(await at.search(on(1))).toContain("Matrix's form has changed");
    expect(at.matrix.heard).toHaveLength(heard);
    expect(await said(at.answers.calendar({ from: "VIE", to: "BKK", month_from: "2027-05-01" }))).toContain("Lowest: EUR");
  });

  test("a small question that had less time than usual says little about Matrix: nothing rests", async () => {
    const at = program();
    await said(at.answers.findPlaces({ name: "Vienna" }));
    at.matrix.instead = async (h) => {
      if (!h.path.includes("partialNames")) return undefined;
      return new Promise((done) => (h.path.includes("Singapore") ? undefined : setTimeout(() => done(undefined), 19_000)));
    };
    const [, , late] = await Promise.all(["Lisbon", "Manila", "Singapore"].map((name) => said(at.answers.findPlaces({ name }))));
    expect(late).toBe("Matrix didn't answer in time, or the connection broke. That says nothing about flights or prices.");
    at.matrix.instead = undefined;
    expect(await said(at.answers.findPlaces({ name: "Tokyo" }))).toContain("TYO");
  });

  test("with less than 5 seconds left, nothing is asked any more", async () => {
    const at = program();
    await said(at.answers.findPlaces({ name: "Vienna" }));
    at.matrix.instead = async (h) => (h.path.includes("partialNames") ? void (await new Promise((done) => setTimeout(done, 15_500))) : undefined);
    const all = await Promise.all(["Lisbon", "Manila", "Tokyo", "Singapore"].map((name) => said(at.answers.findPlaces({ name }))));
    expect(all[3]).toBe("Matrix was too slow, and the time for this answer is over. Ask again.");
    expect(at.matrix.asked).not.toContain("name Singapore");
  });

  test("a small question without an answer: everything rests for 2 minutes, so that nobody waits each time", async () => {
    const at = program();
    await said(at.answers.findPlaces({ name: "Vienna" }));
    at.matrix.instead = () => new Promise(() => undefined);
    expect(await said(at.answers.findPlaces({ name: "Lisbon" }))).toBe("Matrix didn't answer. Nothing more is asked for 2 minutes. That says nothing about flights or prices.");
    const heard = at.matrix.heard.length;
    await all(at);
    expect(at.matrix.heard).toHaveLength(heard);
    // What's kept needs nobody
    expect(await said(at.answers.findPlaces({ name: "vienna" }))).toContain("VIE");
  });
});

test("an answer with Google's guard in front is read all the same", async () => {
  const at = program();
  const body = `)]}'\n${JSON.stringify({ locations: [{ code: "LIS", displayName: "Lisbon Portela, Portugal (LIS)", type: "airport" }] })}`;
  at.matrix.instead = (h) => (h.path.includes("partialNames") ? { status: 200, body } : undefined);
  expect(await said(at.answers.findPlaces({ name: "Lisbon" }))).toContain("- LIS: Lisbon Portela, Portugal");
});

test("an answer that's too large is given up, and not read to its end", async () => {
  const at = program();
  at.matrix.instead = (h) => (isSearch(h) ? { status: 200, body: `{"x":"${"x".repeat(10_000_001)}"}` } : undefined);
  expect(await at.search()).toContain("Matrix didn't answer in time, or the connection broke.");
});
