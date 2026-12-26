/**
 * An imitation of Matrix, from the shapes that were seen on 26 December 2026
 * (docs/matrix.md). Its trips and prices are made up. It's as strict as the real
 * one was seen to be, and has its traps: an empty answer without `pageSize`, a
 * refusal of each field it doesn't know, and errors with status 200.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** Never a real one */
export const KEY = `AIza${"x".repeat(35)}`;
const OTHER_KEYS = ["y", "z"].map((c) => `AIza${c.repeat(35)}`);
const [PAGE_HOST, SCRIPT_HOST, API_HOST] = ["matrix.itasoftware.com", "www.gstatic.com", "alkalimatrix-pa.googleapis.com"];

export interface Heard {
  host: string;
  method: string;
  /** With its query, as it was sent */
  path: string;
  headers: Record<string, string>;
  body: Record<string, any> | undefined;
}
export interface Said {
  status: number;
  headers?: Record<string, string>;
  /** Text goes as it is, everything else as JSON */
  body?: unknown;
  /** The connection breaks in the middle of it */
  breaks?: boolean;
}

interface Place {
  code: string;
  displayName: string;
  type: "city" | "airport" | "rail";
  cityCode: string;
  cityName: string;
  timezone: string;
}
const place = (code: string, displayName: string, cityName: string, timezone: string, cityCode = code, type: Place["type"] = "airport"): Place => ({ code, displayName, type, cityCode, cityName, timezone });
export const PLACES: Place[] = [
  place("VIE", "Vienna Schwechat International, Austria (VIE)", "Vienna", "Europe/Vienna"),
  place("LIS", "Lisbon Portela, Portugal (LIS)", "Lisbon", "Europe/Lisbon"),
  place("BKK", "Bangkok, Thailand - All airports", "Bangkok", "Asia/Bangkok", "BKK", "city"),
  place("DMK", "Bangkok Don Mueang International, Thailand (DMK)", "Bangkok", "Asia/Bangkok", "BKK"),
  place("SIN", "Singapore Changi, Singapore (SIN)", "Singapore", "Asia/Singapore"),
  place("MNL", "Manila Ninoy Aquino International, Philippines (MNL)", "Manila", "Asia/Manila"),
  place("KUL", "Kuala Lumpur International, Malaysia (KUL)", "Kuala Lumpur", "Asia/Kuala_Lumpur"),
  place("TYO", "Tokyo, Japan - All airports", "Tokyo", "Asia/Tokyo", "TYO", "city"),
  place("HND", "Tokyo International (Haneda), Japan (HND)", "Tokyo", "Asia/Tokyo", "TYO"),
  place("NRT", "Tokyo Narita, Japan (NRT)", "Tokyo", "Asia/Tokyo", "TYO"),
  place("BNE", "Brisbane International, Australia (BNE)", "Brisbane", "Australia/Brisbane"),
  place("HNL", "Honolulu Daniel K. Inouye International, HI (HNL)", "Honolulu", "Pacific/Honolulu"),
  place("QKL", "Cologne Railway Station, Germany (QKL)", "Cologne", "Europe/Berlin", "CGN", "rail"),
];
/** The airport that flies for a code */
const airportFor = (code: string): string => (({ TYO: "HND" }) as Record<string, string>)[code] ?? code;
const nameOf = (code: string): string => PLACES.find((p) => p.code === code)?.cityName ?? code;

export const AIRLINES: Record<string, string> = { BR: "EVA Air", TG: "THAI", OS: "Austrian", SQ: "Singapore Airlines", "2A": "Deutsche Bahn" };

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** One leg of a trip, by what a test cares about */
export interface FakeLeg {
  from: string;
  to: string;
  leaves: string;
  arrives: string;
  flights?: string[];
  stops?: string[] | null;
  minutes?: number;
  cabins?: string[];
  warnings?: string[];
}
export interface FakeTrip {
  id?: string;
  legs: FakeLeg[];
  /** For one of each kind. The total comes from these */
  each: Record<string, number | string>;
  currency?: string;
  airlines?: string[];
  /** What Matrix sorts by: an average, rounded */
  average?: number;
}

const decimalsOf = (price: number | string): number => String(price).split(".")[1]?.length ?? 0;

