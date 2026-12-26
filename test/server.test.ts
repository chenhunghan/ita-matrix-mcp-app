/** What an assistant is told about the tools, what it may leave empty, and what it hears when this program has a fault. */
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import type { Answers } from "../src/answers.ts";
import { clean, createServer } from "../src/server.ts";
import { Tell } from "../src/tell.ts";
import { cut, own, tidy, whole } from "../src/text.ts";
import { later } from "./support/setup.ts";

async function connected(answers: Partial<Answers> = {}): Promise<Client> {
  const [here, there] = InMemoryTransport.createLinkedPair();
  await createServer(answers as Answers).connect(there);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(here);
  later(() => client.close());
  return client;
}
/** What reaches the program of what an assistant sends, or why it's refused */
async function reaches(name: "search" | "results" | "details" | "calendar" | "places", args: Record<string, unknown>): Promise<unknown> {
  let got: unknown;
  const take = async (asked: unknown) => ((got = asked), "ok");
  const client = await connected({ search: take, results: take, details: take, calendar: take, findPlaces: take } as Partial<Answers>);
  const { content, isError } = (await client.callTool({ name: `fares_${name}`, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return isError ? content[0]!.text : got;
}

describe("the tools", () => {
  test("each says what it's for, and that it only reads", async () => {
    const client = await connected();
    expect(client.getServerVersion()).toMatchObject({ name: "ita-matrix-mcp-app", title: "ITA Matrix flight fares (unofficial)" });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["fares_search", "fares_results", "fares_details", "fares_calendar", "fares_places"]);
    for (const { annotations, inputSchema } of tools) {
      expect(annotations).toEqual({ readOnlyHint: true, openWorldHint: true });
      expect(inputSchema).toMatchObject({ type: "object", additionalProperties: false });
    }
    const said = Object.fromEntries(tools.map((t) => [t.name, t.description!]));
    expect(said["fares_search"]).toContain("Prices are for all passengers together");
    expect(said["fares_calendar"]).toContain("One way and return trips only, never several legs. A first look");
    expect(JSON.stringify(tools[0]!.inputSchema)).toContain("Up to 9 in all. Without it, 1 adult");
  });

  test("null and empty texts are the same as nothing, at any depth", async () => {
    const leg = { from: ["VIE"], to: ["BKK"], date: "2027-05-12" };
    expect(await reaches("search", { legs: [{ ...leg, flex_days: null, routing: "", times: null, extension: " " }], passengers: { adults: 2, children: null }, cabin: "", currency: null, link: "" })).toEqual({ legs: [leg], passengers: { adults: 2 } });
    expect(await reaches("results", { search: "k7m2x", sort: "", max_stops: null, after: "" })).toEqual({ search: "k7m2x" });
    expect(await reaches("calendar", { from: "VIE", to: "BKK", month_from: "2027-05", nights_min: null })).toEqual({ from: "VIE", to: "BKK", month_from: "2027-05" });
    // 0 and no are something
    expect(clean({ a: 0, b: false, c: [null, "", "x"], d: { e: null } })).toEqual({ a: 0, b: false, c: ["x"], d: {} });
  });

  test("a field that isn't known is refused by its name, so nobody takes it for used", async () => {
    const leg = { from: ["VIE"], to: ["BKK"], date: "2027-05-12" };
    expect(await reaches("search", { legs: [leg], max_price: 500 })).toContain("max_price");
    expect(await reaches("search", { legs: [{ ...leg, flexible: 2 }] })).toContain("flexible");
    expect(await reaches("search", { legs: [leg], passengers: { teens: 1 } })).toContain("teens");
    expect(await reaches("results", { search: "k7m2x", page: 2 })).toContain("page");
    expect(await reaches("search", { legs: [{ ...leg, flex_days: 3 }] })).toContain("flex_days");
    expect(await reaches("details", { trip: null })).toContain("trip");
  });

  test("a fault of this program is one, and its words stay here: they could hold what was asked", async () => {
    const failing = (err: Error) => connected({ findPlaces: () => Promise.reject(err) }).then((client) => client.callTool({ name: "fares_places", arguments: { name: "Vienna" } }));
    expect(await failing(new TypeError("Vienna is undefined"))).toMatchObject({ isError: true, content: [{ type: "text", text: "Something in this program went wrong." }] });
    expect(await failing(new Tell("Try again."))).toMatchObject({ isError: true, content: [{ type: "text", text: "Try again." }] });
  });
});

describe("others' texts", () => {
  test("become one line, in quotes that they can't end", () => {
    expect(tidy(" a\n\tb\u0000\u2028c\u202e\u200bd ")).toBe("a b cd");
    expect(tidy("a\u0308")).toBe("ä");
    expect(own("say “no” to\nit")).toBe("“say 'no' to it”");
    expect(cut("abc\u{1f600}def", 5)).toBe("abc…");
  });
  test("an answer that's too long says so first, keeps every line, and its last one whole", () => {
    const said = whole(["short", "x".repeat(5_000), "y".repeat(5_000), `link ${"z".repeat(1_000)}`]);
    expect(said.length).toBeLessThanOrEqual(6_000);
    const lines = said.split("\n");
    expect(lines[0]).toBe("NOT ALL: this answer was too long. Its longest lines are cut at “…”.");
    expect(lines).toHaveLength(5);
    expect(lines.at(-1)).toBe(`link ${"z".repeat(1_000)}`);
    expect(whole(["a", false, undefined, "", "b"])).toBe("a\nb");
  });
});
