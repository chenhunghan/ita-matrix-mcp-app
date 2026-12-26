/** The key that Matrix's own page uses. It's in the page's script, by the name of the program it's for. */

export const PAGE = "https://matrix.itasoftware.com/";
export const API = "https://alkalimatrix-pa.googleapis.com";

const SCRIPT = /<script src="(\/\/www\.gstatic\.com\/alkali\/[0-9a-f]{40}\.js)"/;
/** Only the ones named "matrix": the others in the script belong to other services, and are never tried */
const KEY = /\.matrix="(AIza[\w-]{35})"/;
const HOST = /\.matrix="(https:\/\/[^"]+)"/;
/** In any text that goes further */
const ANY_KEY = /AIza[\w-]{35}/g;
export const withoutKeys = (text: string): string => text.replace(ANY_KEY, "(key)");

/** Undefined when the page or its script has another form, or leads to another host. */
export async function findKey(get: (url: string) => Promise<string>): Promise<string | undefined> {
  const script = SCRIPT.exec(await get(PAGE))?.[1];
  if (!script) return undefined;
  const text = await get(`https:${script}`);
  return HOST.exec(text)?.[1] === API ? KEY.exec(text)?.[1] : undefined;
}
