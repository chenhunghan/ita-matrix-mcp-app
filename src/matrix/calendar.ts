/** The lowest price for each day of a month: one way or a round trip, never several legs. */
import { z } from "zod";
import type { Month } from "../question.ts";
import type { Money } from "../trips.ts";
import { addDays, addMonth, type Day, daysBetween } from "../when.ts";
import type { Question } from "./ask.ts";
import { choicesOf, FIRST, MONEY } from "./search.ts";

export interface Priced {
  day: Day;
  /** Missing: Matrix gave none, which doesn't show that there's none */
  low?: Money;
  /** For how many nights that is */
  nights?: number;
}
export interface Months {
  days: Priced[];
  /** Days that were asked for and aren't there, or weren't understood */
  missing: Day[];
}

const CELL = z.object({
  date: z.number().int(),
  disabled: z.boolean().optional(),
  minPrice: MONEY.optional(),
  tripDuration: z.object({ options: z.array(z.object({ minPrice: MONEY, tripLength: z.number() })).optional() }).optional(),
});
const MONTHS = z.object({ months: z.array(z.object({ year: z.number().int(), month: z.number().int(), weeks: z.array(z.object({ days: z.array(z.unknown()) })) })).min(1) });
const ANSWER = z.object({ calendar: MONTHS.optional(), calendarOneWay: MONTHS.optional() });

const two = (n: number): string => String(n).padStart(2, "0");

export function monthFor(question: Month): Question<Months> {
  const { from, to, start, nights } = question;
  const slice = (origin: string, destination: string) => ({ origins: [origin], destinations: [destination], filter: { warnings: { values: [] } }, selected: false });
  const end = addMonth(start);
  return {
    name: "calendar",
    path: "/v1/search",
    body: {
      summarizers: [nights ? "calendar" : "calendarOneWay", "currencyNotice"],
      summarizerSet: nights ? "calendarRoundTrip" : "calendarOneWay",
      name: "calendar",
      inputs: { filter: {}, page: { size: FIRST }, sorts: "default", firstDayOfWeek: "SUNDAY", sliceIndex: 0, startDate: start, endDate: end, ...(nights && { layover: nights }), slices: nights ? [slice(from, to), slice(to, from)] : [slice(from, to)], ...choicesOf(question) },
    },
    read(answer) {
      const { calendar, calendarOneWay } = ANSWER.parse(answer);
      const found = calendar ?? calendarOneWay;
      if (!found) throw new Error("no calendar");
      const all = new Map<Day, Priced>();
      let currency = question.currency;
      for (const { year, month, weeks } of found.months) {
        for (const cell of weeks.flatMap((w) => w.days)) {
          const read = CELL.safeParse(cell);
          // A disabled one belongs to the month beside it, and stands there too
          if (!read.success || read.data.disabled) continue;
          const { date, minPrice: low, tripDuration } = read.data;
          currency ??= low?.currency;
          // Two currencies can't be compared
          if (low && low.currency !== currency) continue;
          const day = `${year}-${two(month)}-${two(date)}`;
          const best = low && tripDuration?.options?.find((o) => o.minPrice.amount === low.amount);
          all.set(day, { day, ...(low && { low }), ...(best && { nights: best.tripLength }) });
        }
      }
      const wanted = Array.from({ length: daysBetween(start, end) + 1 }, (_, i) => addDays(start, i));
      const days = wanted.flatMap((day) => all.get(day) ?? []);
      if (!days.length) throw new Error("no day was understood");
      return { days, missing: wanted.filter((day) => !all.has(day)) };
    },
  };
}
