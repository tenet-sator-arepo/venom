import { jobLimits } from "@venom/contracts";

export interface PlanBlock {
  readonly job: string;
  readonly start: number;
  readonly minutes: number;
}

export type PlanDay = readonly PlanBlock[];

export interface QueueStop {
  readonly job: string;
  readonly minutes: number;
}

export interface JobCalendar {
  readonly days: Readonly<Record<string, PlanDay>>;
  readonly queue: readonly QueueStop[];
  readonly round: boolean;
  readonly going: boolean;
}

export interface Filled {
  readonly calendar: JobCalendar;
  readonly full: number;
}

export type DayRule = "every" | "work" | "second" | "done";

export const dayMinutes = jobLimits.hoursADay * 60;
export const openAt = 8 * 60;
export const closeAt = 20 * 60;
export const queueMinutes = [5, 10, 15, 20, 30, 45, 60] as const;
export const queueLimit = 12;
export const weekdayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const step = 5;
const longest = 180;
const usualStart = 9 * 60;
const daysLimit = 400;
const doneDays = 56;

export const emptyCalendar: JobCalendar = { days: {}, queue: [], round: true, going: false };

export function dayKey(date: Date): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function dayFrom(date: Date, days = 0): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function weekdayOf(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function mondayOf(date: Date, weeks = 0): Date {
  return dayFrom(date, weeks * 7 - weekdayOf(date));
}

export function monthDays(date: Date, months = 0): Date[] {
  const last = new Date(date.getFullYear(), date.getMonth() + months + 1, 0);
  return Array.from({ length: last.getDate() }, (_, index) => new Date(last.getFullYear(), last.getMonth(), index + 1));
}

export function dayPlan(calendar: JobCalendar, date: Date): PlanDay {
  return calendar.days[dayKey(date)] ?? [];
}

export function plannedMinutes(day: PlanDay): number {
  return day.reduce((total, block) => total + block.minutes, 0);
}

export function timeWords(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

export function lengthWords(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours > 0 ? `${hours} h` : "", rest > 0 ? `${rest} min` : ""].filter((word) => word !== "").join(" ") || "Rest";
}

export function fitsDay(day: PlanDay, block: PlanBlock): boolean {
  return block.minutes >= step && block.start >= 0 && block.start + block.minutes <= 24 * 60 && plannedMinutes(day) + block.minutes <= dayMinutes && day.every((other) => block.start + block.minutes <= other.start || block.start >= other.start + other.minutes);
}

function firstFree(day: PlanDay, job: string, minutes: number): PlanBlock | null {
  for (let start = usualStart; start + minutes <= closeAt; start += step) {
    const block = { job, start, minutes };
    if (fitsDay(day, block)) {
      return block;
    }
  }
  return null;
}

export function putDay(day: PlanDay, job: string, minutes: number, start: number | null = null): PlanDay | null {
  let left = Math.min(minutes, dayMinutes - plannedMinutes(day));
  if (left < step) {
    return null;
  }
  if (start !== null) {
    const block = { job, start: Math.max(0, Math.min(start, 24 * 60 - left)), minutes: left };
    return fitsDay(day, block) ? inOrder([...day, block]) : null;
  }
  let next = day;
  while (left >= step) {
    const length = Math.min(left, longest);
    const block = firstFree(next, job, length);
    if (block === null) {
      break;
    }
    next = [...next, block];
    left -= length;
  }
  return next === day ? null : inOrder(next);
}

function inOrder(day: PlanDay): PlanDay {
  return [...day].sort((left, right) => left.start - right.start);
}

export function withDay(calendar: JobCalendar, date: Date, day: PlanDay): JobCalendar {
  const { [dayKey(date)]: _, ...rest } = calendar.days;
  return { ...calendar, days: day.length === 0 ? rest : { ...rest, [dayKey(date)]: day } };
}

export function takeOut(day: PlanDay, job: string): PlanDay {
  return day.filter((block) => block.job !== job);
}

export function fillDays(calendar: JobCalendar, dates: readonly Date[], job: string, minutes: number): Filled {
  let next = calendar;
  let full = 0;
  for (const date of dates) {
    const cleared = takeOut(dayPlan(next, date), job);
    const day = putDay(cleared, job, minutes);
    next = withDay(next, date, day ?? cleared);
    full += day === null ? 1 : 0;
  }
  return { calendar: next, full };
}

export function ruledDays(rule: DayRule, dates: readonly Date[], today: Date): Date[] {
  const ahead = (rule === "done" ? Array.from({ length: doneDays }, (_, index) => dayFrom(today, index)) : dates).filter((date) => date >= dayFrom(today));
  if (rule === "every") {
    return ahead;
  }
  const work = ahead.filter((date) => weekdayOf(date) < 5);
  return rule === "second" ? work.filter((date) => weeksBetween(today, date) % 2 === 0) : work;
}

function weeksBetween(from: Date, to: Date): number {
  return Math.round((mondayOf(to).getTime() - mondayOf(from).getTime()) / (7 * 24 * 60 * 60_000));
}

export function emptyDays(calendar: JobCalendar, dates: readonly Date[], today: Date): JobCalendar {
  return dates.filter((date) => date >= dayFrom(today)).reduce((next, date) => withDay(next, date, []), calendar);
}

export function copyWeek(calendar: JobCalendar, monday: Date, today: Date): JobCalendar {
  return Array.from({ length: 7 }, (_, index) => index).reduce((next, index) => {
    const target = dayFrom(monday, index + 7);
    return target < dayFrom(today) ? next : withDay(next, target, dayPlan(calendar, dayFrom(monday, index)));
  }, calendar);
}

export function withoutJob(calendar: JobCalendar, job: string, from: Date | null = null): JobCalendar {
  const first = from === null ? "" : dayKey(from);
  const days = Object.entries(calendar.days).flatMap(([key, day]) => {
    const kept = key < first ? day : takeOut(day, job);
    return kept.length === 0 ? [] : [[key, kept] as const];
  });
  return { ...calendar, days: Object.fromEntries(days), queue: calendar.queue.filter((stop) => stop.job !== job) };
}

export function blockNow(calendar: JobCalendar, now: Date): PlanBlock | null {
  const minute = now.getHours() * 60 + now.getMinutes();
  return dayPlan(calendar, now).find((block) => minute >= block.start && minute < block.start + block.minutes) ?? null;
}

export function endOf(day: PlanDay, block: PlanBlock): number {
  const end = block.start + block.minutes;
  const next = day.find((other) => other.job === block.job && other.start === end);
  return next === undefined ? end : endOf(day, next);
}

export function lastDayOf(calendar: JobCalendar, job: string): string | null {
  return Object.entries(calendar.days).reduce<string | null>((last, [key, day]) => (day.some((block) => block.job === job) && (last === null || key > last) ? key : last), null);
}

export function nextTime(calendar: JobCalendar, job: string, now: Date): string | null {
  const today = dayKey(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const found = Object.keys(calendar.days)
    .filter((key) => key >= today)
    .sort()
    .flatMap((key) => (calendar.days[key] ?? []).filter((block) => block.job === job && (key > today || block.start + block.minutes > minute)).map((block) => ({ key, block })))[0];
  if (found === undefined) {
    return null;
  }
  const [year = 0, month = 1, day = 1] = found.key.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const days = Math.round((date.getTime() - dayFrom(now).getTime()) / (24 * 60 * 60_000));
  const name = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days < 7 ? weekdayNames[weekdayOf(date)] : date.toLocaleDateString("en", { day: "numeric", month: "short" });
  return `${name} ${timeWords(found.block.start)}`;
}

function soundDay(value: unknown, jobs: ReadonlySet<string>): PlanDay {
  let day: PlanDay = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const { job, start, minutes } = (entry ?? {}) as Partial<PlanBlock>;
    if (typeof job === "string" && jobs.has(job) && Number.isInteger(start) && Number.isInteger(minutes)) {
      const block = { job, start: start as number, minutes: minutes as number };
      day = fitsDay(day, block) ? [...day, block] : day;
    }
  }
  return inOrder(day);
}

export function soundCalendar(value: unknown, jobs: ReadonlySet<string>): JobCalendar {
  const saved = (value ?? {}) as { readonly days?: unknown; readonly queue?: unknown; readonly round?: unknown; readonly going?: unknown };
  const days = Object.entries(saved.days !== null && typeof saved.days === "object" ? saved.days : {})
    .filter(([key]) => /^\d{4}-\d{2}-\d{2}$/u.test(key))
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-daysLimit)
    .map(([key, day]) => [key, soundDay(day, jobs)] as const)
    .filter(([, day]) => day.length > 0);
  const queue = (Array.isArray(saved.queue) ? (saved.queue as Partial<QueueStop>[]) : []).flatMap((stop) => (typeof stop?.job === "string" && jobs.has(stop.job) && Number.isInteger(stop.minutes) && (stop.minutes as number) >= 5 && (stop.minutes as number) <= 60 ? [{ job: stop.job, minutes: stop.minutes as number }] : [])).slice(0, queueLimit);
  return { days: Object.fromEntries(days), queue, round: saved.round !== false, going: saved.going === true && queue.length > 0 };
}
