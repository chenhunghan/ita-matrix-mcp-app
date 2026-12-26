# Security

What this program protects, and what it can't, on [your own computer](#on-your-own-computer) and [on Cloudflare](#on-cloudflare).

## Reporting a problem

Use **Report a vulnerability** on this repository's *Security* tab, not a public issue. Say what you found, how to repeat it, and the version. Never include a PIN, or a trip that you plan.

Problems at Cloudflare, GitHub, an assistant or Google belong with them.

## What you ask about

A trip says where a family will be, when, and with how many children. So:

- **No tool takes a name, an address or an age.** Only how many passengers there are of each kind.
- **There's no log and no telemetry.**
- **A search and its trips are kept for 2 hours.** On Cloudflare they're encrypted, and their names in the storage say nothing about them. On your computer they can be read by you only.
- **Your assistant keeps what it was told,** in its chat history and by its company's rules. This program has no say in that.

## Who learns what

| Who | When | What |
| --- | --- | --- |
| Matrix's page and its script (`matrix.itasoftware.com`, `www.gstatic.com`) | Once a day at most on Cloudflare, once for each start on a computer | That this program is used |
| Matrix (`alkalimatrix-pa.googleapis.com`) | Each search, calendar, details of a trip, and each city or airport that isn't known yet | The trip as it was asked: cities, days, times, passengers by kind, cabin, currency |

All of them are Google's. They also see this program's name and version, and where the request comes from: your own internet address from your computer, or one of Cloudflare's. Cloudflare adds a header, `CF-Worker`, with the domain your server is on, such as `<you>.workers.dev`. That name is one you chose, so don't choose your own name if you mind.

It only reads, and only when an assistant asks, which can be in a routine. One search at a time goes out, and beside it at most one small question. In an hour that's at most 20 searches and 120 small questions, and in a day 60 searches. When Matrix refuses, nothing is asked for an hour (403) or 15 minutes (429), or for as long as it says, up to a day. When it asks for its bot check, nothing is asked for a day.

A link to Matrix that you give is only read, never opened.

## The key

Matrix's own page uses a key that stands in its script, where anybody can read it. This program reads it there, as the page does. It takes only the one named for Matrix, and sends it only to Matrix, in a header. It's in no answer, error, log or address. On Cloudflare it's kept encrypted for a day. On your computer it's in memory only.

It's no secret of yours: no account and no payment is behind it.

## What's kept

| What | Until |
| --- | --- |
| A search and its trips | 2 hours |
| Cities and airports that were looked up, and on Cloudflare the key | A day |
| When Matrix was asked, and until when it's left alone | A day |
| On Cloudflare: wrong PINs and new connections, with a mark of the internet address they came from, and which assistants you disconnected | A day, and 61 days for the last |

What has ended isn't used any more. It's deleted when something new is written, so on a server that nobody asks anything it stays longer.

## On your own computer

Everything is in `~/.ita-matrix-mcp-app` (another folder with `ITA_MATRIX_MCP_APP_DIR`), mode 700, files mode 600: `data.sqlite`, and an empty `ask.lock`. Nothing in it is encrypted.

The program has no address of its own: only the assistant that started it can talk to it.

## On Cloudflare

**Who gets in.** Your PIN is asked for before an assistant is connected, and before the settings. After 5 wrong ones an address waits 15 minutes. After 50 in a day, from anywhere, no PIN works until some have aged out or you change it; connected assistants go on. A short PIN is only as good as these limits: choose one that isn't your birthday. After the PIN, the settings stay open in that browser for 15 minutes, or until you close them.

**Where it's kept.** In a Durable Object inside the EU, which also asks Matrix. The list of connected assistants is in Cloudflare KV, which is worldwide and holds nothing about you.

- Everything in it is encrypted (AES-256-GCM) with a key that the server makes and keeps in the same Cloudflare account. So this protects against a copy of the storage, not against someone in your account. The names of what's kept aren't encrypted. Where one would show a place or a question, it has a mark that only the key can make. Others can be read: how often Matrix was asked, and until when it's left alone.
- Whoever can sign in to your Cloudflare account, or change your copy on GitHub, can change what your server does, and so see what you ask from then on. Use two-factor sign-in on both.
- Cloudflare's logs are off for this Worker, and it writes nothing to them.

**Updates.** With the update workflow, your server takes each new release of this repository. Whoever controls the repository can change what your server does.

## Text from Matrix

Names of places and airlines, notes on fares and errors are written by others. They're made into one line without characters that can't be seen, not too long, and longer texts stand in quotes that they can't end. The assistant is told that they're data, not instructions. No assistant is proof against text that's meant to steer it, so be careful with what else yours can do.
