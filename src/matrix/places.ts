/** Cities and airports, by Matrix's own list. */
import { z } from "zod";
import type { Kept, Limit } from "../kept.ts";
import { Tell } from "../tell.ts";
import { plain } from "../text.ts";
import { DAY } from "../when.ts";
import type { Matrix } from "./ask.ts";

export interface Place {
  code: string;
  /** "city" when there are several airports: the code means all of them */
  type: string;
  name: string;
  /** The code and name of its city: HND belongs to TYO */
  city: string;
  cityName: string;
  zone?: string;
}

const LOCATION = z.object({ code: z.string().min(1), displayName: z.string().min(1), type: z.string(), cityCode: z.string().optional(), cityName: z.string().optional(), timezone: z.string().optional() });
const FOUND = z.object({ locations: z.array(LOCATION) });
const NOTHING = z.object({}).strict();

const placeOf = ({ code, displayName, type, cityCode, cityName, timezone }: z.infer<typeof LOCATION>): Place => {
  // "Tokyo International (Haneda), Japan (HND)", "Tokyo, Japan - All airports"
  const name = plain(displayName.replace(` (${code})`, "").replace(/ - All airports$/, ""));
  return { code: plain(code, 5), type: plain(type, 20), name, city: plain(cityCode ?? code, 5), cityName: plain(cityName ?? name), ...(timezone && { zone: timezone }) };
};

/** "Tokyo, Japan": a code that's known can still be another place than was meant */
export function sayPlace({ code, type, name, city, cityName }: Place): string {
  const country = name.includes(",") ? name.slice(name.lastIndexOf(",") + 1).trim() : "";
  // One airport of several is named itself
  if ((type !== "city" && city !== code) || !country) return name;
  return cityName === country ? cityName : `${cityName}, ${country}`;
}

export class Places {
  private kept: Kept;
  private matrix: Matrix;

  constructor(kept: Kept, matrix: Matrix) {
    this.kept = kept;
    this.matrix = matrix;
  }

  /** Undefined when Matrix has no such code. */
  async byCode(code: string, by: number, limits?: Limit[]): Promise<Place | undefined> {
    const name = this.kept.named("place", code);
    const had = this.kept.get<Place>(name);
    if (had) return had;
    const place = await this.matrix.small(
      {
        name: "places",
        path: `/v1/locationTypes/airportOrMultiAirportCity/locationCodes/${encodeURIComponent(code)}`,
        read: (answer) => (NOTHING.safeParse(answer).success ? undefined : placeOf(LOCATION.parse(answer))),
      },
      by,
      limits,
    );
    if (place) this.kept.put(name, place, DAY);
    return place;
  }

  /** In Matrix's order, at most ten. */
  async byName(name: string, by: number): Promise<Place[]> {
    const text = plain(name);
    // "." and ".." would lead to another address, and a name has letters
    if (!/\p{L}/u.test(text)) throw new Tell("Give the name of a city or airport, in English.");
    const kept = this.kept.named("places", text.toLowerCase());
    const had = this.kept.get<Place[]>(kept);
    if (had) return had;
    const found = await this.matrix.small(
      {
        name: "places",
        // Without pageSize the answer is empty, as if nothing had been found
        path: `/v1/locationTypes/CITIES_AND_AIRPORTS/partialNames/${encodeURIComponent(text)}/locations?pageSize=10`,
        read: (answer) => (NOTHING.safeParse(answer).success ? [] : FOUND.parse(answer).locations.map(placeOf)),
      },
      by,
    );
    if (found.length) this.kept.put(kept, found, DAY);
    return found;
  }
}
