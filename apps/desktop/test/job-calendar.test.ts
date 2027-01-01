import { describe, expect, it } from "vitest";
import { JobClock, type ClockState, type NoticeAnswer } from "../src/main/job-clock.ts";
import type { PlannedBy } from "../src/shared/build-view.ts";
import { blockNow, copyWeek, dayFrom, dayKey, dayPlan, emptyCalendar, emptyDays, fillDays, fitsDay, lastDayOf, lengthWords, mondayOf, monthDays, nextTime, plannedMinutes, putDay, ruledDays, soundCalendar, withDay, withoutJob, type JobCalendar } from "../src/shared/job-calendar.ts";

const saturday = new Date(2026, 11, 26, 8, 0);
const beat = { job: "beat", start: 540, minutes: 120 };

describe("the calendar of jobs", () => {
  it("never holds more than 5 hours in a day, or two jobs at once", () => {
    expect(putDay([], "wallet", 300)).toEqual([{ job: "wallet", start: 540, minutes: 180 }, { job: "wallet", start: 720, minutes: 120 }]);
    expect(putDay([beat], "wallet", 300)?.reduce((sum, block) => sum + block.minutes, 0)).toBe(300);
    expect(putDay(putDay([], "wallet", 300) ?? [], "beat", 5)).toBeNull();
    expect(putDay([beat], "wallet", 60, 600)).toBeNull();
    expect(putDay([beat], "wallet", 60, 480)).toEqual([{ job: "wallet", start: 480, minutes: 60 }, beat]);
    expect(fitsDay([], { job: "x", start: 1430, minutes: 20 })).toBe(false);
  });

  it("fills a week or a month by a rule and never touches a day that is over", () => {
    const month = monthDays(saturday);
    expect(month).toHaveLength(31);
    expect(ruledDays("every", month, saturday).map((date) => date.getDate())).toEqual([26, 27, 28, 29, 30, 31]);
    expect(ruledDays("work", month, saturday).map((date) => date.getDate())).toEqual([28, 29, 30, 31]);
    expect(ruledDays("second", monthDays(saturday, 1), saturday).map((date) => date.getDate())).toEqual([4, 5, 6, 7, 8, 18, 19, 20, 21, 22]);
    expect(ruledDays("done", [], saturday)).toHaveLength(40);
    const busy = withDay(emptyCalendar, dayFrom(saturday, 2), putDay([], "beat", 300) ?? []);
    const { calendar, full } = fillDays(busy, ruledDays("work", month, saturday), "wallet", 60);
    expect(full).toBe(1);
    expect(plannedMinutes(dayPlan(calendar, dayFrom(saturday, 3)))).toBe(60);
    expect(fillDays(calendar, [dayFrom(saturday, 3)], "wallet", 30).calendar.days[dayKey(dayFrom(saturday, 3))]).toHaveLength(1);
    expect(emptyDays(calendar, month, saturday).days).toEqual({});
  });

  it("copies a week to the next one, and says when a job works next and last", () => {
    const monday = mondayOf(saturday, 1);
    const one = withDay(emptyCalendar, monday, [beat]);
    const two = copyWeek(one, monday, saturday);
    expect(dayPlan(two, dayFrom(monday, 7))).toEqual([beat]);
    expect(lastDayOf(two, "beat")).toBe("2027-01-04");
    expect(nextTime(two, "beat", saturday)).toBe("Mon 9:00");
    expect(nextTime(withDay(one, saturday, [beat]), "beat", new Date(2026, 11, 26, 10, 59))).toBe("Today 9:00");
    expect(nextTime(withDay(one, saturday, [beat]), "beat", new Date(2026, 11, 26, 11, 0))).toBe("Mon 9:00");
    expect(withoutJob(two, "beat").days).toEqual({});
    expect(Object.keys(withoutJob(withDay(two, dayFrom(saturday, -1), [beat]), "beat", saturday).days)).toEqual(["2026-12-25"]);
    expect([5, 60, 90, 0].map(lengthWords)).toEqual(["5 min", "1 h", "1 h 30 min", "Rest"]);
  });

  it("reads back only what is sound", () => {
    const jobs = new Set(["beat"]);
    const good: JobCalendar = { days: { "2026-12-26": [beat] }, queue: [{ job: "beat", minutes: 15 }], round: false, going: true };
    expect(soundCalendar(JSON.parse(JSON.stringify(good)), jobs)).toEqual(good);
    expect(soundCalendar("broken", jobs)).toEqual(emptyCalendar);
    expect(soundCalendar({ days: { "2026-12-26": [beat, { ...beat, job: "gone" }, { job: "beat", start: 700, minutes: 900 }], nonsense: [beat] }, queue: [{ job: "gone", minutes: 5 }, { job: "beat", minutes: 500 }], going: true }, jobs)).toEqual({ ...emptyCalendar, days: { "2026-12-26": [beat] } });
    expect(blockNow(good, new Date(2026, 11, 26, 9, 0))).toEqual(beat);
    expect(blockNow(good, new Date(2026, 11, 26, 11, 0))).toBeNull();
  });
});

