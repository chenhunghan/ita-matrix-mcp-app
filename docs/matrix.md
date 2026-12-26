# Matrix

What's known of the service behind [Matrix](https://matrix.itasoftware.com/), and how. **Seen**: it was done, on 26 December 2026, with invented trips. **Read**: it stands in the script of Matrix's page, and wasn't tried. **Unknown** is said as such. Nothing of this is documented by Google, and it can change any day.

Seen in all: 38 searches in one day, one at a time, 29 from a computer, eight from Cloudflare and one on the page itself, no refusal, limit or captcha. 16 of those from a computer were made by this program's own code, under a generic name. Those from Cloudflare had its own `User-Agent`.

## The key

Seen. `https://matrix.itasoftware.com/` (7 KB) names a script `//www.gstatic.com/alkali/<40 hex>.js` (2.1 MB). In it stand tables by the name of a program, for keys and for hosts: `.matrix="AIza…"` and `.matrix="https://alkalimatrix-pa.googleapis.com"`. The other keys there belong to other services and are never tried. How long a key lasts isn't known. How a wrong one is refused is from Google's other services: status 400 with `API_KEY_INVALID`.

## Requests

Seen. Plain JSON to `https://alkalimatrix-pa.googleapis.com`, with the key in `X-Goog-Api-Key`. No `Origin`, `Referer`, cookie or browser's name is needed.

| What | How |
| --- | --- |
| Places by name | `GET /v1/locationTypes/CITIES_AND_AIRPORTS/partialNames/<name>/locations?pageSize=10`. **Without `pageSize` it's `{}`,** the same as for nothing found. English names only, and an accent can be enough to find nothing |
| A place by code | `GET /v1/locationTypes/airportOrMultiAirportCity/locationCodes/<code>`. `{}` when there's none |
| A search, a calendar | `POST /v1/search` |
| More trips, details | `POST /v1/summarize`, with `session` and `solutionSet` of the search |

- An unknown field is status 400, `Unknown name "…"`. The server then asks nothing of that kind for an hour.
- **Status 200 can hold an `error`.** `type: "input"` is about the question: an extension code that doesn't exist gave `QPX Warning. Illegal COMMAND-LINE prefix: FOO`. `type: "internal"` came for things that weren't there.
- The page also sends `bgProgramResponse`, the answer of a bot check, with each search. It wasn't asked of this program. What a refusal for that would look like isn't known: words that point to it are looked for in every failure.

## A search

- Seen: one to three legs, lists of cities, ±1 and ±2 days, 2 adults with children, a senior, an infant on a lap, business class, an arrival date, times of departure, a currency, routing and extension codes. Read: youths, infants with a seat, a city of sale, four to six legs.
- It takes 18 to 55 seconds. It seems to stop by itself at about 45: a reading of the times.
- **Width makes it wrong.** A search with six cities for a leg missed a trip that cost half of what it gave, though the same city and days were in it. For ±days see below. "Wide" here is over 3 pairs of cities on a leg, or over one with ±days: a first guess.
- 0 trips: `solutionList.solutionCount` is 0 and `solutions` isn't there. A nonstop flight that doesn't exist took 36 seconds to give that.
- The first answer has 25 trips, and `summarize` gives up to 500 in one more.
- **With an arrival date, `timeRanges` are the arrival's too.** New York to London, arriving on a day, before 8: all nine trips landed between 05:50 and 07:40, and had left between 17:35 and 19:25 the evening before.
- **`changeOfAirportTrip` marks two things.** Most trips that had it started a leg at another airport than the one before ended. Some only ended elsewhere than they began. It comes also when that was asked for. So this server compares the airports with the question itself, and speaks only of a change that the question left open.
- `duration` is in minutes, checked against the times and time zones. Times are local, and the difference to UTC behind them isn't used.
- Warnings seen: `TIGHT_CONNECTION`, `RISKY_CONNECTION`, `CHANGE_OF_TERMINAL`, `LONG_LAYOVER`, `OVERNIGHT`, `NON_PREFERRED_CABIN`. Read: `CHANGE_OF_AIRPORT_SLICE`, `PROP_PLANE`, `SMALL_PROP_PLANE`. Any other is told in its own words.
- An airport that isn't in the question belongs to a city by its `cityCode`: YYZ to YTO. Railway stations have the type `rail`.

### Days either way

Seen, for trips of two legs that start again from another city (an open jaw), one city for each leg, 2 adults and 2 children. "Price" is the cheapest one against that of the exact dates.

