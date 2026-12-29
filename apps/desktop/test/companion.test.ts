import { progressOf, type GatewayEvent, type Message, type Task, type TaskMove } from "@venom/contracts";
import { describe, expect, it, vi } from "vitest";
import { CompanionController, type CompanionWindow, type MainWindow } from "../src/main/companion.ts";
import { companionView, confirmTitle, lastTalk, saidDuring, talkDuring } from "../src/renderer/src/companion-state.ts";
import { actOf, workedFor } from "../src/renderer/src/act-words.ts";
import { initialTasks, taskCount, taskGroups } from "../src/renderer/src/tasks-state.ts";
import type { Vision } from "../src/shared/bridge.ts";
import { orbWords, talkLook } from "../src/renderer/src/talk-words.ts";
import { headLook, headView } from "../src/renderer/src/head-view.ts";
import type { CallState } from "../src/renderer/src/voice/call.ts";

const accountId = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01";
const deviceId = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e02";
const otherDevice = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e09";
const taskId = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e03";
const moveId = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e04";
const started = "2026-12-02T08:00:00.000Z";

function goal(status: Task["status"], change: Partial<Task> = {}): Task {
  return {
    id: taskId,
    account_id: accountId,
    origin_device_id: deviceId,
    target_device_id: deviceId,
    request_text: "open chrome and go to my gmail",
    kind: "goal",
    plan: [],
    status,
    progress: progressOf([]),
    moves: 1,
    result: null,
    checklist: [
      { words: "Open Chrome", state: "done" },
      { words: "Pick your account", state: "now" },
      { words: "Open Gmail", state: "next" },
    ],
    asking: null,
    title: null,
    brief: null,
    by_heart: 0,
    direct: false,
    spoken: false,
    job: false,
    created_at: started,
    updated_at: "2026-12-02T08:01:12.000Z",
    ...change,
  };
}

function opening(status: TaskMove["status"]): TaskMove {
  return {
    id: moveId,
    task_id: taskId,
    number: 1,
    intent: "Open Chrome at Gmail's address.",
    seen: "The desktop is showing.",
    move: { name: "open", app: "Chrome", open: "https://mail.google.com/mail", profile: null, window: null },
    effects: ["reaches_outside"],
    status,
    detail: null,
    created_at: started,
    finished_at: null,
  };
}