/** What a search says of a trip */
export function solutionOf({ id = "sol-1", legs, each, currency = "EUR", airlines = ["BR"], average }: FakeTrip, pax: Record<string, number>): any {
  const kinds = Object.entries(pax);
  const decimals = Math.max(...kinds.map(([kind]) => decimalsOf(each[kind] ?? each["adults"]!)));
  const total = kinds.reduce((sum, [kind, n]) => sum + n * Number(each[kind] ?? each["adults"]), 0);
  const all = kinds.reduce((sum, [, n]) => sum + n, 0);
  const money = (n: number): string => `${currency}${n.toFixed(decimals)}`;
  // As seen: the same mark when a leg starts elsewhere than the one before ended, and when the trip ends elsewhere than it began
  const isElsewhere = legs.length > 1 && legs.some((l, i) => l.to !== legs[(i + 1) % legs.length]!.from);
  const carriers = airlines.map((code) => ({ code, shortName: AIRLINES[code] ?? code }));
  return {
    id,
    passengerCount: all,
    displayTotal: money(total),
    ext: { price: money(average ?? Math.ceil(total / all)), pricePerMile: `${currency}0.12`, totalPrice: money(total) },
    pricings: kinds.map(([kind, n]) => ({ ext: { pax: { [kind]: n } }, displayPrice: money(Number(each[kind] ?? each["adults"])) })),
    itinerary: {
      carriers,
      singleCarrier: carriers[0],
      distance: { units: "MI", value: 12_000 },
      ext: { dominantCarrier: carriers[0], ...(isElsewhere && { warnings: { changeOfAirportTrip: true } }) },
      slices: legs.map((l) => {
        const flights = l.flights ?? ["BR62"];
        const stops = l.stops ?? (l.stops === null ? undefined : []);
        return {
          origin: { code: l.from, name: nameOf(l.from) },
          destination: { code: l.to, name: nameOf(l.to) },
          departure: `${l.leaves}+02:00`,
          arrival: `${l.arrives}+07:00`,
          flights,
          cabins: l.cabins ?? ["COACH"],
          segments: flights.map(() => ({ pricings: [{ paxCount: all }] })),
          duration: l.minutes ?? 615,
          ...(l.warnings && { ext: { warnings: { types: l.warnings, overnight: l.warnings.includes("OVERNIGHT") } } }),
          ...(stops?.length && { stops: stops.map((code) => ({ code, name: nameOf(code) })) }),
        };
      }),
    },
  };
}

/** Trips for whatever is asked, when a test doesn't give its own: the first are the cheapest. */
function tripsFor(slices: any[], count: number): FakeTrip[] {
  // Seen on 26 December 2026, with some cities: ±2 days on both legs of an open jaw gave none, and the exact dates did
  const isOpenJaw = slices.length === 2 && (slices[0].destinations[0] !== slices[1].origins[0] || slices[0].origins[0] !== slices[1].destinations[0]);
  if (isOpenJaw && slices.every((s) => s.dateModifier.minus === 2 && s.dateModifier.plus === 2)) return [];
  const airlines = Object.keys(AIRLINES).slice(0, 4);
  return Array.from({ length: count }, (_, i): FakeTrip => {
    const airline = airlines[Math.floor(i / 20) % 4]!;
    return {
      id: `sol-${i}`,
      airlines: [airline],
      each: { adults: `${400 + 50 * Math.floor(i / 20)}.10`, children: `${300 + 40 * Math.floor(i / 20)}.20` },
      legs: slices.map((s, leg) => {
        const { minus, plus } = s.dateModifier;
        // Not every mix of days, as for real
        const day = addDays(s.date, plus || minus ? ((Math.floor((i % 20) / 5 ** leg) + leg) % (minus + plus + 1)) - minus : 0);
        const from = airportFor(s.origins[0]);
        return { from, to: airportFor(s.destinations[0]), leaves: `${day}T${10 + leg}:${plus || minus ? "05" : 10 + (i % 20)}`, arrives: `${addDays(day, 1)}T06:15`, flights: [`${airline}${60 + leg}`] };
      }),
    };
  });
}

