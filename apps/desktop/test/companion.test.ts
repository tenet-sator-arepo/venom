import { progressOf, type GatewayEvent, type Task, type TaskMove } from "@venom/contracts";
import { describe, expect, it, vi } from "vitest";
import { CompanionController, type CompanionWindow, type MainWindow } from "../src/main/companion.ts";
import { companionView, confirmTitle, doneShowMs } from "../src/renderer/src/companion-state.ts";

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
    move: { name: "open", app: "Chrome", open: "https://mail.google.com/mail", profile: null },
    effects: ["reaches_outside"],
    status,
    detail: null,
    created_at: started,
    finished_at: null,
  };
}

const at = Date.parse("2026-12-02T08:01:14.000Z");

describe("what the companion on the screen shows", () => {
  it("shows the checklist while VENOM works on this computer, and nothing for another computer", () => {
    expect(companionView([goal("running")], () => [opening("done")], deviceId, at)).toMatchObject({ kind: "working", doing: "Open Chrome at Gmail's address." });
    expect(companionView([goal("running", { target_device_id: otherDevice })], () => [], deviceId, at)).toEqual({ kind: "hidden" });
  });

  it("asks VENOM's own question with the choices it sees", () => {
    const asking = goal("awaiting_confirmation", { asking: { question: "Which one is you, buddy?", choices: ["Novemba", "Cedrick"] } });
    expect(companionView([asking], () => [opening("done")], deviceId, at)).toMatchObject({ kind: "ask", question: { question: "Which one is you, buddy?", choices: ["Novemba", "Cedrick"] } });
  });

  it("turns a website check into one tap with the site's name", () => {
    const view = companionView([goal("awaiting_confirmation")], () => [opening("asking")], deviceId, at);
    expect(view).toMatchObject({ kind: "confirm", title: "Open mail.google.com?", website: true });
    expect(confirmTitle({ ...opening("asking"), move: { name: "key", key: "enter" }, intent: "Press Enter to send." })).toBe("Press Enter to send?");
  });

  it("keeps Done on the screen for a moment with how long it took, then goes away", () => {
    const done = goal("completed", { result: "Your Gmail is open." });
    expect(companionView([done], () => [], deviceId, at)).toMatchObject({ kind: "done", ok: true, seconds: 72 });
    expect(companionView([done], () => [], deviceId, Date.parse(done.updated_at) + doneShowMs + 1)).toEqual({ kind: "hidden" });
  });
});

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
  };
  const main: MainWindow & { minimized: boolean } = {
    minimized: false,
    isDestroyed: () => false,
    isMinimized: () => main.minimized,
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
  it("minimizes VENOM when a job starts here, sits above the taskbar, and brings VENOM back when it ends", async () => {
    const { companion, main } = windows();
    const controller = new CompanionController({
      create: () => companion,
      main: () => main,
      deviceId: () => deviceId,
      workArea: () => ({ x: 0, y: 0, width: 1920, height: 1152 }),
      restoreDelayMs: 5,
    });
    controller.follow(taskEvent(goal("running")));
    expect(main.minimized).toBe(true);
    controller.fit(424, 300, false);
    expect(companion.setBounds).toHaveBeenCalledWith({ x: 1484, y: 840, width: 424, height: 300 });
    expect(companion.visible).toBe(true);
    expect(companion.focus).not.toHaveBeenCalled();
    controller.fit(424, 420, true);
    expect(companion.focus).toHaveBeenCalledTimes(1);
    controller.follow(taskEvent(goal("completed")));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(main.minimized).toBe(false);
    controller.fit(0, 0, false);
    expect(companion.visible).toBe(false);
  });

  it("leaves VENOM alone for a job on another computer", () => {
    const { companion, main } = windows();
    const controller = new CompanionController({ create: () => companion, main: () => main, deviceId: () => deviceId, workArea: () => ({ x: 0, y: 0, width: 1920, height: 1152 }) });
    controller.follow(taskEvent(goal("running", { target_device_id: otherDevice })));
    expect(main.minimize).not.toHaveBeenCalled();
    expect(controller.engaged).toBeNull();
  });
});
