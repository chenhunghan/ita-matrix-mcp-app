import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { clear, FILE, LOCK, locked, openKept } from "../src/local/files.ts";
import { CUT_OFF } from "../src/searches.ts";
import { call, computer } from "./support/computer.ts";
import { idOf, LEG, later, onDisk, SOON, temporaryFolder, until } from "./support/setup.ts";

const ended = (child: { once(event: "exit", fn: (code: number | null) => void): unknown }) => new Promise<number | null>((done) => child.once("exit", done));
const TRIP = { legs: [{ ...LEG, date: SOON }], passengers: { adults: 1 } };
const HELLO = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } };

describe("the command", () => {
  test("answers an assistant, and what it found is there the next time, in a folder that only this person can read", async () => {
    const pc = await computer();
    const first = await pc.assistant();
    const id = idOf(await call(first, "search", TRIP));
    await first.close();
    expect(await call(await pc.assistant(), "results", { search: id })).toContain("3 trips");
    expect(pc.matrix.asked).toEqual(["page", "script", "code VIE", "code BKK", "search"]);
    if (process.platform !== "win32") {
      expect(statSync(pc.folder).mode & 0o777).toBe(0o700);
      for (const file of readdirSync(pc.folder)) expect(statSync(join(pc.folder, file)).mode & 0o077, file).toBe(0);
    }
  });

  test("two assistants at once share one search and take turns with others, though each is a process of its own", async () => {
    const pc = await computer();
    pc.matrix.searchMs = 1_500;
    const [one, two] = await Promise.all([pc.assistant(), pc.assistant()]);
    const other = { ...TRIP, passengers: { adults: 2 } };
    const all = await Promise.all([call(one, "search", TRIP), call(two, "search", TRIP), call(two, "search", other), call(one, "search", other)]);
    for (const text of all) expect(text).toContain("3 trips");
    expect(new Set(all.map(idOf)).size).toBe(2);
    expect(pc.matrix.asked.filter((a) => a === "search")).toHaveLength(2);
    expect(pc.matrix.under.most).toBe(1);
  });

  test("a search ends with the program that asked it. The next one hears that at once, and asks again", async () => {
    const pc = await computer();
    pc.matrix.searchMs = 30_000;
    const first = await pc.assistant();
    call(first, "search", TRIP).catch(() => undefined);
    await until("the search", () => pc.matrix.under.now === 1);
    const { kept, close } = openKept(join(pc.folder, FILE));
    const id = kept.get<{ id: string }[]>("line")![0]!.id;
    close();
    await first.close();
    await until("its end", () => pc.matrix.cut === 1);
    const second = await pc.assistant();
    const start = performance.now();
    expect(await call(second, "results", { search: id })).toBe(`Search ${id} failed. ${CUT_OFF}`);
    pc.matrix.searchMs = 0;
    expect(await call(second, "search", TRIP)).toContain("3 trips");
    expect(performance.now() - start).toBeLessThan(10_000);
  });

  test("ends with its assistant, also while Matrix hasn't answered", async () => {
    const pc = await computer();
    let answer = (): void => undefined;
    pc.matrix.instead = () => new Promise((done) => (answer = () => done(undefined)));
    const child = pc.start();
    const end = ended(child);
    const say = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    say(HELLO);
    say({ method: "notifications/initialized" });
    say({ id: 2, method: "tools/call", params: { name: "fares_places", arguments: { name: "Vienna" } } });
    await until("Matrix to be asked", () => pc.matrix.heard.length === 1);
    const left = Date.now();
    child.stdin.end();
    expect(await end).toBe(0);
    // Not only once Matrix has been given up
    expect(Date.now() - left).toBeLessThan(10_000);
    answer();
  });

  test("ends at once and without a word when nobody reads its answers any more, also while Matrix hasn't answered", async () => {
    const pc = await computer();
    pc.matrix.instead = () => new Promise(() => undefined);
    const child = pc.start();
    const end = ended(child);
    let [answers, faults] = ["", ""];
    child.stdout.on("data", (d) => (answers += d));
    child.stderr.on("data", (d) => (faults += d));
    const say = (message: object) => child.stdin.on("error", () => undefined).write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    say(HELLO);
    await until("the first answer", () => answers.includes("\n"));
    say({ method: "notifications/initialized" });
    say({ id: 2, method: "tools/call", params: { name: "fares_places", arguments: { name: "Vienna" } } });
    await until("Matrix to be asked", () => pc.matrix.heard.length === 1);
    const left = Date.now();
    child.stdout.destroy();
    say({ id: 3, method: "ping" });
    expect([await end, faults]).toEqual([0, ""]);
    expect(Date.now() - left).toBeLessThan(10_000);
  });

  test.runIf(process.platform !== "win32")("only the protocol is on standard output, and nothing is logged, whatever a library says", async () => {
    const child = (await computer()).start([], "process.on('SIGUSR2', () => { for (const way of ['log', 'info', 'debug', 'warn', 'error']) console[way](way + ' secret'); process.stderr.write('.'); })");
    let [answers, others] = ["", ""];
    child.stdout.on("data", (d) => (answers += d));
    child.stderr.on("data", (d) => (others += d));
    child.stdin.write(`${JSON.stringify(HELLO)}\n`);
    await until("the first answer", () => answers.includes("\n"));
    child.kill("SIGUSR2");
    await until("the library to have spoken", () => others.includes("."));
    expect(others).toBe(".");
    expect(answers).not.toContain("secret");
  });

  test.runIf(process.platform !== "win32" && process.getuid?.() !== 0)("a fault of its own is told without its text", async () => {
    const pc = await computer();
    mkdirSync(pc.folder);
    writeFileSync(join(pc.folder, FILE), "", { mode: 0o400 });
    for (const args of [[], ["reset"]]) expect(await pc.run(args)).toEqual({ code: 1, stdout: "", stderr: "Something in this program went wrong.\n" });
    expect(existsSync(join(pc.folder, FILE))).toBe(true);
  });

  test("the key is never on the disk", async () => {
    const pc = await computer();
    const client = await pc.assistant();
    const id = idOf(await call(client, "search", TRIP));
    await call(client, "details", { trip: `${id}-1` });
    const saved = onDisk(pc.folder);
    expect(saved).toContain("Vienna");
    expect(saved).not.toContain("AIza");
  });

  test("reset deletes everything, also a damaged file", async () => {
    const pc = await computer();
    await call(await pc.assistant(), "search", TRIP);
    expect(onDisk(pc.folder)).toContain("Vienna");
    expect(await pc.run(["reset"])).toMatchObject({ code: 0, stdout: expect.stringContaining("Everything it kept is deleted") });
    expect(onDisk(pc.folder)).not.toContain("Vienna");
    const { database, close } = openKept(join(pc.folder, FILE));
    expect(database.all("SELECT * FROM kept")).toEqual([]);
    close();
    writeFileSync(join(pc.folder, FILE), "x".repeat(8192));
    expect(await pc.run([])).toMatchObject({ code: 1, stderr: expect.stringContaining("is damaged. Delete it with the command reset") });
    expect(await pc.run(["reset"])).toMatchObject({ code: 0 });
    expect(existsSync(join(pc.folder, FILE))).toBe(false);
  });

  test("after a reset, an assistant that's open goes on: it asks again. A search from before writes nothing", async () => {
    const pc = await computer();
    const open = await pc.assistant();
    pc.matrix.searchMs = 4_000;
    const before = call(open, "search", TRIP);
    await until("the search", () => pc.matrix.under.now === 1);
    expect(await pc.run(["reset"])).toMatchObject({ code: 0 });
    expect(await before).toContain("There's no search");
    await until("its end", () => pc.matrix.under.now === 0);
    expect(onDisk(pc.folder)).not.toMatch(/Vienna|EVA Air/);
    pc.matrix.searchMs = 0;
    expect(await call(open, "search", TRIP)).toContain("3 trips");
  });

  test("reset waits for what's being asked, so that nothing is written down after it", async () => {
    const folder = temporaryFolder();
    const { kept, close } = openKept(join(folder, FILE));
    later(close);
    let answer = (): void => undefined;
    const asking = locked(join(folder, LOCK), () => new Promise<void>((done) => (answer = () => done(kept.put("something", 1)))));
    const reset = clear(folder);
    answer();
    expect(kept.get("something")).toBe(1);
    await Promise.all([asking, reset]);
    expect(kept.get("something")).toBeUndefined();
  });

  test("an unknown word explains what there is, and touches nothing", async () => {
    const pc = await computer();
    expect(await pc.run(["setup"])).toMatchObject({ code: 1, stdout: expect.stringContaining("reset     delete the searches and answers it kept") });
    for (const word of ["--help", "help", "-h", "--version", "-v"]) expect(await pc.run([word]), word).toMatchObject({ code: 0, stdout: expect.stringMatching(/^ita-matrix-mcp-app \d+\.\d+\.\d+/) });
    expect(existsSync(pc.folder)).toBe(false);
  });
});