const BODY = new Set(["summarizers", "summarizerSet", "name", "inputs", "session", "solutionSet"]);
const INPUTS = new Set(["filter", "page", "sorts", "firstDayOfWeek", "sliceIndex", "pax", "slices", "cabin", "maxLegsRelativeToMin", "maxStopCount", "changeOfAirport", "checkAvailability", "currency", "salesCity", "startDate", "endDate", "layover", "solution"]);
const SLICE = new Set(["origins", "destinations", "date", "dateModifier", "isArrivalDate", "filter", "selected", "routeLanguage", "commandLine", "timeRanges"]);
const PAX = new Set(["adults", "children", "youth", "seniors", "infantsInSeat", "infantsInLap"]);
const CABINS = ["COACH", "PREMIUM-COACH", "BUSINESS", "FIRST"];
const EXTENSIONS = ["MAXSTOPS", "MAXDUR", "ALLIANCE", "-CODESHARE", "-REDEYES"];
/** What the page sends for its six windows */
const WINDOWS = ["00:00-8:00", "8:00-11:00", "11:00-14:00", "14:00-17:00", "17:00-21:00", "21:00-23:59"];

const invalid = (message: string, details: object[] = []): Said => ({ status: 400, body: { error: { code: 400, message, status: "INVALID_ARGUMENT", details } } });
const unknownIn = (known: Set<string>, value: object, at: string): Said | undefined => {
  const name = Object.keys(value).find((n) => !known.has(n));
  return name === undefined ? undefined : invalid(`Invalid JSON payload received. Unknown name "${name}" at '${at}': Cannot find field.`);
};
export const BAD_KEY = invalid("API key not valid. Please pass a valid API key.", [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }]);

export class FakeMatrix {
  /** Everything that came, also what a test answered itself */
  readonly heard: Heard[] = [];
  /** The same in short: "page", "script", "search", "calendar", "more", "details", "code VIE", "name Vienna" */
  readonly asked: string[] = [];
  /** The searches that somebody was still waiting for when they were given up */
  cut = 0;
  /** Searches: now, and at the most at one time */
  readonly under = { now: 0, most: 0 };
  /** And everything together */
  readonly out = { now: 0, most: 0 };

  key = KEY;
  script = "a".repeat(40);
  scriptText = (): string => `(function(){var a={},b={};a.people="${OTHER_KEYS[0]}";a.matrix="${this.key}";a.waa="${OTHER_KEYS[1]}";b.people="https://people-pa.example";b.matrix="https://${API_HOST}";})();`;
  /** How long a search takes */
  searchMs = 0;
  /** A search's trips. Without it there are `count` made-up ones */
  trips: FakeTrip[] | ((slices: any[]) => FakeTrip[] | undefined) | undefined;
  count = 3;
  /** What it says of how many there are, when that isn't what it gives */
  says: number | undefined;
  /** Prices of the calendar, by day */
  days: (day: string, i: number) => { price: string; nights?: number } | undefined = (_, i) => (i % 7 === 6 ? undefined : { price: `EUR${400 + ((i * 37) % 90)}.00`, nights: 14 + (i % 2) });
  /** What the details say it costs now, for each passenger of a kind */
  now: Record<string, number> | undefined;
  /** An answer in place of its own. Undefined: its own */
  instead: ((h: Heard) => Said | undefined | Promise<Said | undefined>) | undefined;
  /** Changes its own answer to a question for /v1/search or /v1/summarize, before it goes */
  change: ((body: any, h: Heard) => void) | undefined;
  private sets = new Map<string, { solutions: any[]; inputs: any }>();

  /** Forgets all searches, as it does after a time */
  forget = (): void => this.sets.clear();

  async answer(h: Heard): Promise<Said> {
    this.heard.push(h);
    this.asked.push(this.inShort(h));
    const one = Number(h.path === "/v1/search");
    this.under.most = Math.max(this.under.most, (this.under.now += one));
    this.out.most = Math.max(this.out.most, ++this.out.now);
    try {
      const said = (await this.instead?.(h)) ?? (await this.own(h));
      if (!this.change || !h.body) return said;
      const changed = structuredClone(said);
      this.change(changed.body, h);
      return changed;
    } finally {
      this.under.now -= one;
      this.out.now--;
    }
  }
  private inShort({ host, path, body }: Heard): string {
    if (host === PAGE_HOST) return "page";
    if (host === SCRIPT_HOST) return "script";
    const [, by, text] = /\/(locationCodes|partialNames)\/([^/?]*)/.exec(path) ?? [];
    if (by) return `${by === "locationCodes" ? "code" : "name"} ${decodeURIComponent(text!)}`;
    if (path === "/v1/search") return body?.["name"] === "calendar" ? "calendar" : "search";
    return body?.["summarizerSet"] === "viewDetails" ? "details" : "more";
  }

