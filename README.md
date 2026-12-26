# ita-matrix-mcp-app: flight fares for your whole trip

Ask Claude, ChatGPT, Muse or another AI assistant what a trip costs, also one with several legs, for the whole family. For example:

- What does Vienna to Bangkok, on to Manila and back cost for two adults and two children in May?
- Is it cheaper two days earlier, or through Singapore?
- Which days in October are the cheapest from Lisbon to Tokyo and back after two weeks?
- Look at this trip every morning, and tell me when the price moves by 5 %.

Suomeksi: kysy tekoälyavustajalta, mitä lentomatka maksaa koko perheelle, myös monen lennon matka, ja olisiko se halvempi toisena päivänä tai toisen kaupungin kautta. Voit kysyä suomeksi. Epävirallinen: Google tai ITA Software eivät ole tehneet, hyväksyneet tai tukeneet tätä.

> **Unofficial.** Not made, approved or supported by Google or ITA Software. It asks [Matrix](https://matrix.itasoftware.com/), their public fare search, by the way that Matrix's own page uses.

> **It can stop working any day.** Matrix's page sends the answer of a bot check with each search. In December 2026 Google didn't ask this program for one. If it does one day, this ends: the program never makes, borrows or imitates that answer, and never passes for a browser.

## Good to know

- **It only looks.** Nothing can be booked or paid. Matrix sells nothing, and its prices are for research: check with the airline before you pay.
- **Matrix doesn't look at everything.** It stops after about 45 seconds. A narrow question, with one or two cities for a leg and exact dates, gives better prices. A wide one can give prices that are far too high, and the answer then says so.
- **"0 trips" isn't "no flights".** It only means that Matrix gave none this time. A failure is something else again, and is told as one.
- **To find the cheapest day, ask for the days around the date of one leg.** The server searches each day by itself, at most five, and sets their prices side by side. That takes a few minutes, and the first prices come within one. Then ask the same for the next leg. Matrix's own ±1 or ±2 days miss cheaper trips, and can give none at all where exact dates have some.
- **"Not known" for a day** means just that: there can still be flights, also cheaper ones.
- **Each price says for whom it is:** for everybody together, or for one passenger of a kind.
- **A search takes up to a minute.** Your assistant may say that it's still searching. The search goes on by itself, and the assistant can fetch the answer a little later.

An answer looks like this (the trip and prices are invented):

> Search k7m2x, made 26 December 2026, 15:43 UTC. Economy, 2 adults and 2 children, prices for all 4 together.
> VIE Vienna, Austria → BKK Bangkok, Thailand, Wed 12 May 2027 · BKK → VIE, Thu 10 June 2027
> 40 trips, in 9 groups with the same price and flights. The cheapest costs EUR 2400.60 for all 4 (each adult EUR 650.10, each child EUR 550.20).

You can also copy the address of Matrix's page after a search there, and give it to your assistant. The first answer of a search has a link that opens the same search on Matrix, unless the link would be too long. Sorted and filtered lists, details and calendars have none.

## Two ways to run it

Both do the same, and are free.

| | [On Cloudflare](#on-cloudflare) | [On your own computer](#on-your-own-computer) |
| --- | --- | --- |
| Works with | any assistant, also on your phone and the web | assistants on that computer |
| Works while | always | the computer is on |
| You need | a Cloudflare and a GitHub account | [Node.js](https://nodejs.org) 22.19 or newer |

It's for one person, with their own copy. Don't use it for a shared or commercial service.

## On Cloudflare

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a free [GitHub](https://github.com/signup) account. Cloudflare puts your own copy of this program on GitHub, and runs your server from it.

**This way is new.** It has answered a real search on Cloudflare, asked from Muse (26 December 2026). A search there goes on when it takes longer than the assistant's call. What isn't known: whether it also does when the assistant breaks off in the middle of a call.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/ita-matrix-mcp-app)

1. Press **Deploy to Cloudflare**, log in, and connect GitHub when it asks. Tick **Create private Git repository**.
2. Enter **OWNER_PIN**: a new PIN that only you know, at least 6 characters. Leave everything else as it is, and press **Deploy**.
3. Open your server's address, `https://ita-matrix-mcp-app.<you>.workers.dev`. It shows how to add it to your assistant.
4. On the same page, open **Settings**, then **Updates**, and follow the steps.

Never type your PIN into a chat: your server asks for it on its own page.

### Updates

Your copy looks for a new version every day, and Cloudflare then updates your server. Your PIN and assistants stay. To update at once: your copy on GitHub, then *Actions* → **Update ita-matrix-mcp-app** → *Run workflow*.

Whoever controls this repository can then change what your server does. Turn updates on only if you trust that. Without them your server stays as it is, also when Matrix changes and it stops working.

### Removing it

1. In Cloudflare, open the Worker's **Bindings**, and note the name of the KV namespace behind `OAUTH_KV`. It holds which assistants are connected.
2. Delete the Worker, and then that namespace, under **Storage & databases → KV**: it isn't deleted with the Worker.
3. Delete your copy on GitHub.

## On your own computer

For assistants that run on that computer, such as Claude Code and Claude Desktop. It isn't on npm, so you build it yourself, with [Git](https://git-scm.com) and Node.js:

```sh
git clone https://github.com/chenhunghan/ita-matrix-mcp-app.git
cd ita-matrix-mcp-app
npm ci && npm run build:local
```

For Claude Code, then run this in the same folder:

```sh
claude mcp add --scope user fares -- node "$PWD/dist/index.js"
```

For another assistant, add a local (stdio) MCP server there, with the command `node` and the full path of `dist/index.js`.

A search that's under way ends when you close the assistant that asked it.

**To update,** run `git pull && npm ci && npm run build:local` in the folder, and restart your assistant.

**To delete it,** run `node dist/index.js reset` in the folder, which deletes what it kept. Then remove the server from your assistant, and delete the folder.

## Who learns what

- **Google learns the trip:** from where, to where and when, how many adults, children and so on, and this program's name. It doesn't learn from this program who you are. It sees where the request comes from, and on Cloudflare also your server's domain, such as `<you>.workers.dev`.
- **The server forgets.** A search and its trips are kept for 2 hours, on Cloudflare encrypted. There's no log and no history of prices: your assistant remembers the last one.
- **The server does nothing by itself.** It asks only when your assistant does, and that can be a routine you've set up. One exact search a day for each trip is enough, because fares change about daily. The server asks for at most 20 searches an hour and 60 a day. Each day of a comparison is one of them.
- **The company behind your assistant sees everything** you ask and the answers.

Details: [SECURITY.md](SECURITY.md).

## When something is wrong

- **"Still searching"**: that's normal. Ask your assistant to fetch the answer.
- **"0 trips"**: the answer says what to ask next, such as one city for each leg. It also names what limited the search, such as at most one more stop than needed.
- **"NOT ALL"**: a part of Matrix's answer is missing, and the text says which.
- **"Nothing more is asked for …"**: Matrix refused or didn't answer, and the server waits before it asks again. Matrix's own page may still work.
- **"This search was cut off"**: the program ended or was updated in the middle of it. Search again.
- **A price is much higher than elsewhere**: ask for one city and exact dates.
- **You forgot your PIN**: in Cloudflare, open your Worker, then *Settings* → *Variables and Secrets*, and change `OWNER_PIN`.

## Google's terms

**Google offers no interface for this.** Its [terms for developers](https://developers.google.com/terms) say: "You will only access (or attempt to access) an API by the means described in the documentation of that API." There's no documentation of this one. Whether those terms cover it isn't clear. If they do, this program breaks them. Its [general terms](https://policies.google.com/terms) speak of automated access against a page's machine-readable instructions, and Matrix's page has none.

Whether that's right for you is your decision, also for routines. The program says who it is, asks for one search at a time, and respects each refusal.

## Development

```sh
npm ci
npx playwright install chromium
npm run check && npm run lint && npm test
npm run dev                    # the Worker on this computer; put OWNER_PIN in .dev.vars first
```

The tests never reach Google: [test/emulator](test/emulator) imitates Matrix, with invented trips and prices. [AGENTS.md](AGENTS.md) says how the program is built, and [docs/matrix.md](docs/matrix.md) what was seen of Matrix and what isn't known.

## Licence

The program: [MIT](LICENSE). ITA Software and Google are trademarks of Google LLC. The name of this project says what it asks, not who made it.