| Trip | Days | Trips | Price | Seconds |
| --- | --- | --- | --- | --- |
| A | exact | 12 | 1 | 43 |
| A | ±2 on both legs | 4 | 1.16, and 1.47 for the very dates that cost 1 when asked exactly | 41 |
| B | ±2 on both legs | 12, on 11 sets of dates | not compared | 33 |
| C | exact | 7 | 1 | 43 |
| C | ±2 on both legs | **0** | | 43 |
| C | ±1 on both legs | 6, on 6 of 9 sets | 1 | 41 |
| C | ±2 on the first leg | 2, on 2 of 5 days, not the day itself | **4.2** | 23 |
| C | ±2 on the second leg | 5, on all 5 days | 1 | 54 |

- **No rule was found by which days work.** C did well with days on the second leg and badly with days on the first. Days on the last leg only have also given 0 trips, after 18 seconds, where the exact dates had some: so the end after about 45 seconds isn't the whole reason. Trips of three legs that end where they began gave 40, 280 and 360 with ±2 on each leg, and 0 with six cities for a leg.
- **Exact dates gave trips each time here.** Also where ±2 on a leg had given 0: each of the days, asked exactly, had trips, and some were cheaper than the first date. So the server asks each day of a leg by itself, also of the first leg, and doesn't try Matrix's own days before. That's up to 5 searches, 18 to 55 seconds each: two to four minutes, with the day asked for first.
- One leg at a time: two with ±2 would be 25 searches. Leg by leg it's nine, and 13 for three legs, within the 20 of an hour. That finds the best day of each leg with the others on their dates, and can miss a pair of days that's only cheap together. Matrix's own days are used only for a copied link that has them on several legs.
- Read: the page makes every leg with the same function, and offers the same days for each: this day, a day before, a day after, ±1, ±2. This server sends the same `dateModifier`, as its requests above show.
- Not tried: a day only before or only after, and days on one leg of a trip of two legs there and back.

### Prices

Seen, and each was calculated again.

| Field | For whom |
| --- | --- |
| `displayTotal`, `ext.totalPrice` | Everybody together |
| `pricings[].displayPrice` | One passenger of that kind. A kind can hold two: `{adults: 1, seniors: 1}` |
| `ext.price`, `minPrice` everywhere | An average for one, **rounded up** |

A price for each kind is shown only when all of them add up to the total. Without a currency in the question, prices are in that of the first origin.

## Details

Seen. For one of each kind of passenger: price, fares, fare calculation, taxes and notes. `operationalFlight` and `operationalDisclosure` say who really flies. A session worked for 23 minutes at least. How an old one fails isn't known: any error is told as "Matrix no longer has this search, or couldn't give this trip's details".

## A calendar

Seen: one way and there and back. The lowest price for each day of departure in a month, for an average passenger. It was checked: a day's 579 kroner were 58.40 dollars for one of three passengers, on the same flight. Days of the month that weren't asked for look like days without a price. A day that was asked for was never left out; if one is, that's told. The page has it for one way and round trips only.

## Links

`https://matrix.itasoftware.com/search?search=` with base64 of JSON, the form that `src/matrix/link.ts` writes. Seen: one with several legs filled in the whole page. Read: `one-way` for one leg, `round-trip`, and the numbers of the six times of day. A field that this server doesn't know is named in the answer, and the search is made without it.

## What isn't known

- **On Cloudflare, whether a search goes on when the assistant breaks off in the middle of a call.** Seen: it goes on after a call that ended by itself with "still searching". By Cloudflare's documentation, an object with a request under way isn't ended for up to 15 minutes. With Cloudflare's software on a computer it goes on, also a search that's still in line. The object hands the work to `ctx.waitUntil` too. To try: ask, close the assistant after 10 seconds, and fetch the answer two minutes later. If it doesn't, the object's alarm has to start the search.
- How long Muse waits for an answer. `PATIENCE` in `src/answers.ts` is 50 seconds. Seen on Cloudflare, 26 December 2026: it waited 52 seconds and got "still searching", and the next call, about 10 seconds later, had the answer. So it waits 52 at least.
- How many searches Google allows, and what it says then. The limits here are a guess.
- An ended session or key as Matrix really answers it.
- Whether prices match an airline's.
- A trip that crosses the date line eastwards can arrive on the day before. Its next leg would then have an earlier date than the one before, and the server refuses that as a wrong order.

## Decided on the way

- **On a computer the key isn't written down.** Each start of the program looks for it again, two light requests.
- **Everything deleted while a search is under way:** its answer is dropped. A new search can then run beside it, for the rest of its minute.
- **Not done:** fare rules (the service gave an error), a fallback that asks again in another way, a history of prices, and the protocol's experimental tasks, which few assistants have.