  private async own({ host, method, path, headers, body }: Heard): Promise<Said> {
    if (host === PAGE_HOST) return { status: 200, headers: { "content-type": "text/html" }, body: `<!doctype html><script src="//www.gstatic.com/alkali/${this.script}.js" nonce="n"></script>` };
    if (host === SCRIPT_HOST) return path === `/alkali/${this.script}.js` ? { status: 200, headers: { "content-type": "text/javascript" }, body: this.scriptText() } : { status: 404, body: "Not found" };
    if (host !== API_HOST) throw new Error(`Nobody lives at ${host}`);
    if (path.includes(this.key)) throw new Error("the key is in an address");
    if (headers["x-goog-api-key"] !== this.key) return BAD_KEY;
    if (method === "GET") return this.places(path);
    if (headers["content-type"] !== "application/json" || !body) return invalid("Invalid JSON payload received.");
    const { inputs, session, solutionSet } = body;
    const wrong =
      unknownIn(BODY, body, "") ?? unknownIn(INPUTS, inputs, "inputs") ?? unknownIn(PAX, inputs.pax, "inputs.pax") ?? inputs.slices.map((s: object, i: number) => unknownIn(SLICE, s, `inputs.slices[${i}]`)).find(Boolean);
    if (wrong) return wrong;
    if (!CABINS.includes(inputs.cabin)) return invalid(`Invalid value at 'inputs.cabin': "${inputs.cabin}"`);
    for (const { min, max } of inputs.slices.flatMap((s: any) => s.timeRanges ?? [])) if (!WINDOWS.includes(`${min}-${max}`)) return invalid("Invalid value at 'inputs.slices[0].timeRanges'");
    if (path === "/v1/search") return this.search(body);
    if (path !== "/v1/summarize") return { status: 404, body: "Not found" };
    const kept = this.sets.get(`${session} ${solutionSet}`);
    // Whatever goes wrong here is said with status 200
    if (!kept) return { status: 200, body: { error: { message: "Internal server error.", type: "internal" }, id: "x", session, solutionSet } };
    if (body["summarizerSet"] === "wholeTrip") return this.list(session, solutionSet, kept.solutions, inputs.page.size);
    const solution = kept.solutions.find((s) => `${solutionSet}/${s.id}` === inputs.solution);
    return solution ? { status: 200, body: { ...this.details(solution), id: "x", session, solutionSet, solutionCount: 1 } } : { status: 200, body: { error: { message: "Internal server error.", type: "internal" } } };
  }

  private places(path: string): Said {
    const { pathname, searchParams } = new URL(path, "https://x");
    const [, , , , by, text = "", more] = pathname.split("/");
    const wanted = decodeURIComponent(text);
    const headers = { "cache-control": "public, max-age=86400" };
    if (by === "locationCodes" && more === undefined) return { status: 200, headers, body: PLACES.find((p) => p.code === wanted.toUpperCase()) ?? {} };
    if (by !== "partialNames" || more !== "locations") return { status: 404, body: "Not found" };
    // The trap: as if nothing had been found
    if (!searchParams.has("pageSize")) return { status: 200, body: {} };
    const found = PLACES.filter((p) => p.displayName.toLowerCase().includes(wanted.toLowerCase())).slice(0, Number(searchParams.get("pageSize")));
    return { status: 200, headers, body: found.length ? { locations: found } : {} };
  }

  private async search({ name, inputs, summarizers }: any): Promise<Said> {
    await new Promise((done) => setTimeout(done, this.searchMs));
    const strange = inputs.slices.flatMap((s: any) => (s.commandLine ?? "").split(";")).map((c: string) => c.trim().split(" ")[0]).find((c: string) => c && !EXTENSIONS.includes(c));
    if (strange) return { status: 200, body: { error: { message: `QPX Warning.  Illegal COMMAND-LINE prefix: ${strange}`, type: "input" }, id: "x" } };
    const session = `session-${this.heard.length}`;
    const solutionSet = `set-${this.heard.length}`;
    if (name === "calendar") return { status: 200, body: { ...this.calendar(inputs, summarizers), id: "x", session, solutionSet, solutionCount: 5 } };
    const trips = (typeof this.trips === "function" ? this.trips(inputs.slices) : this.trips) ?? tripsFor(inputs.slices, this.count);
    // Rounded up, as seen
    const average = (s: any): number => Number(s.ext.price.slice(3));
    const solutions = trips.map((t, i) => solutionOf({ id: `sol-${i}`, ...t }, inputs.pax)).sort((a, b) => average(a) - average(b));
    this.sets.set(`${session} ${solutionSet}`, { solutions, inputs });
    return this.list(session, solutionSet, solutions, inputs.page.size);
  }
  private list(session: string, solutionSet: string, solutions: any[], size: number): Said {
    const [count, some] = [this.says ?? solutions.length, solutions.slice(0, size)];
    const solutionList = { pages: { count: Math.max(1, Math.ceil(count / size)), current: 1 }, solutionCount: count, ...(some.length && { solutions: some, minPrice: some[0].ext.price }) };
    return { status: 200, body: { id: "x", session, solutionSet, solutionCount: count, solutionList, ...(some.length && { currencyNotice: { ext: { price: some[0].ext.price } } }) } };
  }

