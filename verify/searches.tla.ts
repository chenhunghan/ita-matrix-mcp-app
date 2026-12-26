// The line of searches (src/searches.ts), restated: the real one draws its ids at
// random and waits with timers, which the checker can't follow. Each function
// here is one step of the storage there, by its name, so nothing comes in between.
//
// Two programs on a computer share the storage, or an object on Cloudflare and
// the one after it. Assistants ask the same or something else at any moment, and
// nobody has to wait for an answer: hanging up changes nothing, so it's no step.
// Matrix answers, fails or never answers. A program ends at any moment. A search's
// time passes while its program sleeps, and its answer still comes. The person
// deletes everything once.
//
// "a" and "b" can also be two days of one question: they enter the line in one
// step, those that are there already are joined, and whoever asked reads both.
//
// Left out: more than two questions or days, a full line, three searches, places and limits, and how
// long things take: that the request is given up before its time in the line is
// over is a matter of two numbers there, and has a test.

type Program = 1 | 2;
type Question = "a" | "b";
type Id = 1 | 2 | 3;
interface Entry {
  id: number;
  question: Question;
  by: Program;
  asking: boolean;
  /** Its time has passed */
  over: boolean;
}
interface Ended {
  question: Question;
  how: "done" | "failed" | "cut off";
}

const MOST_ASKED = 3;

let line: Entry[] = [];
let ended: (Ended | null)[] = [null, null, null, null];
/** The last answer for each question, 0 for none, and whether it's a failure */
let same: Record<Question, number> = { a: 0, b: 0 };
let isThere: Record<Program, boolean> = { 1: true, 2: true };
/** What Matrix works on, and the answers that are still to come. It has long stopped when a search's time is over */
let requests: { id: number; by: Program; question: Question; late: boolean }[] = [];
let lastId = 0;
let asked: (Question | null)[] = [null, null, null, null];
/** Searches up to this one were deleted by the person */
let deleted = 0;
/** The searches of the last question over two days */
let together: Record<Question, number> | null = null;

// Whether something else was told of a search once it had ended
let changed = false;

const put = (id: number, end: Ended) => {
  if ((ended[id] ?? null) !== null) changed = true;
  ended = ended.map((e, i) => (i === id ? end : e));
};

// line(): whoever looks writes down what nobody works on any more
const look = () => {
  for (const e of line) if (e.over || !isThere[e.by]) put(e.id, { question: e.question, how: "cut off" });
  line = line.filter((e) => !e.over && isThere[e.by]);
};

// same()
const idFor = (question: Question): number => {
  const under = line.find((e) => e.question === question);
  if (under !== undefined) return under.id;
  const had = same[question];
  return had !== 0 && ended[had] !== null ? had : 0;
};
const enter = (program: Program, question: Question) => {
  lastId += 1;
  asked = asked.map((q, i) => (i === lastId ? question : q));
  line = [...line, { id: lastId, question, by: program, asking: false, over: false }];
};
// enter()
export const ask = (program: Program, question: Question) => {
  if (!isThere[program] || lastId === MOST_ASKED) return;
  look();
  if (idFor(question) === 0) enter(program, question);
};
// enterTogether(): all that are missing, or none
export const askBothDays = (program: Program) => {
  if (!isThere[program]) return;
  look();
  const missing = (idFor("a") === 0 ? 1 : 0) + (idFor("b") === 0 ? 1 : 0);
  if (lastId + missing > MOST_ASKED) return;
  if (idFor("a") === 0) enter(program, "a");
  if (idFor("b") === 0) enter(program, "b");
  together = { a: idFor("a"), b: idFor("b") };
};

// begin(), by the program that entered it. Then its request goes out
export const begin = (program: Program) => {
  if (!isThere[program]) return;
  look();
  const [first, ...others] = line;
  if (first === undefined || first.by !== program || first.asking) return;
  line = [{ ...first, asking: true }, ...others];
  requests = [...requests, { id: first.id, by: program, question: first.question, late: false }];
};

// end(), with whatever has come
const end = (id: Id, how: "done" | "failed", keptAsSame: boolean) => {
  const request = requests.find((r) => r.id === id);
  if (request === undefined) return;
  requests = requests.filter((r) => r.id !== id);
  look();
  const entry = line.find((e) => e.id === id);
  if (entry === undefined) return;
  put(id, { question: request.question, how });
  if (keptAsSame) same = { ...same, [entry.question]: id };
  line = line.filter((e) => e.id !== id);
};
export const matrixAnswers = (id: Id) => end(id, "done", true);
// Or it never answered, and the program gave it up
export const matrixFails = (id: Id) => end(id, "failed", true);
export const programHasAFault = (id: Id) => end(id, "failed", false);

export const somebodyLooks = () => look();

// The answers of the last 30 minutes, and the failures of the last 2
export const answerGetsOld = (question: Question) => {
  same = { ...same, [question]: 0 };
};

export const timePasses = (id: Id) => {
  if (!line.some((e) => e.id === id)) return;
  line = line.map((e) => (e.id === id ? { ...e, over: true } : e));
  requests = requests.map((r) => (r.id === id ? { ...r, late: true } : r));
};

// Its requests end with it
export const programEnds = (program: Program) => {
  if (!isThere[1] || !isThere[2]) return;
  isThere = { ...isThere, [program]: false };
  requests = requests.filter((r) => r.by !== program);
};

export const personDeletesEverything = () => {
  if (deleted !== 0 || lastId === 0) return;
  deleted = lastId;
  line = [];
  ended = ended.map(() => null);
  same = { a: 0, b: 0 };
  together = null;
};

// The rules

// After everything was deleted, a search from before can still be at Matrix beside a new one
export const oneSearchAtATime = () => requests.filter((r) => !r.late && r.id > deleted).length <= 1;

export const theSameIsntAskedTwiceAtOnce = () => line.every((e) => line.filter((o) => o.question === e.question).length === 1);

// Whoever got an id finds its search under it, until it's deleted
export const noSearchIsLost = () => asked.every((q, id) => q === null || id <= deleted || line.some((e) => e.id === id) !== (ended[id] !== null));

export const anAnswerIsForItsQuestion = () => ended.every((e, id) => e === null || e.question === asked[id]) && (["a", "b"] as const).every((q) => same[q] === 0 || asked[same[q]] === q);

// Each day of a question has its own search, that's under way or has ended: none is another day's, missing, or from before everything was deleted
export const everyDayHasItsSearch = () =>
  together === null || (["a", "b"] as const).every((q) => together !== null && together[q] > deleted && asked[together[q]] === q && line.some((e) => together !== null && e.id === together[q]) !== (ended[together[q]] !== null));

export const whatWasToldStays = () => !changed;

export const nothingComesBackAfterDeleting = () => ended.every((e, id) => id > deleted || e === null);
