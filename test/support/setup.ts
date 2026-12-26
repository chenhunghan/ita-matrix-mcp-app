import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, vi } from "vitest";
import { Answers } from "../../src/answers.ts";
import { openKept } from "../../src/local/files.ts";
import { linkTo } from "../../src/matrix/link.ts";
import type { Leg, Trips } from "../../src/question.ts";
import type { AskedTrips } from "../../src/server.ts";
import { inTurn, Matrix } from "../../src/matrix/ask.ts";
import { send } from "../../src/matrix/send.ts";
import { Tell } from "../../src/tell.ts";
import { FakeMatrix } from "../emulator/matrix.ts";

const undo: (() => unknown)[] = [];
/** Runs after the test, the latest first. */
export const later = (fn: () => unknown): void => void undo.push(fn);
afterEach(async () => {
  for (const fn of undo.splice(0).reverse()) await fn();
});

export function temporaryFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "ita-matrix-test-"));
  later(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return folder;
}

/** What's remembered, in memory only, with a clock that the test moves */
export function memory(now?: () => number) {
  const { kept, database, close } = openKept(undefined, now);
  later(close);
  return { kept, database };
}

/** A day that's neither over nor too far ahead, whenever the tests run on a real clock */
export const SOON = new Date(Date.now() + 100 * 86_400_000).toISOString().slice(0, 10);
export const LEG = { from: ["VIE"], to: ["BKK"], date: "2027-05-12" };
/** What a person copies from Matrix's page. The only way to its own days either way, on more than one leg */
export const linkOf = (legs: Partial<Leg>[], more: Partial<Trips> = {}): string =>
  linkTo({ what: "trips", legs: legs.map((leg) => ({ ...LEG, minus: 0, plus: 0, arrive: false, times: [], routing: "", extension: "", ...leg })), pax: { adults: 1 }, cabin: "COACH", extraStops: 1, airportChanges: true, onlyAvailable: true, ...more }, {})!;
export const idOf = (text: string): string => /(?:Search |\(id |search )([a-z0-9]{5})\b/.exec(text)![1]!;

/** The program's parts over the imitated Matrix, in memory only. Time stands still but for what the test lets pass. */
export function program(now = "2026-12-26T12:00:00Z") {
  vi.useFakeTimers({ now: new Date(now) });
  const matrix = new FakeMatrix();
  vi.stubGlobal("fetch", matrix.fetch);
  const { kept, database } = memory();
  later(() => (vi.unstubAllGlobals(), vi.useRealTimers()));
  /** As after a restart: the storage stays, everything else is new. */
  const start = (isThere?: (who: string) => boolean, goesOn?: (work: Promise<void>) => void): Answers => new Answers(kept, new Matrix(kept, send, inTurn()), { me: randomUUID(), ...(isThere && { isThere }), ...(goesOn && { goesOn }) });
  const answers = start();
  return {
    matrix,
    kept,
    database,
    start,
    answers,
    /** What a person's assistant gets, once it's there. One leg from Vienna to Bangkok, unless said otherwise */
    search: (asked: AskedTrips = {}): Promise<string> => said(answers.search({ ...(!asked.link && { legs: [LEG] }), ...asked })),
    /** Everything that's kept, as text */
    rows: (): string => JSON.stringify(database.all("SELECT * FROM kept")),
  };
}
export const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
/** Lets time pass until it's done, and says how long that took. What was thrown is its text. */
export async function timed(work: Promise<string>, most = 200_000): Promise<{ text: string; ms: number }> {
  const start = Date.now();
  let text: string | undefined;
  work.then(
    (t) => (text = t),
    (err: Error) => (text = err instanceof Tell ? err.message : `FAULT ${err.stack}`),
  );
  await pass(0);
  while (text === undefined) {
    if (Date.now() - start > most) throw new Error("It never ends");
    await pass(100);
  }
  return { text, ms: Date.now() - start };
}
export const said = async (work: Promise<string>): Promise<string> => (await timed(work)).text;

/** Everything on the disk, as text */
export const onDisk = (folder: string): string =>
  readdirSync(folder, { recursive: true, encoding: "utf8", withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => readFileSync(join(f.parentPath, f.name), "latin1"))
    .join("\n");

/** Waits until something is true, however long this computer needs. */
export async function until<T>(what: string, look: () => T | Promise<T>, ms = 40_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) {
    const found = await look();
    if (found) return found;
  }
  throw new Error(`Waited in vain: ${what}`);
}
