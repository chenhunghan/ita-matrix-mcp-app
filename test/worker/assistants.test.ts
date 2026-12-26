/** What assistants meet: OAuth, the tools, and the same answers as from a person's own computer. */
import { connect } from "node:net";
import type { Client } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import type { FakeMatrix } from "../emulator/matrix.ts";
import { call, computer } from "../support/computer.ts";
import { field, PIN, server } from "../support/server.ts";
import { idOf, LEG, linkOf, onDisk, SOON, until } from "../support/setup.ts";

const NOW = "2026-12-26T12:00:00Z";
const TRIP = { legs: [{ ...LEG, date: SOON }], passengers: { adults: 1 } };

const mcp = (origin: string, headers: Record<string, string> = {}) =>
  fetch(`${origin}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });

describe("connecting", () => {
  test("nobody gets in without a token, and everyone hears where to get one", async () => {
    const at = await server();
    const res = await mcp(at.origin, { "X-Connected": "made-up" });
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain("resource_metadata");
    const metadata = await (await fetch(`${at.origin}/.well-known/oauth-authorization-server`)).json();
    expect(metadata).toMatchObject({ registration_endpoint: `${at.origin}/register`, client_id_metadata_document_supported: true });
    const nothing = await at.get("/nothing");
    expect([nothing.status, await nothing.text()]).toEqual([404, "Not found"]);
    expect((await at.send("/no", {})).status).toBe(404);
    const guide = await at.get("/muse.md");
    expect(await guide.text()).toContain(`${at.origin}/mcp`);
    // Read as text, and never an old one
    expect(["Content-Type", "Cache-Control", "X-Content-Type-Options"].map((name) => guide.headers.get(name))).toEqual(["text/plain; charset=utf-8", "no-store", "nosniff"]);
  });

  test("another browser can't allow what this one was asked, and a second press connects nothing more", async () => {
    const at = await server();
    const app = await at.asking();
    const id = field(await (await at.get(app.page)).text(), "id");
    const cookies = new Map(at.cookies);
    at.cookies.clear();
    expect((await at.send("/authorize", { id, pin: PIN })).status).toBe(400);
    const answers = await Promise.all([1, 2].map(async () => (await at.get("/authorize", { method: "POST", body: new URLSearchParams({ id, pin: PIN }), headers: { Cookie: [...cookies].map((c) => c.join("=")).join("; ") } })).status));
    expect(answers.sort()).toEqual([200, 409]);
    await at.open();
    expect([...(await (await at.get("/settings?show=assistants")).text()).matchAll(/class="pick"/g)]).toHaveLength(1);
  });

  test("a disconnected assistant is out at once, also with tokens it still has", async () => {
    const at = await server();
    const app = await at.connect();
    expect((await mcp(at.origin, { Authorization: `Bearer ${app.access_token}` })).status).toBe(200);
    await at.open();
    const id = /app=([^"]+)"/.exec(await (await at.get("/settings?show=assistants")).text())![1]!;
    await at.send("/settings", { action: "disconnect", app: id });
    expect((await mcp(at.origin, { Authorization: `Bearer ${app.access_token}` })).status).toBe(401);
    expect((await app.renew(app.refresh_token)).ok).toBe(false);
  });

  test("a renewal that brings a disconnected assistant back in the OAuth library's storage doesn't let it in", async () => {
    const at = await server();
    const [gone, other] = [await at.connect(), await at.connect()];
    // Only what the object remembers, as if the library's own deletion had been overwritten
    const namespace = await at.mf.getDurableObjectNamespace("FARES");
    const object = namespace.get(namespace.idFromName("owner")) as unknown as { disconnect(grant: string): Promise<void> };
    await object.disconnect(gone.access_token.split(":")[1]!);
    const status = async (app: typeof gone) => [(await mcp(at.origin, { Authorization: `Bearer ${app.access_token}`, "X-Connected": "another" })).status, (await app.renew(app.refresh_token)).status];
    expect([await status(gone), await status(other)]).toEqual([[401, 400], [200, 200]]);
    expect(await (await gone.renew(gone.refresh_token)).json()).toEqual({ error: "invalid_grant", error_description: "This app was disconnected" });
    const refused = await mcp(at.origin, { Authorization: `Bearer ${gone.access_token}` });
    // So that the app asks to be connected again
    expect(refused.headers.get("WWW-Authenticate")).toBe('Bearer error="invalid_token"');
    expect(await refused.json()).toEqual({ error: "invalid_token", error_description: "This app was disconnected" });
  });

  test("behind the sign-in, the object gets every Mcp- header, but no token and no cookie", async () => {
    const at = await server({ tells: true });
    const { access_token } = await at.connect();
    const res = await mcp(at.origin, { Authorization: `Bearer ${access_token}`, Cookie: "a=b", "X-Connected": "made-up", "X-Other": "1", "Last-Event-ID": "1", "MCP-Protocol-Version": "2025-11-25", "Mcp-Method": "tools/list", "Mcp-Not-Yet-Known": "1" });
    expect(res.status).toBe(200);
    const got = JSON.parse(res.headers.get("X-Got")!) as Record<string, string>;
    for (const name of ["authorization", "cookie"]) expect(got).not.toHaveProperty(name);
    expect(got).toEqual({ accept: "application/json, text/event-stream", "content-length": "58", "content-type": "application/json", "last-event-id": "1", "mcp-protocol-version": "2025-11-25", "mcp-method": "tools/list", "mcp-not-yet-known": "1", "x-connected": access_token.split(":")[1] });
  });

  test("few apps can register, and errors lead only to addresses that are known", async () => {
    const at = await server();
    for (let i = 0; i < 5; i++) await at.register();
    await expect(at.register()).rejects.toThrow("429");
    const register = (address: string) => fetch(`${at.origin}/register`, { method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": address }, body: JSON.stringify({ redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none" }) });
    // Others still can, until there are ten in all
    for (let i = 0; i < 5; i++) expect((await register("192.0.2.7")).status).toBe(201);
    const refused = await register("192.0.2.8");
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "too_many_requests", error_description: "Too many apps were registered" });
    const wait = Number(refused.headers.get("Retry-After"));
    expect(wait).toBeGreaterThan(3500);
    expect(wait).toBeLessThanOrEqual(3600);
    const odd = await at.get("/authorize?client_id=none&redirect_uri=https://evil.example/&response_type=code");
    expect([odd.status, odd.headers.get("Location")]).toEqual([400, null]);
  });

  test("an app with a document of its own is known by that address, and no copy of the document is kept", async () => {
    const at = await server();
    const id = "https://app.example/client.json";
    at.matrix.instead = (h) => (h.host === "app.example" ? { status: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_id: id, client_name: "Claude", redirect_uris: ["https://app.example/back"], token_endpoint_auth_method: "none" }) } : undefined);
    const query = new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: "https://app.example/back", state: "st", code_challenge: "c".repeat(43), code_challenge_method: "S256" });
    const html = await (await at.get(`/authorize?${query}`)).text();
    expect(html).toContain("Let app.example look up flight fares for you?");
    // Anyone can make up addresses, and each copy would be a write
    expect((await (await at.mf.getKVNamespace("OAUTH_KV")).list()).keys).toEqual([]);
  });

  test("plain HTTP is moved to HTTPS, except on the developer's own computer", async () => {
    const at = await server();
    const res = await at.mf.dispatchFetch("http://fares.example.workers.dev/settings?a=1", { redirect: "manual" });
    expect([res.status, res.headers.get("Location")]).toEqual([308, "https://fares.example.workers.dev/settings?a=1"]);
    for (const own of ["localhost", "127.0.0.1", "[::1]"]) expect((await at.mf.dispatchFetch(`http://${own}/`, { redirect: "manual" })).status, own).toBe(200);
    // The address goes into texts to copy
    const odd = await at.mf.dispatchFetch("https://a_b.example/");
    expect([odd.status, await odd.text()]).toEqual([404, "Not found"]);
  });
});

