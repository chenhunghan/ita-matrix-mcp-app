/** One trip of a search, down to its fares and taxes. */
import { z } from "zod";
import { PASSENGERS, type Trips } from "../question.ts";
import { type Found, kindsOf, type Trip } from "../trips.ts";
import type { Question } from "./ask.ts";
import { inputsOf, MONEY, PAX, TIME } from "./search.ts";

const CARRIER = z.object({ code: z.string(), shortName: z.string().optional() });
const PLACE = z.object({ code: z.string().min(1), city: z.object({ name: z.string().optional() }).optional(), name: z.string().optional() });
const SEGMENT = z.object({
  carrier: CARRIER,
  flight: z.object({ number: z.number() }).optional(),
  origin: PLACE,
  destination: PLACE,
  departure: TIME,
  arrival: TIME,
  duration: z.number().optional(),
  /** Of each kind of passenger */
  bookingInfos: z.array(z.object({ bookingCode: z.string().optional(), cabin: z.string().optional() })).optional(),
  legs: z.array(z.object({ aircraft: z.object({ shortName: z.string().optional() }).optional(), destination: PLACE.optional() })).optional(),
  connection: z.object({ duration: z.number().optional(), changeOfAirport: z.boolean().optional(), changeOfTerminal: z.boolean().optional() }).optional(),
  codeshare: z.boolean().optional(),
  operationalFlight: z.object({ number: z.number().optional(), carrier: CARRIER.optional() }).optional(),
  ext: z.object({ operationalDisclosure: z.string().optional() }).optional(),
});
const PRICING = z.object({
  /** `totalPrice` is for one of them, like the taxes: the page writes "subtotal per passenger" beside it */
  ext: z.object({ pax: PAX, totalPrice: MONEY, taxTotals: z.array(z.object({ code: z.string().optional(), tax: z.object({ name: z.string().optional() }).optional(), totalDisplayPrice: MONEY })).optional() }),
  fares: z.array(z.object({ code: z.string(), carrier: z.string().optional(), originCity: z.string().optional(), destinationCity: z.string().optional() })).optional(),
  fareCalculations: z.array(z.object({ lines: z.array(z.string()).optional() })).optional(),
  notes: z.array(z.string()).optional(),
});
const ANSWER = z.object({
  bookingDetails: z.object({
    displayTotal: MONEY,
    itinerary: z.object({ slices: z.array(z.object({ segments: z.array(SEGMENT).min(1) })).min(1) }),
    tickets: z.array(z.object({ pricings: z.array(PRICING) })).optional(),
  }),
});
export type Segment = z.infer<typeof SEGMENT>;
export type Pricing = ReturnType<typeof read>["tickets"][number][number];

function read(answer: unknown) {
  const { displayTotal, itinerary, tickets = [] } = ANSWER.parse(answer).bookingDetails;
  return {
    total: displayTotal,
    legs: itinerary.slices.map(({ segments }) => segments),
    tickets: tickets.map(({ pricings }) =>
      pricings.map(({ ext, fares = [], fareCalculations = [], notes = [] }) => ({
        pax: kindsOf(ext.pax, Object.keys(PASSENGERS)),
        price: ext.totalPrice,
        taxes: (ext.taxTotals ?? []).map(({ code, tax, totalDisplayPrice }) => ({ name: tax?.name ?? code ?? "tax", ...totalDisplayPrice })),
        fares,
        lines: fareCalculations.flatMap(({ lines = [] }) => lines),
        notes,
      })),
    ),
  };
}
export type Details = ReturnType<typeof read>;

export const detailsOf = (question: Trips, { session, solutionSet }: Found, { id }: Trip): Question<Details> => ({
  name: "details",
  path: "/v1/summarize",
  body: { summarizers: ["bookingDetails"], summarizerSet: "viewDetails", inputs: { ...inputsOf(question), solution: `${solutionSet}/${id}` }, session, solutionSet },
  read(answer) {
    const details = read(answer);
    if (details.legs.length !== question.legs.length) throw new Error("another trip");
    return details;
  },
  // How an old search fails wasn't seen, so every error is taken for it
  gone: "Matrix no longer has this search, or couldn't give this trip's details. Search again: the price can have changed.",
});
