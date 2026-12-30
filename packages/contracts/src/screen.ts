import { z } from "zod";
import { Id, Timestamp } from "./primitives.ts";
import { Effect, goalLimits } from "./records.ts";
import { contracts } from "./registry.ts";
import { ruleLimits } from "./rules.ts";

export const screenLimits = {
  pictureCharacters: 2_000_000,
  pictureSide: 4096,
  marks: 60,
  markName: 120,
  windowTitle: 300,
  appName: 120,
  openWindows: 15,
  windowNumber: 999,
  tabs: 20,
  typedText: 2000,
  scrollSteps: 10,
  strokePoints: 40,
  presses: 20,
  pauseSeconds: 10,
  downloadSeconds: 60,
  downloads: 10,
  changes: 8,
  change: 300,
  fileName: 260,
  intent: 200,
  seen: 1500,
  question: 500,
  answer: 4000,
  reason: 300,
  brief: 120,
  detail: 300,
  moves: 40,
  guidance: 10,
  thumbnail: 200_000,
  thumbnailWidth: 480,
  readText: 60_000,
  command: 6000,
  runSeconds: 60,
  secretAsking: 160,
  secretDigits: 12,
  sealedSeconds: 60,
  places: 80,
  placeTitle: 80,
  placeUrl: 300,
  placeProfile: 120,
} as const;

const said = (limit: number) => z.string().min(1).max(limit).regex(/\S/);
const coordinate = z.int().min(0).max(screenLimits.pictureSide);
const markNumber = z.int().min(1).max(screenLimits.marks);

export const ScreenPoint = z
  .strictObject({ x: coordinate, y: coordinate })
  .register(contracts, { id: "ScreenPoint" });

export const ScreenBox = z
  .strictObject({
    x: coordinate,
    y: coordinate,
    width: z.int().min(1).max(screenLimits.pictureSide),
    height: z.int().min(1).max(screenLimits.pictureSide),
  })
  .register(contracts, { id: "ScreenBox" });

export const ScreenMarkKind = z
  .enum(["button", "link", "box", "check", "list", "item", "tab", "menu", "text", "other"])
  .register(contracts, { id: "ScreenMarkKind" });

export const ScreenSpot = z
  .strictObject({
    kind: ScreenMarkKind,
    name: z.string().max(screenLimits.markName),
    password: z.boolean(),
  })
  .register(contracts, { id: "ScreenSpot" });

export const ScreenMark = z
  .strictObject({
    id: markNumber,
    kind: ScreenMarkKind,
    name: z.string().max(screenLimits.markName),
    editable: z.boolean(),
    password: z.boolean(),
    box: ScreenBox,
  })
  .register(contracts, { id: "ScreenMark" });

export const MoveTarget = z
  .strictObject({
    kind: ScreenMarkKind.nullable(),
    name: z.string().max(screenLimits.markName).nullable(),
    window: z.string().max(screenLimits.windowTitle).nullable(),
  })
  .register(contracts, { id: "MoveTarget" });

export const OpenWindow = z
  .strictObject({
    number: z.int().min(1).max(screenLimits.windowNumber),
    app: z.string().max(screenLimits.appName),
    title: z.string().max(screenLimits.windowTitle),
    tabs: z.array(z.string().min(1).max(screenLimits.markName)).max(screenLimits.tabs).default([]),
    profile: z.string().max(screenLimits.placeProfile).nullable().default(null),
  })
  .register(contracts, { id: "OpenWindow" });

export const nothingChanged = "Nothing visible changed.";
export const pictureChanged = "The picture changed, but no button, box or text that can be named did. Look at the picture to see whether it is what you wanted.";

export const ScreenDownloads = z
  .strictObject({
    started: z.int().min(0).max(screenLimits.downloads),
    going: z.int().min(0).max(screenLimits.downloads),
    finished: z.array(z.string().min(1).max(screenLimits.fileName)).max(screenLimits.downloads),
  })
  .register(contracts, { id: "ScreenDownloads" });

export const FileReading = z
  .strictObject({
    file: z.string().min(1).max(screenLimits.fileName),
    text: z.string().max(screenLimits.readText),
    cut: z.boolean(),
  })
  .register(contracts, { id: "FileReading" });