describe("what the companion on the screen shows", () => {
  it("shows the checklist while VENOM works on this computer, and only the ready box for another computer", () => {
    expect(companionView([goal("running")], () => [opening("done")], deviceId)).toMatchObject({ kind: "working", doing: "Open Chrome at Gmail's address." });
    expect(companionView([goal("running", { target_device_id: otherDevice })], () => [], deviceId)).toEqual({ kind: "ready", last: null, talk: null });
  });

  it("asks VENOM's own question with the choices it sees", () => {
    const asking = goal("awaiting_confirmation", { asking: { question: "Which one is you, buddy?", choices: ["Novemba", "Cedrick"], stuck: null, pause: null } });
    expect(companionView([asking], () => [opening("done")], deviceId)).toMatchObject({ kind: "ask", question: { question: "Which one is you, buddy?", choices: ["Novemba", "Cedrick"] } });
  });

  it("shows the pause card with its stage when she took the mouse, not a plain question", () => {
    const soon = goal("awaiting_confirmation", { asking: { question: "I'm going to carry on, buddy.", choices: ["Wait", "Go on"], stuck: null, pause: "soon" } });
    expect(companionView([soon], () => [opening("done")], deviceId)).toMatchObject({ kind: "pause", stage: "soon", question: { choices: ["Wait", "Go on"] } });
  });

  it("shows the brain card, not a plain question, when VENOM paused because its thinking went wrong", () => {
    const stuck = { reason: "struggling", engine: { id: "dove", name: "Dove", level: "simple" }, stronger: { id: "turbo", name: "Turbo", level: "everyday" } } as const;
    const paused = goal("awaiting_confirmation", { asking: { question: "Oh buddy, my brain isn't thinking well on Dove right now.", choices: ["Switch to Turbo and carry on", "Keep trying"], stuck, pause: null } });
    expect(companionView([paused], () => [opening("done")], deviceId)).toMatchObject({ kind: "stuck", stuck, question: { choices: ["Switch to Turbo and carry on", "Keep trying"] } });
  });

  it("turns a website check into one tap with the site's name", () => {
    const view = companionView([goal("awaiting_confirmation")], () => [opening("asking")], deviceId);
    expect(view).toMatchObject({ kind: "confirm", title: "Open mail.google.com?", website: true });
    expect(confirmTitle({ ...opening("asking"), move: { name: "key", key: "enter" }, intent: "Press Enter to send." })).toBe("Press Enter to send?");
  });

  it("stays on the screen when the job ends, with the answer, and is ready for the next wish", () => {
    const done = goal("completed", { result: "Done. Your Gmail is open." });
    expect(companionView([done], () => [], deviceId)).toEqual({ kind: "ready", last: done, talk: null });
    expect(companionView([], () => [], deviceId)).toEqual({ kind: "ready", last: null, talk: null });
  });

  it("shows what she said while the job ran, and nothing from before it", () => {
    const before = line("01", "user", "open chrome and go to my gmail", "2026-12-02T07:59:59.000Z");
    const guide = line("02", "user", "use muncox", "2026-12-02T08:00:20.000Z");
    const reply = line("03", "venom", "Got it, carrying on with that.", "2026-12-02T08:00:21.000Z");
    expect(saidDuring([before, guide, reply], goal("running"))).toEqual([guide, reply]);
  });

  it("shows VENOM's chat answer to her newest words, but not words she said during a job or that started one", () => {
    const done = goal("completed");
    const asked = line("04", "user", "view the lanking", "2026-12-02T08:05:00.000Z");
    const answer = line("05", "venom", "Did you mean ranking?", "2026-12-02T08:05:03.000Z");
    expect(lastTalk([asked, answer], new Map(), [done])).toEqual({ asked, reply: answer, writing: null, failure: null });
    expect(lastTalk([asked], new Map([["r", { requestId: "r", origin: "r", askedId: asked.id, text: "Did you", failure: null }]]), [done])).toMatchObject({ reply: null, writing: "Did you" });
    expect(lastTalk([line("02", "user", "use muncox", "2026-12-02T08:00:20.000Z")], new Map(), [done])).toBeNull();
    expect(lastTalk([asked], new Map(), [done, goal("running", { created_at: "2026-12-02T08:05:01.000Z" })])).toBeNull();
  });
});

describe("the eye in the popup", () => {
  const doing = (status: TaskMove["status"], move: TaskMove["move"]): TaskMove => ({ ...opening(status), move });
  const screen: Vision = { kind: "screen", task: taskId, picture: "AAAA", width: 1280, height: 800, aim: { x: 10, y: 10, width: 80, height: 20 }, label: "Create report" };
  const words = (last: TaskMove | null, vision: Vision | null) => {
    const { verb, what } = actOf(last, vision);
    return what === null ? verb : `${verb} ${what}`;
  };

  it("says what VENOM is doing right now in plain words", () => {
    expect(words(null, null)).toBe("Looking at your screen");
    expect(words(null, screen)).toBe("Thinking");
    expect(words(doing("running", { name: "click", mark: 1, point: null, double: false }), screen)).toBe("Clicking Create report");
    expect(words(doing("running", { name: "read", file: "https://www.python.org/downloads/" }), null)).toBe("Reading python.org");
    expect(words(doing("done", { name: "read", file: "https://www.python.org/downloads/" }), null)).toBe("Thinking about python.org");
    expect(words(doing("running", { name: "read", file: "C:\\Users\\me\\Downloads\\report.pdf" }), null)).toBe("Reading report.pdf");
    expect(words(doing("done", { name: "key", key: "enter" }), screen)).toBe("Thinking");
  });

  it("counts the time of the job", () => {
    expect(workedFor(started, Date.parse(started) + 9_400)).toBe("9 s");
    expect(workedFor(started, Date.parse(started) + 125_000)).toBe("2:05");
    expect(workedFor(started, Date.parse(started) - 5_000)).toBe("0 s");
  });

  it("keeps the job that waits under the one in hand, and never says that one needs her", () => {
    const held = goal("awaiting_confirmation", { request_text: "find the opening hours" });
    const now = goal("running", { id: moveId, created_at: "2026-12-02T08:01:00.000Z" });
    expect(companionView([held, now], () => [opening("running")], deviceId)).toMatchObject({ kind: "working", task: now, held, move: { status: "running" } });
    expect(companionView([now], () => [], deviceId)).toMatchObject({ held: null, move: null });
    const state = { ...initialTasks, tasks: new Map([held, now].map((task) => [task.id, task])) };
    expect(taskGroups(state).map((group) => group.name)).toEqual(["running"]);
    expect(taskCount(state)).toEqual({ open: 2, needsYou: false });
    expect(taskCount({ ...state, tasks: new Map([[held.id, held]]) }).needsYou).toBe(true);
  });
});

