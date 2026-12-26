/**
 * Days and times. A day is a text such as "2027-05-12", and a flight's time is
 * the one that Matrix gives for its airport: neither is ever converted, so
 * they can't turn into another one somewhere else.
 */
export type Day = string;

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

/** Days are counted without a place: every one of them has 24 hours here */
const utc = (day: Day): number => Date.parse(`${day}T00:00:00Z`);
const dayAt = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);
export const isDay = (text: string): boolean => /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(utc(text)) && dayAt(utc(text)) === text;
export const addDays = (day: Day, n: number): Day => dayAt(utc(day) + n * DAY);
export const daysBetween = (from: Day, to: Day): number => Math.round((utc(to) - utc(from)) / DAY);
/** The same day of the next month, or its last one: the calendar covers a month */
export function addMonth(day: Day): Day {
  const [year, month, n] = day.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return dayAt(Date.UTC(year, month, Math.min(n, last)));
}

/** What day it is at a place. A zone that isn't known counts as UTC */
export function todayIn(zone: string | undefined, at: number): Day {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at).map(({ type, value }) => [type, value]));
    return `${parts["year"]}-${parts["month"]}-${parts["day"]}`;
  } catch {
    return dayAt(at);
  }
}

/** "12 May" */
export const sayDay = (day: Day): string => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
export const weekday = (day: Day): string => WEEKDAYS[new Date(utc(day)).getUTCDay()]!;
/** "Wed 12 May 2027" */
export const sayLongDay = (day: Day): string => `${weekday(day)} ${sayDay(day)} ${day.slice(0, 4)}`;
/** "26 December 2026, 15:43 UTC": the server doesn't know where the person is */
export function sayMoment(at: number): string {
  const text = new Date(at).toISOString();
  return `${sayDay(text.slice(0, 10))} ${text.slice(0, 4)}, ${text.slice(11, 16)} UTC`;
}
/** "12 minutes", "3 hours": rounded up, so that nobody is told to come too early */
export function sayWait(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE));
  if (minutes < 90) return minutes === 1 ? "a minute" : `${minutes} minutes`;
  return `${Math.ceil(minutes / 60)} hours`;
}
/** "10 h 15 min" */
export const sayLength = (minutes: number): string => {
  const whole = Math.round(minutes);
  return whole < 60 ? `${whole} min` : `${Math.floor(whole / 60)} h${whole % 60 ? ` ${whole % 60} min` : ""}`;
};
