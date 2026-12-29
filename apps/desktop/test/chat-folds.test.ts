import type { Message, Task } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { bareWords, briefWords, foldTasks, foldTitle, isSettled, jobTitle } from "../src/renderer/src/chat-folds.ts";

const account = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01";
const laptop = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e02";
const done = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e70";
const waiting = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e71";

function task(id: string, status: Task["status"], request = "open notepad and type sed"): Task {
  return {
    id,
    account_id: account,
    origin_device_id: laptop,
    target_device_id: laptop,
    request_text: request,
    kind: "goal",
    plan: [],
    status,
    progress: { done: 0, counted: 0, skipped: 0, ignored: 0, total: 0, percent: 0 },
    moves: 2,
    result: null,
    checklist: [],
    asking: null,
    title: null,
    brief: null,
    by_heart: 0,
    direct: false,
    spoken: false,
    job: false,
    created_at: "2026-11-29T09:00:00Z",
    updated_at: "2026-11-29T09:01:00Z",
  };
}

function message(id: string, speaker: Message["speaker"], kind: Message["kind"], taskId: string | null, at = "2026-11-29T09:00:00Z", words = "words"): Message {
  return {
    id: `0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5f${id}`,
    account_id: account,
    device_id: laptop,
    speaker,
    kind,
    text: words,
    task_id: taskId,
    step_id: null,
    move_id: null,
    document: null,
    created_at: at,
  };
}

describe("finished jobs fold into one box in the chat", () => {
  it("folds every VENOM message of a finished job into its last one, and leaves open jobs and her own words alone", () => {
    const messages = [
      message("01", "user", "text", null),
      message("02", "venom", "report", done, "2026-11-29T09:00:10Z"),
      message("03", "venom", "report", done, "2026-11-29T09:00:50Z"),
      message("04", "user", "text", null, "2026-11-29T09:02:00Z"),
      message("05", "venom", "report", waiting, "2026-11-29T09:02:10Z"),
    ];
    const tasks = new Map([
      [done, task(done, "completed")],
      [waiting, task(waiting, "planned")],
    ]);
    const folds = foldTasks(messages, tasks);
    const head = folds.heads.get(messages[2]?.id ?? "");
    expect([...folds.heads.keys()]).toEqual([messages[2]?.id]);
    expect(head?.messages.map((item) => item.id)).toEqual([messages[1]?.id, messages[2]?.id]);
    expect(head?.request).toBe("open notepad and type sed");
    expect([...folds.hidden]).toEqual([messages[1]?.id]);
  });

  it("takes what she said while the job ran, and VENOM's short reply, into the job's box, which sits where the job ended", () => {
    const messages = [
      message("21", "user", "text", null, "2026-11-29T08:59:59Z", "check my credits"),
      message("22", "venom", "report", done, "2026-11-29T09:00:05Z"),
      message("23", "user", "text", null, "2026-11-29T09:00:20Z", "use muncox"),
      message("24", "venom", "text", null, "2026-11-29T09:00:21Z", "Got it, carrying on with that."),
      message("25", "venom", "report", done, "2026-11-29T09:01:00Z"),
      message("26", "user", "text", null, "2026-11-29T09:03:00Z", "thanks"),
    ];
    const folds = foldTasks(messages, new Map([[done, task(done, "completed")]]));
    const head = folds.heads.get(messages[4]?.id ?? "");
    expect(head?.said.map((item) => item.text)).toEqual(["use muncox", "Got it, carrying on with that."]);
    expect([...folds.hidden].sort()).toEqual([messages[1]?.id, messages[2]?.id, messages[3]?.id].sort());
    expect(folds.hidden.has(messages[0]?.id ?? "")).toBe(false);
    expect(folds.hidden.has(messages[5]?.id ?? "")).toBe(false);
  });

  it("also folds old jobs the computer no longer lists, named from what she asked, but never a new one it has not heard of yet", () => {
    const old = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e72";
    const fresh = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e73";
    const messages = [
      message("11", "user", "text", null, "2026-11-20T08:00:00Z", "open calculator and add 1+2"),
      message("12", "venom", "report", old, "2026-11-20T08:01:00Z"),
      message("13", "venom", "report", fresh, "2026-11-29T10:00:00Z"),
    ];
    const folds = foldTasks(messages, new Map([[done, task(done, "completed")]]));
    expect(folds.heads.get(messages[1]?.id ?? "")).toEqual({ task: null, request: "open calculator and add 1+2", messages: [messages[1]], said: [] });
    expect(folds.heads.has(messages[2]?.id ?? "")).toBe(false);
  });

  it("counts a job as finished only once it is done, did not finish, or was stopped", () => {
    expect(["completed", "failed", "cancelled", "stopped"].map((status) => isSettled(task(done, status as Task["status"])))).toEqual([true, true, true, true]);
    expect(["created", "planned", "running", "awaiting_confirmation"].map((status) => isSettled(task(done, status as Task["status"])))).toEqual([false, false, false, false]);
    expect(isSettled(undefined)).toBe(false);
  });

  it("names a job by the model's title, or by her own words until the title comes, and keeps her words tidy", () => {
    expect(jobTitle({ ...task(done, "running"), title: "C drive space" }, "How much free space is left on my C drive?")).toBe("C drive space");
    expect(jobTitle({ ...task(done, "running"), title: null }, "how much free space is left on my C drive?")).toBe("How much free space is left on my C drive?");
    expect(jobTitle(null, "book a table for two")).toBe("Book a table for two");
    expect(foldTitle('  "can you   open notepad\nand type sed '.concat('"'))).toBe("Can you open notepad and type sed");
  });

  it("gives the popup a short headline: the brain's own, or the first sentence of the answer for older jobs", () => {
    expect(briefWords({ ...task(done, "completed"), brief: "Node.js 26.15 installer is in Downloads" })).toBe("Node.js 26.15 installer is in Downloads");
    expect(briefWords({ ...task(done, "completed"), result: "Done. I opened Notepad and typed sed. It is still open." })).toBe("I opened Notepad and typed sed");
    expect(briefWords({ ...task(done, "completed"), result: `Done. ${"word ".repeat(40)}` })).toHaveLength(90);
    expect(briefWords({ ...task(done, "completed"), result: null })).toBeNull();
    expect(briefWords({ ...task(done, "completed"), result: "Done. **shop** and `app` are hosted. More below." })).toBe("shop and app are hosted");
    expect(bareWords("## Found\n- **shop**: hosted\n- app_dhdealz: 2 * 3")).toBe("Found\nshop: hosted\napp_dhdealz: 2 * 3");
  });
});
