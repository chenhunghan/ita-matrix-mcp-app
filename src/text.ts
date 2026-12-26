/** Texts that others wrote, made safe to pass on. */

/** So many characters an answer has at most: assistants cut longer ones where they like */
export const MOST_CHARACTERS = 6_000;

/** One line, without characters that can't be seen. An "ä" can also be written as two */
export const tidy = (text: string): string => text.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, "").trim().normalize("NFC");

export function cut(text: string, most: number): string {
  if (text.length <= most) return text;
  // Not in the middle of a letter that takes two places
  return `${text.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, "").trimEnd()}…`;
}
/** A name or a code from outside, as one short line */
export const plain = (text: string, most = 60): string => cut(tidy(text), most);
/** In quotes: somebody else's words. A quote inside can't end them. */
export const own = (text: string, most = 200): string => `“${cut(tidy(text).replace(/[“”]/g, "'"), most)}”`;

/** "a, b and c" */
export const and = (all: string[]): string => (all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
/** "1 trip", "2 trips" */
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export type Line = string | false | undefined;
/** No line is made shorter than this */
const LEAST_LINE = 80;
/** The answer, never too long: what's too much is taken from the longest lines, so each one is still there. The last one, with the link, stays whole. */
export function whole(all: Line[], most = MOST_CHARACTERS): string {
  const said = all.filter((line): line is string => Boolean(line));
  if (said.join("\n").length <= most) return said.join("\n");
  said.unshift("NOT ALL: this answer was too long. Its longest lines are cut at “…”.");
  for (;;) {
    const over = said.join("\n").length - most;
    if (over <= 0) return said.join("\n");
    const longest = said.slice(0, -1).reduce((top, line, i) => (line.length > said[top]!.length ? i : top), 0);
    if (said[longest]!.length <= LEAST_LINE) return cut(said.join("\n"), most);
    said[longest] = cut(said[longest]!, Math.max(LEAST_LINE, said[longest]!.length - over));
  }
}