export const SavedPlace = z
  .strictObject({
    browser: z.string().min(1).max(screenLimits.appName),
    profile: z.string().max(screenLimits.placeProfile),
    account: z.string().max(screenLimits.placeProfile).nullable().default(null),
    kind: z.enum(["profile", "shortcut", "bookmark"]),
    title: z.string().max(screenLimits.placeTitle),
    url: z.string().min(1).max(screenLimits.placeUrl).regex(/^https?:\/\//),
  })
  .register(contracts, { id: "SavedPlace" });

export const CommandOutput = z
  .strictObject({
    command: said(screenLimits.command),
    output: z.string().max(screenLimits.readText),
    code: z.int().nullable(),
    cut: z.boolean(),
  })
  .register(contracts, { id: "CommandOutput" });

export const Observation = z
  .strictObject({
    picture: z.string().min(1).max(screenLimits.pictureCharacters).regex(/^[A-Za-z0-9+/]+={0,2}$/),
    width: z.int().min(1).max(screenLimits.pictureSide),
    height: z.int().min(1).max(screenLimits.pictureSide),
    window: z.string().max(screenLimits.windowTitle),
    app: z.string().max(screenLimits.appName),
    marks: z.array(ScreenMark).max(screenLimits.marks),
    focused: markNumber.nullable(),
    calm: z.boolean().default(true),
    greyed: z.array(z.string().min(1).max(screenLimits.markName)).max(20).nullish(),
    open: z.array(OpenWindow).max(screenLimits.openWindows).default([]),
    downloads: ScreenDownloads.nullable().default(null),
    changed: z.array(z.string().min(1).max(screenLimits.change)).max(screenLimits.changes).nullable().default(null),
    reading: FileReading.nullable().default(null),
    ran: CommandOutput.nullable().default(null),
    places: z.array(SavedPlace).max(screenLimits.places).nullable().default(null),
  })
  .superRefine((seen, context) => {
    if (seen.marks.some((mark, index) => mark.id !== index + 1)) {
      context.addIssue({ code: "custom", path: ["marks"], message: "Marks are numbered 1, 2, 3 and so on, in order." });
    }
    if (seen.focused !== null && seen.focused > seen.marks.length) {
      context.addIssue({ code: "custom", path: ["focused"], message: "The focused mark must be one of the marks." });
    }
  })
  .register(contracts, { id: "Observation" });

export const screenKeys = [
  "enter", "tab", "escape", "backspace", "delete",
  "up", "down", "left", "right", "page_up", "page_down", "home", "end",
  "ctrl+a", "ctrl+c", "ctrl+v", "ctrl+f", "ctrl+l", "ctrl+t", "ctrl+w", "ctrl+home", "ctrl+end",
  "alt+left", "alt+tab", "win", "win+d", "f5",
  "win+up", "win+down", "shift+tab", "ctrl+tab", "space",
] as const;

export const ScreenKey = z.enum(screenKeys).register(contracts, { id: "ScreenKey" });

export const ScreenClick = z
  .strictObject({
    name: z.literal("click"),
    mark: markNumber.nullable(),
    point: ScreenPoint.nullable(),
    double: z.boolean(),
  })
  .superRefine((click, context) => {
    if ((click.mark === null) === (click.point === null)) {
      context.addIssue({ code: "custom", path: ["mark"], message: "A click names exactly one of a mark or a point." });
    }
  })
  .register(contracts, { id: "ScreenClick" });

export const ScreenType = z
  .strictObject({
    name: z.literal("type"),
    text: z.string().min(1).max(screenLimits.typedText),
    mark: markNumber.nullable(),
    enter: z.boolean(),
  })
  .register(contracts, { id: "ScreenType" });

export const ScreenKeyPress = z
  .strictObject({
    name: z.literal("key"),
    key: ScreenKey,
  })
  .register(contracts, { id: "ScreenKeyPress" });

export const screenShortcut = /^(?:ctrl\+)?(?:alt\+)?(?:shift\+)?(?:[a-z0-9]|f(?:[1-9]|1[0-2])|enter|tab|escape|space|backspace|delete|insert|up|down|left|right|page_up|page_down|home|end|plus|minus|comma|period|slash|backslash|semicolon|quote|backquote|bracket_left|bracket_right)$/;

export const ScreenShortcut = z
  .strictObject({
    name: z.literal("shortcut"),
    keys: z.string().max(40).regex(screenShortcut),
    times: z.int().min(1).max(screenLimits.presses).default(1),
  })
  .register(contracts, { id: "ScreenShortcut" });

export const ScreenDraw = z
  .strictObject({
    name: z.literal("draw"),
    path: z.array(ScreenPoint).min(1).max(screenLimits.strokePoints),
    button: z.enum(["left", "right", "middle"]).default("left"),
    hold: z.array(z.enum(["ctrl", "shift", "alt"])).max(3).default([]),
  })
  .refine((draw) => draw.path.length > 1 || draw.button !== "left" || draw.hold.length > 0, { path: ["path"], message: "One point with the left button is a click. Use click for it." })
  .register(contracts, { id: "ScreenDraw" });

export const ScreenScroll = z
  .strictObject({
    name: z.literal("scroll"),
    direction: z.enum(["up", "down"]),
    steps: z.int().min(1).max(screenLimits.scrollSteps),
    mark: markNumber.nullable(),
  })
  .register(contracts, { id: "ScreenScroll" });

export const ScreenOpen = z
  .strictObject({
    name: z.literal("open"),
    app: said(80),
    open: said(400).nullable(),
    profile: said(120).nullable().default(null),
    window: z.int().min(1).max(screenLimits.windowNumber).nullable().default(null),
  })
  .register(contracts, { id: "ScreenOpen" });

export const ScreenPause = z
  .strictObject({
    name: z.literal("pause"),
    seconds: z.int().min(1).max(screenLimits.downloadSeconds),
    download: z.boolean().optional(),
  })
  .refine((pause) => pause.download === true || pause.seconds <= screenLimits.pauseSeconds, { message: `A pause that is not for a download lasts at most ${screenLimits.pauseSeconds} seconds.`, path: ["seconds"] })
  .register(contracts, { id: "ScreenPause" });

export const ScreenRead = z
  .strictObject({
    name: z.literal("read"),
    file: said(screenLimits.fileName),
  })
  .register(contracts, { id: "ScreenRead" });

export const ScreenRun = z
  .strictObject({
    name: z.literal("run"),
    command: said(screenLimits.command),
  })
  .register(contracts, { id: "ScreenRun" });

export const unsealedWords = "You chose not to give the secret, so VENOM left that box empty.";

export const ScreenSecretKind = z.enum(["password", "code", "pin"]).register(contracts, { id: "ScreenSecretKind" });

export const ScreenSecret = z
  .strictObject({
    name: z.literal("secret"),
    mark: markNumber,
    kind: ScreenSecretKind,
    digits: z.int().min(4).max(screenLimits.secretDigits).nullable().default(null),
    asking: said(screenLimits.secretAsking),
  })
  .register(contracts, { id: "ScreenSecret" });

export const ScreenMove = z
  .discriminatedUnion("name", [ScreenClick, ScreenType, ScreenKeyPress, ScreenScroll, ScreenOpen, ScreenPause, ScreenRead, ScreenRun, ScreenSecret, ScreenShortcut, ScreenDraw])
  .register(contracts, { id: "ScreenMove" });

export const MoveOutcome = z
  .enum(["done", "failed", "refused", "declined", "stopped"])
  .register(contracts, { id: "MoveOutcome" });

export const MoveStatus = z
  .enum(["asking", "running", ...MoveOutcome.options])
  .register(contracts, { id: "MoveStatus" });

export const PastMove = z
  .strictObject({
    intent: said(screenLimits.intent),
    move: ScreenMove,
    outcome: MoveOutcome,
    detail: said(screenLimits.detail),
    seen: said(screenLimits.seen).nullable().default(null),
  })
  .register(contracts, { id: "PastMove" });

export const sureLimit = 8;

export const SureMove = z
  .strictObject({
    intent: said(screenLimits.intent),
    effects: z.array(Effect).max(5),
    name: z.enum(["click", "type", "key"]),
    mark: markNumber.nullable().default(null),
    text: z.string().min(1).max(screenLimits.typedText).nullable().default(null),
    key: ScreenKey.nullable().default(null),
    enter: z.boolean().default(false),
  })
  .register(contracts, { id: "SureMove" });

export function sureScreenMove(sure: SureMove): ScreenMove | null {
  switch (sure.name) {
    case "click":
      return sure.mark === null ? null : { name: "click", mark: sure.mark, point: null, double: false };
    case "type":
      return sure.text === null ? null : { name: "type", text: sure.text, mark: sure.mark, enter: sure.enter };
    case "key":
      return sure.key === null ? null : { name: "key", key: sure.key };
  }
}

export const MakeMove = z
  .strictObject({
    kind: z.literal("move"),
    intent: said(screenLimits.intent),
    effects: z.array(Effect).max(5),
    rule: z.int().min(1).max(ruleLimits.rules).nullable().default(null),
    move: ScreenMove,
    then: z.array(SureMove).max(sureLimit).default([]),
    finish: said(screenLimits.answer).nullable().default(null),
  })
  .register(contracts, { id: "MakeMove" });

export const AskUser = z
  .strictObject({
    kind: z.literal("ask"),
    question: said(screenLimits.question),
    choices: z.array(said(goalLimits.choiceWords)).max(goalLimits.choices).nullable().default(null),
  })
  .register(contracts, { id: "AskUser" });

export const GoalDone = z
  .strictObject({ kind: z.literal("done"), answer: said(screenLimits.answer), brief: said(screenLimits.brief).nullable().default(null) })
  .register(contracts, { id: "GoalDone" });

export const GoalCannot = z
  .strictObject({ kind: z.literal("cannot"), reason: said(screenLimits.reason), brief: said(screenLimits.brief).nullable().default(null) })
  .register(contracts, { id: "GoalCannot" });

export const MoveChoice = z
  .discriminatedUnion("kind", [MakeMove, AskUser, GoalDone, GoalCannot])
  .register(contracts, { id: "MoveChoice" });

export const Approach = z
  .strictObject({
    way: said(goalLimits.way),
    backups: z.array(said(goalLimits.way)).max(goalLimits.backups),
    done_when: said(goalLimits.way),
  })
  .register(contracts, { id: "Approach" });

export const NextMove = z
  .strictObject({
    seen: said(screenLimits.seen),
    approach: Approach.nullable().default(null),
    steps: z.array(said(goalLimits.stepWords)).min(1).max(goalLimits.steps).nullable().default(null),
    on: z.int().min(1).max(goalLimits.steps).nullable().default(null),
    title: said(goalLimits.title).nullable().default(null),
    advisor: said(goalLimits.title).nullable().default(null),
    next: MoveChoice,
  })
  .register(contracts, { id: "NextMove" });

export const TaskMove = z
  .strictObject({
    id: Id,
    task_id: Id,
    number: z.int().min(1),
    intent: said(screenLimits.intent),
    seen: said(screenLimits.seen),
    move: ScreenMove,
    effects: z.array(Effect).max(5),
    status: MoveStatus,
    detail: said(screenLimits.detail).nullable(),
    created_at: Timestamp,
    finished_at: Timestamp.nullable(),
  })
  .register(contracts, { id: "TaskMove" });

export const TaskMoves = z
  .strictObject({ moves: z.array(TaskMove).max(screenLimits.moves) })
  .register(contracts, { id: "TaskMoves" });

export const Thumbnail = z
  .string()
  .min(1)
  .max(screenLimits.thumbnail)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/)
  .register(contracts, { id: "Thumbnail" });

