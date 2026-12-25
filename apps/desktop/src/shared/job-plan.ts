import { jobLimits } from "@venom/contracts";

export interface JobBlock {
  readonly job: string;
  readonly start: number;
  readonly hours: number;
}

export type DayPlan = readonly JobBlock[];
export type WeekPlan = readonly DayPlan[];

export interface JobPlan {
  readonly from: string;
  readonly weeks: readonly [WeekPlan, WeekPlan];
}

export interface PlanSpot {
  readonly week: 0 | 1;
  readonly day: number;
}

export interface NextWork {
  readonly days: number;
  readonly day: number;
  readonly start: number;
}

export const dayHours = jobLimits.hoursADay;
export const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const shortest = 0.5;
const usualHours = 2;
const morning = 9;
const lookAhead = 14;
const dayMs = 24 * 60 * 60_000;

const emptyWeek = (): WeekPlan => dayNames.map(() => []);

function midnight(date: Date, days = 0): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function weekday(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function hourOf(date: Date): number {
  return date.getHours() + date.getMinutes() / 60;
}

function dateWords(date: Date): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function emptyPlan(today: Date): JobPlan {
  return { from: dateWords(midnight(today, -weekday(today))), weeks: [emptyWeek(), emptyWeek()] };
}

export function planned(day: DayPlan): number {
  return day.reduce((total, block) => total + block.hours, 0);
}

export function fits(day: DayPlan, block: JobBlock, instead: JobBlock | null = null): boolean {
  const others = day.filter((other) => other !== instead);
  return block.start >= 0 && block.hours >= shortest && block.start + block.hours <= 24 && planned(others) + block.hours <= dayHours && others.every((other) => block.start + block.hours <= other.start || block.start >= other.start + other.hours);
}

export function placed(day: DayPlan, job: string, start: number): DayPlan | null {
  for (let hours = usualHours; hours >= shortest; hours -= shortest) {
    const block = { job, start, hours };
    if (fits(day, block)) {
      return [...day, block];
    }
  }
  return null;
}

export function firstFree(day: DayPlan, job: string): DayPlan | null {
  for (let step = 0; step < 48; step += 1) {
    const found = placed(day, job, (morning + step / 2) % 24);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

export function changedBlock(day: DayPlan, from: JobBlock, to: JobBlock): DayPlan {
  return fits(day, to, from) ? day.map((block) => (block === from ? to : block)) : day;
}

export function withDay(plan: JobPlan, { week, day }: PlanSpot, next: DayPlan): JobPlan {
  const change = (blocks: WeekPlan): WeekPlan => blocks.map((block, index) => (index === day ? next : block));
  const [first, second] = plan.weeks;
  return { ...plan, weeks: week === 0 ? [change(first), second] : [first, change(second)] };
}

export function withoutJob(plan: JobPlan, job: string): JobPlan {
  const clean = (week: WeekPlan): WeekPlan => week.map((day) => day.filter((block) => block.job !== job));
  return { ...plan, weeks: [clean(plan.weeks[0]), clean(plan.weeks[1])] };
}

export function rotates(plan: JobPlan): boolean {
  return plan.weeks[1].some((day) => day.length > 0);
}

export function spotOf(plan: JobPlan, date: Date): PlanSpot {
  const day = weekday(date);
  const [year = 0, month = 1, first = 1] = plan.from.split("-").map(Number);
  const passed = Math.round((midnight(date, -day).getTime() - new Date(year, month - 1, first).getTime()) / dayMs / 7);
  return { week: rotates(plan) && Math.abs(passed) % 2 === 1 ? 1 : 0, day };
}

export function dayOf(plan: JobPlan, { week, day }: PlanSpot): DayPlan {
  return plan.weeks[week][day] ?? [];
}

export function nextWork(plan: JobPlan, job: string, now: Date): NextWork | null {
  for (let days = 0; days <= lookAhead; days += 1) {
    const spot = spotOf(plan, midnight(now, days));
    const block = [...dayOf(plan, spot)].sort((left, right) => left.start - right.start).find((entry) => entry.job === job && (days > 0 || entry.start + entry.hours > hourOf(now)));
    if (block !== undefined) {
      return { days, day: spot.day, start: block.start };
    }
  }
  return null;
}

function soundDay(value: unknown, jobs: ReadonlySet<string>): DayPlan {
  let day: DayPlan = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const { job, start, hours } = (entry ?? {}) as Partial<JobBlock>;
    if (typeof job === "string" && jobs.has(job) && typeof start === "number" && typeof hours === "number" && Number.isInteger(start * 2) && Number.isInteger(hours * 2)) {
      const block = { job, start, hours };
      day = fits(day, block) ? [...day, block] : day;
    }
  }
  return day;
}

export function soundPlan(value: unknown, jobs: ReadonlySet<string>, today: Date): JobPlan {
  const plan = (value ?? {}) as { readonly from?: unknown; readonly weeks?: unknown };
  const weeks: readonly unknown[] = Array.isArray(plan.weeks) ? plan.weeks : [];
  const week = (index: number): WeekPlan => {
    const days: unknown = weeks[index];
    return dayNames.map((_, day) => soundDay(Array.isArray(days) ? days[day] : null, jobs));
  };
  return { from: typeof plan.from === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(plan.from) ? plan.from : emptyPlan(today).from, weeks: [week(0), week(1)] };
}