describe("the clock that starts jobs by itself", () => {
  const setup = (calendar: JobCalendar, at: Date) => {
    const world = { calendar, now: at, states: new Map<string, ClockState>(), log: [] as string[], refuse: false, ready: true, answer: "go" as NoticeAnswer, told: [] as string[], by: [] as PlannedBy[] };
    const clock = new JobClock({
      calendar: async () => world.calendar,
      change: async (next) => void (world.calendar = next),
      state: async (job) => world.states.get(job) ?? "idle",
      ready: async () => world.ready,
      tell: async (job, until) => {
        world.told.push(`${job} until ${until}`);
        return world.answer;
      },
      begin: async (job, by) => {
        if (world.refuse) {
          return { ok: false, reason: "busy" };
        }
        world.by.push(by);
        world.log.push(`start ${job}`);
        world.states.set(job, "working");
        return { ok: true };
      },
      stop: async (job) => {
        world.log.push(`stop ${job}`);
        world.states.set(job, "idle");
      },
      now: () => world.now,
    });
    const go = async (minutes: number) => {
      world.now = new Date(world.now.getTime() + minutes * 60_000);
      await clock.tick();
    };
    return { world, clock, go };
  };

  it("starts a job at its hour, stops it at the end, and starts the next one", async () => {
    const { world, go } = setup(withDay(emptyCalendar, saturday, [beat, { job: "wallet", start: 660, minutes: 60 }]), saturday);
    await go(30);
    expect(world.log).toEqual([]);
    await go(30);
    await go(10);
    expect(world.log).toEqual(["start beat"]);
    await go(110);
    await go(0);
    expect(world.log).toEqual(["start beat", "stop beat", "start wallet"]);
    await go(60);
    expect(world.log.at(-1)).toBe("stop wallet");
  });

  it("starts a job late when the computer was off, and waits while something else is busy", async () => {
    const { world, go } = setup(withDay(emptyCalendar, saturday, [beat]), saturday);
    world.refuse = true;
    await go(100);
    expect(world.log).toEqual([]);
    world.refuse = false;
    await go(1);
    expect(world.log).toEqual(["start beat"]);
  });

  it("leaves a job alone after she stops it, never stops one she started herself, and frees the days of a finished job", async () => {
    const plan = withDay(withDay(emptyCalendar, saturday, [beat]), dayFrom(saturday, 2), [beat]);
    const stopped = setup(plan, saturday);
    await stopped.go(60);
    stopped.world.states.set("beat", "idle");
    await stopped.go(5);
    expect(stopped.world.log).toEqual(["start beat"]);

    const hers = setup(plan, saturday);
    hers.world.states.set("beat", "working");
    await hers.go(60);
    await hers.go(130);
    expect(hers.world.log).toEqual([]);

    const done = setup(plan, saturday);
    done.world.states.set("beat", "done");
    await done.go(60);
    expect(done.world.log).toEqual([]);
    expect(done.world.calendar.days).toEqual({});
  });

  it("runs the queue in series, goes around again, and moves on when a job ends early", async () => {
    const queue = [{ job: "a", minutes: 5 }, { job: "b", minutes: 60 }];
    const { world, go } = setup({ ...emptyCalendar, queue, going: true }, saturday);
    await go(0);
    await go(5);
    await go(0);
    expect(world.log).toEqual(["start a", "stop a", "start b"]);
    world.states.set("b", "waiting");
    await go(10);
    expect(world.log.at(-1)).toBe("start a");
  });

  it("ends the queue once when it does not go around, or when nothing in it can work", async () => {
    const once = setup({ ...emptyCalendar, queue: [{ job: "a", minutes: 5 }], round: false, going: true }, saturday);
    await once.go(0);
    await once.go(5);
    await once.go(0);
    expect(once.world.log).toEqual(["start a", "stop a"]);
    expect(once.world.calendar.going).toBe(false);

    const stuck = setup({ ...emptyCalendar, queue: [{ job: "a", minutes: 5 }, { job: "b", minutes: 5 }], going: true }, saturday);
    stuck.world.states.set("a", "done");
    stuck.world.states.set("b", "waiting");
    await stuck.go(0);
    expect(stuck.world.log).toEqual([]);
    expect(stuck.world.calendar.going).toBe(false);
  });

  const whole = withDay(withDay(emptyCalendar, saturday, putDay([], "wallet", 300) ?? []), dayFrom(saturday, 2), [beat]);

  it("tells her before a planned job starts, once for hours that follow each other", async () => {
    const { world, go } = setup(whole, saturday);
    await go(60);
    await go(1);
    expect([world.told, world.log, world.by]).toEqual([["wallet until 840"], ["start wallet"], ["plan"]]);
    await go(180);
    expect([world.told.length, world.log]).toEqual([1, ["start wallet"]]);
  });

  it("leaves a job out for the rest of today when she says Not today, and keeps the other days", async () => {
    const { world, go } = setup(whole, saturday);
    world.answer = "skip";
    await go(60);
    await go(180);
    expect([world.told.length, world.log]).toEqual([1, []]);
    expect(Object.keys(world.calendar.days)).toEqual([dayKey(dayFrom(saturday, 2))]);
  });

  it("asks again when the notice went away without an answer, and says nothing while VENOM is busy", async () => {
    const { world, go } = setup(whole, saturday);
    world.answer = "gone";
    await go(60);
    expect(world.log).toEqual([]);
    world.ready = false;
    world.refuse = true;
    await go(1);
    expect(world.told).toHaveLength(1);
    [world.ready, world.refuse, world.answer] = [true, false, "go"];
    await go(1);
    expect([world.told.length, world.log]).toEqual([2, ["start wallet"]]);
  });

  it("takes her Stop as not today for a planned job, and rests the queue for a queued one", async () => {
    const planned = setup(whole, saturday);
    await planned.go(60);
    await planned.clock.letGo("wallet");
    planned.world.states.set("wallet", "idle");
    await planned.go(180);
    expect(planned.world.log).toEqual(["start wallet"]);

    const queued = setup({ ...emptyCalendar, queue: [{ job: "a", minutes: 5 }, { job: "b", minutes: 5 }], going: true }, saturday);
    await queued.go(0);
    await queued.clock.letGo("b");
    expect(queued.world.calendar.going).toBe(true);
    await queued.clock.letGo("a");
    queued.world.states.set("a", "idle");
    await queued.go(1);
    expect([queued.world.log, queued.world.told, queued.world.by]).toEqual([["start a"], [], ["queue"]]);
    expect(queued.world.calendar).toMatchObject({ going: false, queue: [{ job: "a" }, { job: "b" }] });
  });

  it("lets a planned hour come before the queue", async () => {
    const { world, go } = setup({ ...withDay(emptyCalendar, saturday, [beat]), queue: [{ job: "a", minutes: 60 }], going: true }, new Date(2026, 11, 26, 8, 30));
    await go(0);
    await go(30);
    await go(0);
    expect(world.log).toEqual(["start a", "stop a", "start beat"]);
  });
});
