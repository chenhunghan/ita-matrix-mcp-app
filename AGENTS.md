# Instructions for agents

An MCP server that says what a flight costs, also a trip with several legs, for all passengers. It asks Matrix, Google's public fare search, without its page. It runs on the person's own computer, or in their own Cloudflare account, with the same tools and answers. It only reads. Keep it small. Ask the maintainer before changing a rule.

People spend real money after its answers. A wrong word here costs more than a missing feature.

## Never

- Tell 0 trips, a failure or a part of an answer as "no flights". They're three different things: "0 trips: Matrix gave none", an error that ends with "That says nothing about flights or prices", and "NOT ALL".
- Leave out for whom a price is. `displayTotal` is for everybody, `pricings[].displayPrice` for one passenger of a kind, `ext.price` and all prices of a calendar are an average for one, rounded up. Only a calendar shows an average, and says so.
- Repeat how long something takes from when it happened. A failure is kept as a reason and an end (`Pause` in `src/tell.ts`), and put into words when it's told.
- Count a trip as hidden by a filter when it isn't known whether it fits.
- Hide that a search was wide, or that ±days leave out many trips. What limits an answer comes before its trips.
- Compare days by Matrix's own ±days, or tell a day without an answer as "no flights" or "no saving". Each day is a search of its own, and what isn't known is said ("Days either way" in `docs/matrix.md`).
- Say "11, 12 or 14 May" of the trips found, when they have several legs. Dates belong together as sets: a mix may not exist.
- Start a second search for the same question while one is under way, or repeat one by itself.
- Let the key get into an answer, an error, a log, a file on a computer, an address or this repository. In tests it's made of one letter. Only the one named `matrix` in the page's script is ever used: the others belong to other services.
- Make, borrow or imitate the bot check's answer, send `bgProgramResponse` or `internalUser`, pass for a browser, or send `Origin`, `Referer` or a cookie. When Google asks for the check, that's said, and nothing is asked for a day.
- Take another way after a refusal, or ask more often than `src/matrix/ask.ts` lets.
- Convert a flight's time. It's the clock at its airport, with its own date.
- Put a real person's trip into code, tests, documents or commits. Examples are invented.
- Contact Google from a test. By hand: few searches, one at a time, invented trips, and stop at the first refusal.
- Forbid an assistant to use the tools by itself, in a routine or in a summary. They're told to be proactive. The server itself has no schedule, and does nothing that nobody asked for.
- Use Matrix's or Google's logo or look, or leave out that this is unofficial.
- Tell anyone to run `npx ita-matrix-mcp-app`: the name on npm isn't ours.

## How it's built

Shared by both versions:

- `src/question.ts`: what can be asked, in one form, however it was asked. Two questions that mean the same are the same text: that's how a second one joins the first.
- `src/searches.ts`: searches that go on by themselves. Assistants give up after about a minute, and a search can take as long, so it belongs to nobody's call. It stands in a line in the storage, the first one asks, and whoever wants the answer waits 50 seconds for it or comes back with its id. On Cloudflare the object also hands the work to `ctx.waitUntil`. Everything there that reads and then writes is one step of the storage. A search whose program ended, or whose time is over, is told as cut off. Several searches of one question enter the line in one step, all or none, and `together` keeps which they are. `verify/searches.tla.ts` is a model of it: change both together.
- `src/days.ts`: the days of one leg side by side: which are known, the cheapest, and whether it could go on. ±days on two legs are refused, because that would be 25 searches; a link with them is asked as Matrix's page would.
- `src/matrix/ask.ts`: the only way to Google: the key, limits, pauses, and what an answer that isn't one means. It's counted right before it's sent. Searches have their line, and everything small (places, details, more trips, the key) takes turns beside it, so at most two requests are out. Nobody waits for a turn past the time of their answer. A filter by city can want many small questions, so it may use only 80 of the 120 an hour. After 403, 429, a bot check, or silence to a small question everything rests. After an unknown field only that kind of question does. `send.ts` sends, `key.ts` finds the key.
- `src/matrix/search.ts`, `details.ts`, `calendar.ts`, `places.ts`: what's asked, and a reader that throws at what it can't use. A row that isn't understood is counted and told. `link.ts`: links to Matrix's page, there and back. What was seen of each: `docs/matrix.md`.
- `src/trips.ts`: sorting, groups of the same flights on other dates, and which cities no trip uses.
- `src/answers.ts`: what the tools say. `src/server.ts`: the tools and the instructions for assistants. Empty inputs are the same as none, and an unknown field is refused by its name.
- `src/kept.ts`: what's remembered: values by name, each until its time, in SQLite. Synchronous, so nothing comes between reading and writing. A name that shows a place or a question goes through `named()`.

On a computer, `src/local`: `index.ts` is the command, one process for each assistant. They share a folder (`files.ts`), and with it the line, the counts and the pauses. Each process has a name with its number, so that the others see when it has ended. A lock lets one process at a time ask something small.

On Cloudflare, `src/worker`:

- `index.ts`: OAuth, limits, and which page. It passes an assistant's request on to one Durable Object, `object.ts`, which does everything else, and sends the requests to Matrix itself: the Worker's own handler ends 30 seconds after an assistant has gone. So there's no `placement`, which wouldn't apply to an object.
- `vault.ts`: wrong PINs and disconnected assistants. `keys.ts`: sealing and signing.
- `words.ts`: every text on the pages, in English and Finnish. `muse.ts`: the guide for Muse. It names no tool: the server gives the list.
- `wrangler.jsonc`: people's copies get resource ids written into it. Never rename a binding, the class or the objects "owner" and "keyring", and only add migrations.
- `docs/update-ita-matrix-mcp-app.yml` is the update workflow for people's copies, which don't get `.github/`. The one in `.github/workflows` is the same file. A copy's workflow can't update itself, so its logic is in `scripts/merge-wrangler.mjs`.
- No script named `build`: Cloudflare would run it before each deploy.

## Work

- `npm run check`, `npm run lint`, `npm test`, `npm run build:local`, `npm run build:check` (the Worker's bundle and its size), `npm run verify` (the model; its checker isn't in package.json, because people's copies would install it with each deploy). `npx playwright install chromium` once.
- `PAGES_OUT=file` saves the pages that the tests see.
- Whatever a tool says must be the same in both versions: `test/worker/assistants.test.ts` asks both.
- Answers are short: a search and details under 3,500 characters, more of a search and a calendar under 2,500, and never over 6,000: `whole()` in `text.ts` cuts the longest lines and says so.
- `test/emulator/matrix.ts` is as strict as Matrix was seen to be: an unknown field is an error, and a search by name without `pageSize` is empty. When Matrix changes, change it first.
- Tests stay on this computer (`test/support/offline.mjs` for Node.js, `--host-resolver-rules` for the browser). Most move the clock themselves, the others wait for a result and not for a time.
- Each rule has a test that fails without it.
- Pages: one question, few words, English and Finnish, WCAG 2.2 AA.
- A pressed button says that its answer is on its way (`BUSY_SCRIPT` in `src/worker/html.ts`, on every page with a form). Every form must work without the script.
- Exact versions in package.json, the newest MCP SDK, few packages.
- There's no `server.json` yet, the entry in the official MCP registry: it comes once this has worked on a real server, with the job that sends it.
- Comments only for a why that isn't obvious. Conventional commits: release-please makes the releases from them.