export type ScreenPoint = z.infer<typeof ScreenPoint>;
export type ScreenBox = z.infer<typeof ScreenBox>;
export type ScreenMarkKind = z.infer<typeof ScreenMarkKind>;
export type ScreenSpot = z.infer<typeof ScreenSpot>;
export type ScreenMark = z.infer<typeof ScreenMark>;
export type MoveTarget = z.infer<typeof MoveTarget>;
export type Observation = z.infer<typeof Observation>;
export type OpenWindow = z.infer<typeof OpenWindow>;
export type ScreenDownloads = z.infer<typeof ScreenDownloads>;
export type ScreenKey = z.infer<typeof ScreenKey>;
export type ScreenClick = z.infer<typeof ScreenClick>;
export type ScreenType = z.infer<typeof ScreenType>;
export type ScreenKeyPress = z.infer<typeof ScreenKeyPress>;
export type ScreenScroll = z.infer<typeof ScreenScroll>;
export type ScreenOpen = z.infer<typeof ScreenOpen>;
export type ScreenPause = z.infer<typeof ScreenPause>;
export type ScreenRead = z.infer<typeof ScreenRead>;
export type ScreenRun = z.infer<typeof ScreenRun>;
export type ScreenSecretKind = z.infer<typeof ScreenSecretKind>;
export type ScreenSecret = z.infer<typeof ScreenSecret>;
export type CommandOutput = z.infer<typeof CommandOutput>;
export type SavedPlace = z.infer<typeof SavedPlace>;
export type FileReading = z.infer<typeof FileReading>;
export type ScreenMove = z.infer<typeof ScreenMove>;
export type MoveOutcome = z.infer<typeof MoveOutcome>;
export type MoveStatus = z.infer<typeof MoveStatus>;
export type TaskMove = z.infer<typeof TaskMove>;
export type TaskMoves = z.infer<typeof TaskMoves>;
export type Thumbnail = z.infer<typeof Thumbnail>;
export type PastMove = z.infer<typeof PastMove>;
export type SureMove = z.infer<typeof SureMove>;
export type MakeMove = z.infer<typeof MakeMove>;
export type AskUser = z.infer<typeof AskUser>;
export type GoalDone = z.infer<typeof GoalDone>;
export type GoalCannot = z.infer<typeof GoalCannot>;
export type MoveChoice = z.infer<typeof MoveChoice>;
export type Approach = z.infer<typeof Approach>;
export type NextMove = z.infer<typeof NextMove>;