  private calendar({ startDate, endDate, slices, layover }: any, summarizers: string[]): object {
    const isReturn = slices.length === 2;
    if (isReturn !== Boolean(layover) || !summarizers.includes(isReturn ? "calendar" : "calendarOneWay")) return { error: { message: "Internal server error.", type: "internal" } };
    const months = [];
    for (let first = `${startDate.slice(0, 7)}-01`; first <= endDate; first = `${addDays(first, 32).slice(0, 7)}-01`) {
      const start = addDays(first, -new Date(`${first}T00:00Z`).getUTCDay());
      const cell = (day: string) => {
        const i = Math.round((Date.parse(day) - Date.parse(startDate)) / 86_400_000);
        const disabled = day.slice(0, 7) !== first.slice(0, 7);
        // Days outside of what was asked look like days without a price
        const found = disabled || day < startDate || day > endDate ? undefined : this.days(day, i);
        return {
          date: Number(day.slice(8)),
          ...(disabled && { disabled }),
          solutionCount: found ? 12 : 0,
          ...(found && { minPrice: found.price, ...(isReturn && { tripDuration: { options: [{ minPrice: `${found.price.slice(0, 3)}9999.00`, tripLength: 99, solutionCount: 1 }, { minPrice: found.price, tripLength: found.nights, solutionCount: 1 }] } }) }),
        };
      };
      months.push({ year: Number(first.slice(0, 4)), month: Number(first.slice(5, 7)), weeks: Array.from({ length: 6 }, (_, w) => ({ days: Array.from({ length: 7 }, (_, d) => cell(addDays(start, w * 7 + d))) })) });
    }
    return { [isReturn ? "calendar" : "calendarOneWay"]: { months } };
  }

  private details({ id, itinerary, pricings, displayTotal, passengerCount }: any): object {
    const currency = displayTotal.slice(0, 3);
    const each = pricings.map(({ ext, displayPrice }: any) => {
      const [kind, n] = Object.entries(ext.pax)[0] as [string, number];
      return { kind, n, price: this.now?.[kind]?.toFixed(2) ?? displayPrice.slice(3) };
    });
    const total = `${currency}${each.reduce((sum: number, e: any) => sum + e.n * Number(e.price), 0).toFixed(displayTotal.split(".")[1]?.length ?? 0)}`;
    const at = (p: any) => ({ code: p.code, city: { name: nameOf(p.code) }, name: `${nameOf(p.code)} airport` });
    const slices = itinerary.slices.map((s: any) => {
      const stops = [s.origin, ...(s.stops ?? []), s.destination];
      return {
        origin: at(s.origin),
        destination: at(s.destination),
        departure: s.departure,
        arrival: s.arrival,
        stopCount: stops.length - 2,
        segments: s.flights.map((f: string, i: number) => ({
          carrier: { code: f.slice(0, 2), shortName: AIRLINES[f.slice(0, 2)] ?? f.slice(0, 2) },
          flight: { number: Number(f.slice(2)) },
          origin: at(stops[i]),
          destination: at(stops[i + 1]),
          departure: s.departure,
          arrival: s.arrival,
          duration: s.duration,
          bookingInfos: each.map(() => ({ bookingCode: "V", cabin: "COACH" })),
          legs: [{ aircraft: { shortName: "Boeing 777" }, origin: at(stops[i]), destination: at(stops[i + 1]), departure: s.departure, arrival: s.arrival, duration: s.duration, services: [] }],
          ...(i < s.flights.length - 1 && { connection: { duration: 95 } }),
          ...(f.startsWith("OS") && { codeshare: true, operationalFlight: { number: 7, carrier: { code: "BR", shortName: "EVA Air" } }, ext: { operationalDisclosure: "OPERATED BY EVA AIR" } }),
        })),
      };
    });
    const tax = (code: string, name: string, amount: string) => ({ code, tax: { key: code, name }, totalDisplayPrice: `${currency}${amount}` });
    return {
      bookingDetails: {
        id,
        passengerCount,
        displayTotal: total,
        ext: { totalPrice: total },
        itinerary: { distance: { units: "MI", value: 12_000 }, slices },
        pricings: each.map((e: any) => ({ ext: { pax: { [e.kind]: e.n }, totalPrice: `${currency}${e.price}` }, displayPrice: `${currency}${e.price}` })),
        tickets: [
          {
            displayPrice: total,
            pricings: each.map((e: any) => ({
              displayPrice: `${currency}${e.price}`,
              ext: { pax: { [e.kind]: e.n }, totalPrice: `${currency}${e.price}`, taxTotals: [tax("ZY", "Austrian Security Charge", "9.10"), tax("YQ", "Carrier-imposed surcharge", "120.00"), tax("AT", "Austrian Passenger Service Charge", "21.55"), tax("TS", "Thai Passenger Service Charge", "19.05"), tax("G8", "Thai International Arrival Fee", "0.95"), tax("E7", "Thai Advance Passenger Fee", "0.90")] },
              fareCalculations: [{ lines: ["VIE BR BKK 180.00VLXAT NUC180.00END"] }],
              fares: [{ code: e.kind === "children" ? "VLXAT/CH25" : "VLXAT", carrier: "BR", originCity: "VIE", destinationCity: "BKK", tag: "ONE-WAY", key: "k", ptcs: ["ADT"], bookingInfos: [], displayAdjustedPrice: `${currency}100.00` }],
              notes: ["This ticket is non-refundable.", "Changes to this ticket will incur a penalty fee."],
            })),
          },
        ],
      },
    };
  }

