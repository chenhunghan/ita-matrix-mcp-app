/** One request to Google's servers, as this program and nobody else. An answer that leads elsewhere isn't followed. */
import packageJson from "../../package.json" with { type: "json" };

/** Says who really asks: never a browser. Without an address on the web: some firewalls refuse that, and it would name an account */
export const USER_AGENT = `${packageJson.name}/${packageJson.version}`;

export interface Request {
  url: string;
  /** Goes into a header, never into the address */
  key?: string;
  /** Sent as JSON. Without it, it's a GET */
  body?: unknown;
}
export interface Answer {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}
export interface Limits {
  /** The whole answer has to be there in this time */
  ms: number;
  /** Unpacked */
  bytes: number;
}
export type Send = (what: Request, limits: Limits) => Promise<Answer>;

/** Nothing came back that could be read to its end */
export class NoAnswer extends Error {}

/** A no is one as soon as it begins. Its page is only read to see what it's about, for so long and so far */
const NO = { ms: 3_000, bytes: 100_000 };
export const isNo = (status: number): boolean => status === 403 || status === 429;

const within = async <T>(ms: number, work: Promise<T>): Promise<T> => {
  // Not AbortSignal.timeout(): on Cloudflare that keeps the object awake for all this time, also after the answer
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer()), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
};

async function bodyOf(res: Response, most: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    if ((size += chunk.length) > most) throw new NoAnswer();
    chunks.push(chunk);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.length;
  }
  return body;
}

export const send: Send = async ({ url, key, body }, { ms, bytes }) => {
  const late = new AbortController();
  const whole = async (): Promise<Answer> => {
    const res = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { "User-Agent": USER_AGENT, Accept: "*/*", ...(key && { "X-Goog-Api-Key": key }), ...(body !== undefined && { "Content-Type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      redirect: "manual",
      signal: late.signal,
    });
    const start = { status: res.status, headers: Object.fromEntries(res.headers) };
    // Were its page lost on the way, the no would still be one
    if (isNo(res.status)) return { ...start, body: await within(NO.ms, bodyOf(res, NO.bytes)).catch(() => new Uint8Array()) };
    return { ...start, body: await bodyOf(res, bytes) };
  };
  try {
    return await within(ms, whole());
  } catch {
    // Not what was thrown: its text can hold the address
    throw new NoAnswer();
  } finally {
    late.abort();
  }
};