describe("talking to VENOM on the phone", () => {
  const call = (phase: CallState["phase"], heard: string | null = null): CallState => ({ phase, heard, note: null });
  const job = goal("running", { spoken: true, origin_device_id: otherDevice });
  const live = companionView([job], () => [opening("running")], deviceId);

  it("leaves the usual popup on the computer when the words were said to the phone", () => {
    expect(headView(live, false)).toBeNull();
    expect(headView(companionView([goal("running", { spoken: true })], () => [], deviceId), false)).not.toBeNull();
  });

  it("shows what it heard, what it says back, and what a tap does", () => {
    expect(talkLook(live, call("waiting", "make the report"), "make the report", null)).toMatchObject({ mode: "think", words: "On it...", heard: "make the report" });
    expect(talkLook(companionView([], () => [], deviceId), call("waiting", "hello there"), "hello there", null)).toMatchObject({ words: "Hmm...", heard: "hello there" });
    expect(talkLook(live, call("listening"), "make the report", null)).toMatchObject({ mode: "listen", words: "I'm listening", heard: null });
    expect([orbWords(call("listening"), false), orbWords(call("waiting"), true), orbWords(call("speaking"), false), orbWords(call("away"), false)]).toEqual(["Stop talking and I send it", "Tap to add something", "Tap to interrupt me", "Tap to speak"]);
  });

  it("still shows the choices when its brain is stuck", () => {
    const stuck = { reason: "struggling", engine: { id: "dove", name: "Dove", level: "simple" }, stronger: { id: "turbo", name: "Turbo", level: "everyday" } } as const;
    const paused = companionView([goal("awaiting_confirmation", { asking: { question: "My brain is slow, buddy.", choices: ["Keep trying"], stuck, pause: null } })], () => [], deviceId);
    expect(talkLook(paused, call("waiting"), null, null)).toMatchObject({ words: "My brain is slow, buddy.", choices: [{ words: "Keep trying", kind: "say" }] });
  });
});

