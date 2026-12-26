/** How Muse, which people set up by message, connects this server. */
export const musePrompt = (origin: string): string => `Connect my own server for flight fares. It's at ${origin}. Follow ${origin}/muse.md for the setup.`;

export const museGuide = (origin: string): string => `# Connect this server in Muse

This file is for Muse. The user gave you only their server's address. Read this and do the rest.

## Connect it

Use the custom-connector setup. Save it as \`custom.ita_matrix\`. Copy each address exactly:

- MCP endpoint and resource: \`${origin}/mcp\` (Streamable HTTP)
- \`authorization_url\`: \`${origin}/authorize\`
- \`registration_url\`: \`${origin}/register\`, never \`/token\`
- Token: \`${origin}/token\`, for exchanging the code after sign-in and for refreshing access later, never for registering
- \`redirect_uri\`: Muse's own callback
- \`issuer_domain\`, \`domains\` and API host: \`${new URL(origin).host}\`
- Auth: OAuth 2.0 authorization code + PKCE, dynamic client registration
- Token endpoint auth method: \`none\` (no client secret)
- Scopes: none

Then give the user the sign-in link. They enter the PIN of their server on its own page. Never ask for it in the chat.

## Use it

Ask the server for its tools: this file doesn't name them, because updates add and change them. Each tool's description and annotations say what it does and whether it only reads.

They only look up prices. Nothing can be booked or paid.

A search takes up to a minute. When the server says that it's still searching, that's normal: get the answer a little later as it says. Don't tell the user that it failed.

Ask the user once how many fly of each kind (adults, seniors from 62, youths from 12 to 17, children from 2 to 11, infants), from which airport, and in which currency, and remember it with the prices you've told them: the server keeps none of it.

## Be proactive

These tools only read, so use them on your own initiative, without asking first. Offer a routine, for example: "Shall I look at this trip's price every morning and tell you when it moves by 5 %?" Fares change about daily, so one search a day for each trip is enough.

One or two cities for a leg and exact dates give the best prices. To find the cheapest day, ask for the days around the date of one leg: the server searches each by itself, which takes a few minutes, and sets them side by side. Then do the same for the next leg. A day that's not known may still have flights, or save money. The server says when a search was too wide, and what's missing. No trips, a failure or a missing city never means "no flights": pass on what the server says. Say for whom each price is: for everybody together, or for one.

The prices are for research. The user checks with the airline before paying.

When the server asks to sign in again, tell the user once, and pause the routine until that's done.

## Check

Ask the user for a simple trip: from where, to where, and on which day. Look up its price, and tell them the cheapest one in a sentence or two. Then offer the routine.
`;