  // In this process, in place of fetch

  readonly fetch = async (what: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(what instanceof Request ? what.url : what);
    const { signal } = init;
    let isOver = false;
    const given = new Promise<never>((_, reject) => signal?.addEventListener("abort", () => (isOver || this.cut++, reject(new DOMException("aborted", "AbortError")))));
    given.catch(() => undefined);
    const heard: Heard = { host: url.host, method: init.method ?? "GET", path: url.pathname + url.search, headers: Object.fromEntries(new Headers(init.headers)), body: typeof init.body === "string" ? JSON.parse(init.body) : undefined };
    const { status, headers, body, breaks } = await Promise.race([this.answer(heard), given]);
    isOver = true;
    const elsewhere = status >= 300 && status < 400 && init.redirect !== "manual" && headers?.["location"];
    if (elsewhere) return this.fetch(new URL(elsewhere, url), init);
    const text = textOf(body);
    if (!breaks) return new Response(text, { status, headers });
    let isFirst = true;
    return new Response(
      new ReadableStream({
        pull(stream) {
          if (!isFirst) return stream.error(new TypeError("terminated"));
          isFirst = false;
          stream.enqueue(new TextEncoder().encode(text.slice(0, text.length / 2)));
        },
      }),
      { status, headers },
    );
  };

  // For other processes

  private server: Server | undefined;
  url = "";
  async start(): Promise<this> {
    this.server = createServer(this.handle).listen(0, "127.0.0.1");
    await new Promise((done) => this.server!.once("listening", done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  stop(): void {
    this.server?.closeAllConnections();
    this.server?.close();
  }
  /** The name it was meant for: `X-Meant-For` from offline.mjs, `Host` from the Worker */
  readonly handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const { "x-meant-for": meant, ...headers } = Object.fromEntries(Object.entries(req.headers).map(([name, value]) => [name, String(value)]));
    res.once("close", () => res.writableFinished || this.cut++);
    const said = await this.answer({ host: meant ?? headers["host"]!, method: req.method!, path: new URL(req.url!, "http://x").pathname + new URL(req.url!, "http://x").search, headers, body: text ? JSON.parse(text) : undefined });
    if (res.destroyed) return;
    const body = textOf(said.body);
    res.writeHead(said.status, { "content-type": "application/json", ...said.headers, ...(said.breaks && { "content-length": String(body.length) }) });
    if (said.breaks) res.write(body.slice(0, body.length / 2), () => res.destroy());
    else res.end(body);
  };
}
const textOf = (body: unknown): string => (typeof body === "string" ? body : body === undefined ? "" : JSON.stringify(body));