describe("VENOM's head, only for what she says out loud", () => {
  const away: CallState = { phase: "away", heard: null, note: null };
  const view = (task: Task, moves: readonly TaskMove[] = [opening("done")]) => companionView([task], () => moves, deviceId);
  const shown = (task: Task, moves?: readonly TaskMove[]) => headView(view(task, moves), false);

  it("comes only for what she says by voice, and leaves everything she types to the popup", () => {
    expect(shown(goal("running"))).toBeNull();
    expect(shown(goal("running", { direct: true }))).toBeNull();
    expect(shown(goal("completed", { result: "Done. Gmail is open." }))).toBeNull();
    expect(shown(goal("running", { spoken: true }))).toMatchObject({ line: null, busy: true, choices: [] });
    expect(headView({ kind: "ready", last: null, talk: null }, false)).toBeNull();
  });

  it("comes over anything while she is talking to it", () => {
    expect(headView(view(goal("running")), true)).toMatchObject({ words: "On it..." });
    expect(headView({ kind: "ready", last: null, talk: null }, true)).toMatchObject({ line: null, busy: false });
  });

  it("says what happened", () => {
    expect(headView(view(goal("completed", { spoken: true, result: "Done. Chrome is open now." })), true)).toMatchObject({ line: { key: taskId, words: "Chrome is open now.", tap: false }, busy: false });
    expect(headView(view(goal("stopped", { spoken: true })), true)).toMatchObject({ words: "I stopped there." });
  });

  it("asks with her choices, and a move that needs her waits for a tap", () => {
    const which = goal("awaiting_confirmation", { spoken: true, asking: { question: "Which one, buddy?", choices: ["Work", "Home"], stuck: null, pause: null } });
    expect(shown(which)).toMatchObject({ line: { tap: false }, choices: [{ words: "Work", kind: "say" }, { words: "Home", kind: "say" }] });
    expect(shown(goal("awaiting_confirmation", { spoken: true }), [opening("asking")])).toMatchObject({ line: { words: "Open mail.google.com?", tap: true }, choices: [{ kind: "decline" }, { kind: "approve" }] });
  });

  it("answers a question she asks between two instructions", () => {
    const asked = line("06", "user", "what is a tab?", "2026-12-02T08:05:00.000Z");
    const talk = { asked, reply: null, writing: null, failure: null };
    expect(headView({ kind: "ready", last: null, talk }, true)).toMatchObject({ line: null });
    const reply = line("07", "venom", "One **page** in the browser.", "2026-12-02T08:05:02.000Z");
    expect(headView({ kind: "ready", last: null, talk: { ...talk, reply } }, true)).toMatchObject({ line: { key: `${asked.id} answer`, words: "One page in the browser." } });
    const writing = headView({ kind: "ready", last: null, talk: { ...talk, writing: "It is one page in the browser. It" } }, true);
    expect(writing).toMatchObject({ line: { key: `${asked.id} answer`, more: true } });
    expect(headView({ kind: "ready", last: null, talk: { ...talk, writing: "It is one page in the" } }, true)).toMatchObject({ line: null });
  });

  it("answers her while a job goes on, and goes back to the job when she only gave it words for a new one", () => {
    const open = goal("running");
    const asked = line("06", "user", "how far are you?", "2026-12-02T08:05:00.000Z");
    const reply = line("07", "venom", "Chrome is open, buddy. I'm picking your account now.", "2026-12-02T08:05:02.000Z");
    const head = (messages: readonly Message[]) => headView(companionView([open], () => [], deviceId, undefined, (task) => talkDuring(messages, new Map(), task)), true);
    expect(head([asked])).toMatchObject({ line: null, words: "Hmm...", busy: true });
    expect(head([asked, reply])).toMatchObject({ line: { key: `${asked.id} answer`, words: reply.text }, busy: true });
    expect(head([asked, { ...reply, task_id: taskId }])).toMatchObject({ line: null });
    expect(head([line("05", "user", open.request_text, "2026-12-02T07:59:59.000Z")])).toMatchObject({ line: null, words: "On it..." });
  });

  it("listens, thinks and talks with its face", () => {
    const ended = headView(view(goal("completed", { spoken: true, result: "Done. Chrome is open now." })), true);
    const asking = headView(view(goal("awaiting_confirmation", { spoken: true }), [opening("asking")]), true);
    if (ended === null || asking === null) {
      throw new Error("The head is missing.");
    }
    expect(headLook(ended, { ...away, phase: "listening" }, true)).toMatchObject({ mode: "listen", words: "I'm listening" });
    expect(headLook(ended, { ...away, phase: "waiting", heard: "open my mail" }, true)).toMatchObject({ mode: "think", words: '"open my mail"' });
    expect(headLook(ended, { ...away, phase: "speaking" }, true)).toMatchObject({ mode: "talk", words: "Chrome is open now." });
    expect(headLook(asking, { ...away, phase: "waiting" }, true)).toMatchObject({ mode: "rest", choices: [{ kind: "decline" }, { kind: "approve" }] });
    expect(headLook(ended, { ...away, note: "No microphone." }, true)).toMatchObject({ mode: "rest", words: "No microphone." });
  });
});