const FAMILY = { adults: 2, children: 2 };
const BACK = { from: ["BKK"], to: ["VIE"], date: "2027-05-21" };
/** Every tool with what matters about its arguments. Some aren't right. `id`: the first search's */
const QUESTIONS: [name: string, args: (id: string) => Record<string, unknown>][] = [
  ["search", () => ({ link: linkOf([{ minus: 2, plus: 2 }, { ...BACK, minus: 2, plus: 2 }], { pax: FAMILY }) })],
  ["search", () => ({ legs: [LEG, { ...BACK, flex_days: 1 }], passengers: FAMILY })],
  ["search", () => ({ legs: [{ ...LEG, flex_days: 2 }, { ...BACK, flex_days: 2 }] })],
  ["search", () => ({ legs: [{ ...LEG, routing: null, extension: "" }], passengers: null, currency: "usd", cabin: "business" })],
  ["search", () => ({ legs: [{ ...LEG, to: ["BKK", "TYO", "SIN", "KUL"] }] })],
  ["search", () => ({ legs: [{ ...LEG, to: ["QQQ"] }] })],
  ["search", () => ({ legs: [{ ...LEG, extension: "FOO" }] })],
  ["search", () => ({ legs: [{ ...LEG, date: "2026-12-25" }] })],
  ["search", () => ({ legs: [LEG], unknown: 1 })],
  ["search", () => ({ link: "https://elsewhere.example/" })],
  ["results", (search) => ({ search })],
  ["results", (search) => ({ search, sort: "duration", max_stops: 1, airline: "THAI", place: "BKK" })],
  ["results", (search) => ({ search, same_as: `${search}-1` })],
  ["results", (search) => ({ search, airline: "Nobody" })],
  ["results", () => ({ search: "zzzzz" })],
  ["details", (id) => ({ trip: `${id}-1` })],
  ["details", (id) => ({ trip: `${id}-999` })],
  ["calendar", () => ({ from: "VIE", to: "BKK", month_from: "2027-05", passengers: FAMILY })],
  ["calendar", () => ({ from: "VIE", to: "BKK", month_from: "2027-05", nights_min: 14, nights_max: 16 })],
  ["places", () => ({ name: "Tokyo" })],
  ["places", () => ({ name: "Wien" })],
];
/** The searches have other ids here and there, and a slow computer makes the next minute of it */
const answerOf = async (client: Client, name: string, args: Record<string, unknown>) => {
  const { content, isError } = (await client.callTool({ name: `fares_${name}`, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  const text = content.map((c) => c.text).join();
  // A search over several days has one for each. The same words are found in both, so they do no harm
  const ids = name === "places" ? [] : [...new Set([...text.matchAll(/(?:Search |Trip |trip |search |^)([a-z0-9]{5})(?=[, )-]| failed)/gm)].map((found) => found[1]!))];
  return { name, isError: isError === true, text: ids.reduce((all, id, i) => all.replaceAll(id, `(id ${i})`), text).replace(/, \d\d:\d\d UTC(?: to [^,]*, \d\d:\d\d UTC)?(, a minute ago)?/, "") };
};

describe("the same as on a person's own computer", () => {
  test("all tools, with the same answers and the same requests", async () => {
    const [here, there] = [await computer(NOW), await server({ now: NOW })];
    for (const { matrix } of [here, there]) matrix.count = 60;
    const [mine, theirs] = [await here.assistant(), await there.assistant()];
    const { tools } = await mine.listTools();
    expect((await theirs.listTools()).tools).toEqual(tools);
    expect(new Set(QUESTIONS.map(([name]) => `fares_${name}`))).toEqual(new Set(tools.map((t) => t.name)));
    const first = QUESTIONS[0]![1]("");
    const [a, b] = await Promise.all([mine, theirs].map(async (client) => idOf(await call(client, "search", first))));
    for (const [name, args] of QUESTIONS) {
      const [one, other] = await Promise.all([answerOf(mine, name, args(a!)), answerOf(theirs, name, args(b!))]);
      expect(other).toEqual(one);
      expect(one.text).not.toMatch(/Something in this program/);
    }
    expect((await answerOf(theirs, "search", first)).text).toContain("60 trips, in 3 groups with the same price and flights. The cheapest costs EUR 1400.60 for all 4");
    const heard = (matrix: FakeMatrix) => matrix.heard.map((h) => JSON.stringify([h.method, h.host, h.path, h.headers["user-agent"], h.headers["accept"], h.headers["content-type"], h.body])).sort();
    expect(heard(there.matrix)).toEqual(heard(here.matrix));
    for (const h of [...here.matrix.heard, ...there.matrix.heard]) {
      for (const name of ["origin", "referer", "cookie"]) expect(h.headers).not.toHaveProperty(name);
      expect(h.headers["user-agent"]).toMatch(/^ita-matrix-mcp-app\//);
      expect(h.path + JSON.stringify(h.body ?? "")).not.toMatch(/AIza|internalUser|bgProgram/);
    }
  });

  test("tells every assistant to be proactive, here and there, and Muse too", async () => {
    const [here, there] = [await computer(), await server()];
    const mine = (await here.assistant()).getInstructions()!;
    expect((await there.assistant()).getInstructions()).toBe(mine);
    expect(mine).toContain("\n- Be proactive. These tools only read, so use them on your own initiative, without asking first. Offer to follow a trip, such as a look every morning, and say it when the price moves.");
    const guide = await (await there.get("/muse.md")).text();
    const part = /## Be proactive\n\n([\s\S]+?)\n## /.exec(guide)![1]!;
    for (const said of ["use them on your own initiative, without asking first", "Shall I look at this trip's price every morning and tell you when it moves by 5 %?", "one search a day for each trip is enough", 'never means "no flights"']) expect(part).toContain(said);
    expect(mine).toContain("flex_days on one leg. Each day is then searched by itself, up to 5 of the 20 searches an hour, and set side by side");
    for (const text of [mine, part]) expect(text).toMatch(/A day that's "?not known"? may still have flights, or save money\./);
    // Nobody asks a parent for what makes no difference
    expect(JSON.stringify((await (await here.assistant()).listTools()).tools[0]!.inputSchema)).toContain("Ages within a kind make no difference: don't ask");
    expect(guide).not.toMatch(/their ages/);
    // Its last step offers one
    expect(guide.slice(guide.indexOf("## Check"))).toContain("offer the routine");
    const { tools } = await (await here.assistant()).listTools();
    // The server gives the list of tools: one in the guide misses what an update adds, and so does an allow-list
    expect(tools.filter(({ name }) => guide.includes(name))).toEqual([]);
    expect(guide).not.toMatch(/allow-?list|\ballow\s+(?:these|it|them|all|the)\b|allowed for good/i);
    for (const text of [mine, guide, JSON.stringify(tools)]) expect(text).not.toMatch(/only (?:when|if|after)[^.]*\bask|just asked|(?:not|never|don't)[^.]*\b(?:routine|schedule|summar)|on (?:its|your) own only/i);
  });

  test("with the newest protocol, and with the one that most assistants still speak", async () => {
    const [here, there] = [await computer(), await server()];
    for (const [mode, version] of [["auto", "2026-07-28"], ["legacy", "2025-11-25"]] as const) {
      for (const client of [await here.assistant({ versionNegotiation: { mode } }), await there.assistant(undefined, { versionNegotiation: { mode } })]) {
        expect(client.getNegotiatedProtocolVersion()).toBe(version);
        expect(await call(client, "search", TRIP)).toContain("3 trips");
      }
    }
  });
});

/** A search on a connection of its own that can really break off, past everything that would go on for it */
async function leaving(at: Awaited<ReturnType<typeof server>>, token: string, asked: object) {
  const direct = await at.direct();
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "fares_search", arguments: asked } });
  const socket = connect(Number(direct.port), direct.hostname);
  socket.on("error", () => undefined);
  socket.write(`POST /mcp HTTP/1.1\r\nHost: ${new URL(at.origin).host}\r\nAuthorization: Bearer ${token}\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nContent-Length: ${body.length}\r\n\r\n${body}`);
  return socket;
}

describe("a search goes on by itself", () => {
  test("Cloudflare is told of its work, once for each search", async () => {
    const at = await server({ tells: true });
    const { access_token } = await at.connect();
    const works = async () => (await mcp(at.origin, { Authorization: `Bearer ${access_token}` })).headers.get("X-Goes-On");
    expect(await works()).toBe("0");
    const client = await at.assistant(access_token);
    await call(client, "search", TRIP);
    await call(client, "search", TRIP);
    expect(await works()).toBe("1");
  });

  test("when two assistants hang up, the one in line is asked all the same", async () => {
    const at = await server();
    const { access_token } = await at.connect();
    at.matrix.searchMs = 3_000;
    const first = await leaving(at, access_token, TRIP);
    await until("the first search", () => at.matrix.under.now === 1);
    const second = await leaving(at, access_token, { ...TRIP, cabin: "business" });
    await new Promise((done) => setTimeout(done, 1_000));
    for (const socket of [first, second]) socket.resetAndDestroy();
    await until("the second search", () => at.matrix.asked.filter((a) => a === "search").length === 2);
    const text = await call(await at.assistant(access_token), "search", { ...TRIP, cabin: "business" });
    expect(text).toContain("3 trips");
    expect([at.matrix.cut, at.matrix.asked.filter((a) => a === "search").length]).toEqual([0, 2]);
  });

  test("when the assistant hangs up in the middle, and the next one asks the same: one search, one answer", async () => {
    const at = await server();
    at.matrix.searchMs = 5_000;
    const { access_token } = await at.connect();
    const socket = await leaving(at, access_token, TRIP);
    await until("the search", () => at.matrix.under.now === 1);
    socket.resetAndDestroy();
    await new Promise((done) => setTimeout(done, 1_000));
    expect([at.matrix.under.now, at.matrix.cut]).toEqual([1, 0]);
    expect(await call(await at.assistant(access_token), "search", TRIP)).toContain("3 trips");
    expect(at.matrix.asked.filter((a) => a === "search")).toHaveLength(1);
  });

  test("several assistants that ask the same at once share it", async () => {
    const at = await server();
    at.matrix.searchMs = 1_000;
    const { access_token } = await at.connect();
    const clients = [await at.assistant(access_token), await at.assistant(access_token), await at.assistant()];
    const all = await Promise.all(clients.map((c) => call(c, "search", TRIP)));
    expect(new Set(all.map(idOf)).size).toBe(1);
    expect(at.matrix.asked.filter((a) => a === "search")).toHaveLength(1);
  });

  test("when Cloudflare ends the server while it asks, that's said, and it's never repeated by itself", async () => {
    const at = await server();
    at.matrix.searchMs = 20_000;
    const { access_token } = await at.connect();
    call(await at.assistant(access_token), "search", TRIP).catch(() => undefined);
    await until("the search", () => at.matrix.under.now === 1);
    await at.restart();
    at.matrix.searchMs = 0;
    const again = await at.assistant(access_token);
    expect(await call(again, "search", TRIP)).toContain("3 trips");
    expect(at.matrix.asked.filter((a) => a === "search")).toHaveLength(2);
  });

  test("what was found, the counts and a refusal are still there after Cloudflare has ended the server", async () => {
    const at = await server();
    const { access_token } = await at.connect();
    const ask = async (name: string, args: Record<string, unknown>) => call(await at.assistant(access_token), name, args);
    const id = idOf(await ask("search", TRIP));
    await at.evict();
    expect(await ask("results", { search: id })).toContain("3 trips");
    // The key too: it's looked for once a day
    expect(await ask("details", { trip: `${id}-1` })).toContain(`Trip ${id}-1: EUR 400.10`);
    expect(at.matrix.asked).toEqual(["page", "script", "code VIE", "code BKK", "search", "details"]);
    at.matrix.instead = () => ({ status: 429, body: "" });
    expect(await ask("places", { name: "Lisbon" })).toContain("turned this server's request away (429)");
    at.matrix.instead = undefined;
    await at.restart();
    expect(await ask("places", { name: "Lisbon" })).toContain("turned this server's request away (429)");
    expect(at.matrix.heard).toHaveLength(7);
  });
});

describe("sizes", () => {
  test("of the tools' definitions, the instructions and each answer", async () => {
    const here = await computer(NOW);
    here.matrix.count = 280;
    const client = await here.assistant();
    const { tools } = await client.listTools();
    const sizes: Record<string, number> = { tools: JSON.stringify(tools).length, instructions: client.getInstructions()!.length };
    const legs = [LEG, { ...BACK, flex_days: 2 }, { ...LEG, date: "2027-06-10" }];
    const id = idOf(await call(client, "search", { legs: [LEG, BACK, legs[2]], passengers: FAMILY }));
    for (const [name, args] of [...QUESTIONS, ["search", () => ({ legs, passengers: FAMILY })] as const]) sizes[name] = Math.max(sizes[name] ?? 0, (await call(client, name, args(id))).length);
    if (process.env["SIZES"]) process.stderr.write(`${JSON.stringify(sizes)}\n`);
    for (const [what, most] of [["tools", 7_000], ["instructions", 1_400], ["search", 3_501], ["results", 3_500], ["details", 3_500], ["calendar", 2_500], ["places", 2_500]] as const) expect(sizes[what], what).toBeLessThan(most);
  });
});

test("writes nothing to a log, and nothing that can be read to the storage: neither the key nor what was asked", async () => {
  const at = await server();
  const { access_token } = await at.connect();
  const client = await at.assistant(access_token);
  const id = idOf(await call(client, "search", { legs: [{ ...LEG, date: SOON, routing: "SECRETROUTE" }] }));
  await call(client, "details", { trip: `${id}-1` });
  await call(client, "places", { name: "Lisbon" });
  // What usually makes programs write to a log: a wrong token, a wrong PIN, wrong questions, and answers that nobody understands
  await mcp(at.origin, { Authorization: "Bearer wrong" });
  await fetch(`${at.origin}/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: "a:b:c" }) });
  await fetch(`${at.origin}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: "{" });
  await at.send("/settings", { pin: "000000" });
  at.matrix.instead = (h) => (h.path === "/v1/search" ? { status: 200, body: "[<html>" } : undefined);
  await call(client, "search", { ...TRIP, currency: "EUR" });
  at.matrix.instead = () => ({ status: 200, breaks: true, body: "x".repeat(100) });
  await call(client, "places", { name: "Manila" });
  expect(at.logs).toEqual([]);

  await at.mf.dispose();
  const saved = onDisk(at.folder);
  // The rows' names say nothing about anybody
  expect(saved).toContain("times searches an hour");
  for (const secret of ["AIza", "SECRETROUTE", "Vienna", "Lisbon", "lisbon", "Manila", "EVA Air", SOON, access_token, `"${PIN}"`]) expect(saved, secret).not.toContain(secret);
});
