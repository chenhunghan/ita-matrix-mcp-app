# Matrix

What's known of the service behind [Matrix](https://matrix.itasoftware.com/), and how. **Seen**: it was done, on 26 December 2026, with invented trips. **Read**: it stands in the script of Matrix's page, and wasn't tried. **Unknown** is said as such. Nothing of this is documented by Google, and it can change any day.

Seen in all: 23 searches in one day, one at a time, 21 from a computer, one from Cloudflare and one on the page itself, no refusal, limit or captcha. Eight of them were made by this program's own code, under a generic name. Its own `User-Agent` hasn't been sent to Google yet.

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
- **Width makes it wrong.** A search with six cities for a leg missed a trip that cost half of what it gave, though the same city and days were in it. Others with ±2 days gave 0 trips where a narrower one gave 40. ±2 on one city missed cheaper trips too. "Wide" here is over 3 pairs of cities on a leg, or over one with ±days: a first guess.
- 0 trips: `solutionList.solutionCount` is 0 and `solutions` isn't there. A nonstop flight that doesn't exist took 36 seconds to give that.
- The first answer has 25 trips, and `summarize` gives up to 500 in one more.
- **With an arrival date, `timeRanges` are the arrival's too.** New York to London, arriving on a day, before 8: all nine trips landed between 05:50 and 07:40, and had left between 17:35 and 19:25 the evening before.
- `duration` is in minutes, checked against the times and time zones. Times are local, and the difference to UTC behind them isn't used.
- Warnings seen: `TIGHT_CONNECTION`, `RISKY_CONNECTION`, `CHANGE_OF_TERMINAL`, `LONG_LAYOVER`, `OVERNIGHT`, `NON_PREFERRED_CABIN`. Read: `CHANGE_OF_AIRPORT_SLICE`, `PROP_PLANE`, `SMALL_PROP_PLANE`. Any other is told in its own words.
- An airport that isn't in the question belongs to a city by its `cityCode`: YYZ to YTO. Railway stations have the type `rail`.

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

- **On Cloudflare, whether a search goes on when the assistant has left.** By Cloudflare's documentation, an object with a request under way isn't ended for up to 15 minutes. With Cloudflare's software on a computer it goes on, also a search that's still in line. The object hands the work to `ctx.waitUntil` too. To try once it's deployed: ask, close the assistant after 10 seconds, and fetch the answer two minutes later. If it doesn't, the object's alarm has to start the search.
- How long Muse waits for an answer. `PATIENCE` in `src/answers.ts` is 50 seconds. Seen on Cloudflare, 26 December 2026: a search asked from Muse was answered whole in the first call, after about 18 seconds. A longer one wasn't tried.
- How many searches Google allows, and what it says then. The limits here are a guess.
- An ended session or key as Matrix really answers it.
- Whether prices match an airline's.
- A trip that crosses the date line eastwards can arrive on the day before. Its next leg would then have an earlier date than the one before, and the server refuses that as a wrong order.

## Decided on the way

- **On a computer the key isn't written down.** Each start of the program looks for it again, two light requests.
- **Everything deleted while a search is under way:** its answer is dropped. A new search can then run beside it, for the rest of its minute.
- **Not done:** fare rules (the service gave an error), a fallback that asks again in another way, a history of prices, and the protocol's experimental tasks, which few assistants have.