function line(id: string, speaker: Message["speaker"], text: string, at: string): Message {
  return {
    id: `0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5f${id}`,
    account_id: accountId,
    device_id: deviceId,
    speaker,
    kind: "text",
    text,
    task_id: null,
    step_id: null,
    move_id: null,
    document: null,
    created_at: at,
  };
}

function windows() {
  const companion: CompanionWindow & { visible: boolean } = {
    visible: false,
    isDestroyed: () => false,
    isVisible: () => companion.visible,
    showInactive: vi.fn(() => {
      companion.visible = true;
    }),
    hide: vi.fn(() => {
      companion.visible = false;
    }),
    focus: vi.fn(),
    setBounds: vi.fn(),
    setOpacity: vi.fn(),
    setIgnoreMouseEvents: vi.fn(),
  };
  const main: MainWindow & { minimized: boolean } = {
    minimized: false,
    isDestroyed: () => false,
    isMinimized: () => main.minimized,
    isVisible: () => true,
    minimize: vi.fn(() => {
      main.minimized = true;
    }),
    restore: vi.fn(() => {
      main.minimized = false;
    }),
    show: vi.fn(),
    focus: vi.fn(),
  };
  return { companion, main };
}

function taskEvent(task: Task): GatewayEvent {
  return { type: "task", request_id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e05", sequence: 1, emitted_at: started, task };
}

describe("the companion window on the laptop", () => {
  function controller(marks: string[] = []) {
    const { companion, main } = windows();
    const control = new CompanionController({
      create: () => companion,
      main: () => main,
      deviceId: () => deviceId,
      workArea: () => ({ x: 0, y: 0, width: 1920, height: 1152 }),
      mark: (mark, words) => marks.push(`${mark}:${words}`),
    });
    return { control, companion, main };
  }

  it("steps away while VENOM is blocked, comes only when she opens it from the tray, and is back by itself once the block clears", () => {
    const { control, companion } = controller();
    control.follow(taskEvent(goal("running")));
    control.fit(424, 300, false);
    expect(companion.visible).toBe(true);

    control.blocked(true);
    expect(companion.visible).toBe(false);
    control.fit(424, 320, false);
    expect(companion.visible).toBe(false);
    control.reveal();
    expect(companion.visible).toBe(true);

    control.blocked(false);
    control.blocked(true);
    expect(companion.visible).toBe(false);
    control.blocked(false);
    expect(companion.visible).toBe(true);
  });

  it("minimizes VENOM when a job starts here, sits above the taskbar, and stays when the job ends", () => {
    const { control, companion, main } = controller();
    control.follow(taskEvent(goal("running")));
    expect(main.minimized).toBe(true);
    control.fit(424, 300, false);
    expect(companion.setBounds).toHaveBeenCalledWith({ x: 1484, y: 840, width: 424, height: 300 });
    expect(companion.visible).toBe(true);
    expect(companion.focus).not.toHaveBeenCalled();
    control.fit(424, 420, true);
    expect(companion.focus).toHaveBeenCalledTimes(1);
    control.follow(taskEvent(goal("completed")));
    expect(main.minimized).toBe(true);
    expect(companion.visible).toBe(true);
  });

  it("lets VENOM's own moves pass through the popup and takes them back after", () => {
    const { control, companion } = controller();
    control.stepAside(true);
    expect(companion.setIgnoreMouseEvents).not.toHaveBeenCalled();
    control.follow(taskEvent(goal("running")));
    control.fit(424, 300, false);
    control.stepAside(true);
    control.stepAside(false);
    expect(vi.mocked(companion.setIgnoreMouseEvents).mock.calls).toEqual([[true], [false]]);
  });

  it("puts the head at the top middle and lets her own clicks pass beside it, also after VENOM's moves", () => {
    const { control, companion } = controller();
    control.follow(taskEvent(goal("running", { spoken: true })));
    control.fit(404, 330, false, "crown");
    expect(companion.setBounds).toHaveBeenCalledWith({ x: 758, y: 0, width: 404, height: 330 });
    control.through(true);
    control.through(true);
    control.stepAside(true);
    control.stepAside(false);
    control.through(false);
    expect(vi.mocked(companion.setIgnoreMouseEvents).mock.calls).toEqual([[true, { forward: true }], [true], [true, { forward: true }], [false]]);
  });

  it("stays invisible until the new picture is drawn, so the old card never flashes before the head", () => {
    vi.useFakeTimers();
    const { companion, main } = windows();
    const shown: number[] = [];
    const control = new CompanionController({
      create: () => companion,
      main: () => main,
      deviceId: () => deviceId,
      workArea: () => ({ x: 0, y: 0, width: 1920, height: 1152 }),
      mark: () => undefined,
      shown: (ticket) => shown.push(ticket),
    });
    const opacity = () => vi.mocked(companion.setOpacity).mock.calls.map(([value]) => value);
    control.fit(404, 330, false, "crown");
    expect(companion.visible).toBe(true);
    expect(opacity()).toEqual([0]);
    control.fit(404, 350, false, "crown");
    expect(shown).toEqual([1]);
    control.drawn(1);
    expect(opacity()).toEqual([0, 1]);

    main.minimize();
    control.fit(424, 300, false, "corner");
    expect(shown).toEqual([1, 2]);
    control.drawn(1);
    expect(opacity()).toEqual([0, 1, 0]);
    vi.advanceTimersByTime(1200);
    expect(opacity()).toEqual([0, 1, 0, 1]);

    control.tuck();
    control.reveal();
    expect(shown).toEqual([1, 2, 3]);
    control.drawn(3);
    expect(opacity().at(-1)).toBe(1);
    vi.useRealTimers();
  });

  it("hides in the tray, marks the tray when a job ends, comes back when clicked, and comes back by itself for a new job or a question", () => {
    const marks: string[] = [];
    const { control, companion } = controller(marks);
    control.follow(taskEvent(goal("running")));
    control.fit(424, 300, false);
    control.tuck();
    expect(companion.visible).toBe(false);
    control.fit(424, 320, false);
    expect(companion.visible).toBe(false);
    control.follow(taskEvent(goal("completed")));
    expect(marks.at(-1)).toBe("news:VENOM · Done · click to open");
    control.reveal();
    expect(companion.visible).toBe(true);
    expect(marks.at(-1)).toBe("plain:VENOM");
    control.tuck();
    control.follow(taskEvent(goal("running", { id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e06" })));
    expect(control.tucked).toBe(false);
    expect(companion.visible).toBe(true);
    control.tuck();
    control.fit(424, 420, true);
    expect(control.tucked).toBe(false);
    expect(companion.visible).toBe(true);
  });

  it("stays hidden while the VENOM window is open, and shows once it is minimized", () => {
    const { control, companion, main } = controller();
    control.fit(424, 260, false);
    expect(companion.visible).toBe(false);
    main.minimize();
    control.mainChanged();
    expect(companion.visible).toBe(true);
    main.restore();
    control.mainChanged();
    expect(companion.visible).toBe(false);
  });

  it("shows the head over the open VENOM window when she calls it, also after she hid it", () => {
    const { control, companion, main } = controller();
    control.tuck();
    control.call();
    control.fit(404, 330, false, "crown");
    expect(companion.visible).toBe(true);
    expect(main.minimized).toBe(false);
    control.fit(0, 0, false);
    control.fit(424, 260, false, "corner");
    expect(companion.visible).toBe(false);
  });

  it("leaves VENOM alone for a job on another computer", () => {
    const { control, main } = controller();
    control.follow(taskEvent(goal("running", { target_device_id: otherDevice })));
    expect(main.minimize).not.toHaveBeenCalled();
    expect(control.engaged).toBeNull();
  });
});
