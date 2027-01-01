import { nothingChanged, Observation, pictureChanged, type EngineId, type PastMove, type ScreenMark, type ScreenMove, type SureMove } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { besideGreyed, betweenWindows, clickedKey, clicksAround, countsAsTry, deadSpot, dragsFile, fetchedAgain, noteStill, pressedAgain, same, sameMoveKey, sinceTyping, spotsClicked, strongerEngine, sureSteps, triedEnough, triedStep, typedAgain, worksSameBox, type StepTries } from "../src/loop.ts";
import { pairedWords } from "../src/words.ts";

const box = { x: 10, y: 10, width: 100, height: 30 };

const marks: ScreenMark[] = [
  { id: 1, kind: "button", name: "Profile menu", editable: false, password: false, box },
  { id: 2, kind: "button", name: "Slasher", editable: false, password: false, box },
  { id: 3, kind: "button", name: "Ngabonziza", editable: false, password: false, box },
  { id: 4, kind: "button", name: "", editable: false, password: false, box },
];

const seen = Observation.parse({ picture: "QUJD", width: 1280, height: 800, window: "New Tab - Google Chrome", app: "Chrome", marks, focused: null });

function onMark(mark: number): ScreenMove {
  return { name: "click", mark, point: null, double: false };
}

function atPoint(x: number, y: number): ScreenMove {
  return { name: "click", mark: null, point: { x, y }, double: false };
}

function clicked(mark: number, outcome: PastMove["outcome"] = "done"): PastMove {
  return { intent: "Click it", move: onMark(mark), outcome, detail: `Clicked mark ${mark} '${marks[mark - 1]?.name ?? ""}' in 'New Tab'.`, seen: null };
}

function pointed(x: number, y: number): PastMove {
  return { intent: "Click it", move: atPoint(x, y), outcome: "done", detail: `Clicked at ${x},${y}.`, seen: null };
}

function typed(mark: number, text: string): PastMove {
  return { intent: "Type it", move: { name: "type", text, mark, enter: false }, outcome: "done", detail: `Typed ${text.length} characters into mark ${mark} '${marks[mark - 1]?.name ?? ""}' and checked that it arrived.`, seen: null };
}

function pressed(): PastMove {
  return { intent: "Clear it", move: { name: "key", key: "backspace" }, outcome: "done", detail: "Pressed backspace.", seen: null };
}

describe("working the same box again and again", () => {
  const typing: ScreenMove = { name: "type", text: "11000", mark: 2, enter: false };

  it("stops a fifth try on the same box after four tries in a row that typed into it, whatever was typed and whatever keys came between", () => {
    expect(worksSameBox(typing, seen, [typed(2, "11"), clicked(2), pressed(), typed(2, "110"), clicked(2)])).toBe(true);
    expect(worksSameBox(onMark(2), seen, [typed(2, "1"), typed(2, "11"), typed(2, "110"), typed(2, "1100")])).toBe(true);
  });

  it("lets a box be worked on when the tries are fewer, broken by another box, or only clicks that changed the screen", () => {
    expect(worksSameBox(typing, seen, [typed(2, "11"), clicked(2), typed(2, "110")])).toBe(false);
    expect(worksSameBox(typing, seen, [typed(2, "11"), clicked(2), clicked(1), typed(2, "110"), clicked(2)])).toBe(false);
    expect(worksSameBox(onMark(2), seen, [clicked(2), clicked(2), clicked(2), clicked(2)])).toBe(false);
    expect(worksSameBox(typing, seen, [typed(4, "a"), typed(4, "b"), typed(4, "c"), typed(4, "d")])).toBe(false);
  });
});

describe("a greyed button", () => {
  const mark = (id: number, name: string): ScreenMark => ({ id, kind: "button", name, editable: false, password: false, box: { x: 0, y: 0, width: 9, height: 9 } });
  const click = (at: number): ScreenMove => ({ name: "click", mark: at, point: null, double: false });
  const studio = { marks: [mark(1, "Publish"), mark(2, "Close")], greyed: ["Save", "Undo"] };

  it("never lets another button be pressed in its place", () => {
    expect(besideGreyed(click(1), "Click the Save button at the top right", studio)).toContain('"Save" is greyed out');
    expect(besideGreyed(click(1), "Click Publish and then Save", studio)).toBeNull();
    expect(besideGreyed(click(2), "Leave the window, it is saved", studio)).toBeNull();
    expect(besideGreyed(click(1), "Click the Save button", { ...studio, greyed: null })).toBeNull();
    expect(besideGreyed(click(1), "Click the Save button", { ...studio, marks: [...studio.marks, mark(3, "Save")] })).toBeNull();
  });
});

describe("leaving a step that does not move", () => {
  const after = (moves: readonly boolean[]) => moves.reduce<StepTries | undefined>((tries, moved) => triedStep(tries, moved), undefined);

  it("says so when half of the last eight moves changed nothing, and gives up only when it goes on like that", () => {
    expect(after([true, false, true, false, true, false])?.told).toBe(false);
    const stuck = after([true, false, true, false, true, false, false]);
    expect(stuck).toMatchObject({ told: true, wasted: 0 });
    expect(triedEnough([false, false, false].reduce(triedStep, stuck as StepTries))).toBe(false);
    expect(triedEnough([false, false, true, false, false].reduce(triedStep, stuck as StepTries))).toBe(true);
  });

  it("does not count a move that drew in the picture or a command that ran, but counts one that failed or did nothing", () => {
    const ran = { output: "Made beat.mid", ok: true } as unknown as Observation["ran"];
    expect(countsAsTry({ changed: [nothingChanged], ran: null }, false)).toBe(true);
    expect(countsAsTry({ changed: [pictureChanged], ran: null }, false)).toBe(false);
    expect(countsAsTry({ changed: [nothingChanged], ran }, false)).toBe(false);
    expect(countsAsTry({ changed: null, ran: null }, false)).toBe(false);
    expect(countsAsTry({ changed: [pictureChanged], ran: null }, true)).toBe(true);
  });

  it("never minds a long step that really moves on", () => {
    const long = after(Array.from({ length: 60 }, (_, index) => index % 4 !== 0));
    expect(long).toMatchObject({ told: false, wasted: 0 });
  });
});

describe("clicking inside a picture", () => {
  it("does not press the same spot a third time, because that only switches it on and off", () => {
    const spots = spotsClicked([pointed(108, 583), clicked(1), pointed(258, 583), pointed(110, 580)]);
    expect(spots).toHaveLength(3);
    expect(pressedAgain({ x: 108, y: 583 }, spots)).toBe(true);
    expect(pressedAgain({ x: 258, y: 583 }, spots)).toBe(false);
    expect(pressedAgain({ x: 108, y: 583 }, [...spots, ...Array.from({ length: 8 }, (_, index) => ({ x: 300 + index * 40, y: 100 }))])).toBe(false);
  });
});

describe("a message that comes back in a file window", () => {
  const path = "C:\\Users\\her\\VENOM Projects\\Beat\\drums.mid";
  const entered = (text: string): PastMove => ({ intent: "Type the path", move: { name: "type", text, mark: 1, enter: true }, outcome: "done", detail: "Typed.", seen: null });

  it("lets VENOM press OK every time the message is new, because it typed in between", () => {
    const past = [entered(path), pointed(742, 396), entered(path), pointed(742, 396), entered(path)];
    expect(pressedAgain({ x: 742, y: 396 }, spotsClicked(past))).toBe(true);
    expect(pressedAgain({ x: 742, y: 396 }, spotsClicked(sinceTyping(past)))).toBe(false);
    expect(sinceTyping([pointed(1, 1)])).toHaveLength(1);
  });

  it("does not type the same refused text a third time", () => {
    const again = entered(path).move;
    expect(typedAgain(again, [entered(path)])).toBe(false);
    expect(typedAgain(again, [entered(path), pointed(742, 396), entered(path)])).toBe(true);
    expect(typedAgain({ name: "type", text: "128", mark: 1, enter: true }, [entered("128"), entered("128")])).toBe(false);
  });
});

describe("dragging a file between windows", () => {
  const draw = (points: number): ScreenMove => ({ name: "draw", path: Array.from({ length: points }, (_, at) => ({ x: at * 10, y: 5 })), button: "left", hold: [] });

  it("knows it by the file window it starts in, or by the file it names", () => {
    expect(dragsFile(draw(2), "Move the beat to the studio", { app: "explorer" })).toBe(true);
    expect(dragsFile(draw(2), "Drag novemba_drums.mid from Music onto the BandLab studio window", { app: "chrome" })).toBe(true);
  });

  it("lets real drawing and moving through", () => {
    expect(dragsFile(draw(2), "Move the clip to bar 2.5 and make it 1.25 long", { app: "chrome" })).toBe(false);
    expect(dragsFile(draw(2), "Draw the roof line. Then stop", { app: "blender" })).toBe(false);
    expect(dragsFile(draw(1), "Open the menu of novemba_drums.mid", { app: "explorer" })).toBe(false);
    expect(dragsFile(onMark(1), "Click novemba_drums.mid", { app: "explorer" })).toBe(false);
  });
});

describe("moves that lead nowhere", () => {
  const front = (window: number | null): ScreenMove => ({ name: "open", app: "Chrome", open: null, profile: null, window });
  const fronted = (window: number): PastMove => ({ intent: "Bring it forward", move: front(window), outcome: "done", detail: "Brought forward.", seen: null });
  const quiet: PastMove = { ...pointed(640, 290), detail: "Clicked the point 640,290 in 'Studio'. Nothing beyond it changed in the next 2 seconds, so the page may still be working on it." };

  it("does not click again where a click did nothing, and tries every other spot", () => {
    expect(deadSpot({ x: 640, y: 300 }, [quiet, clicked(1)])).toBe(true);
    expect(deadSpot({ x: 762, y: 290 }, [quiet, clicked(1)])).toBe(false);
    expect(deadSpot({ x: 640, y: 290 }, [pointed(640, 290)])).toBe(false);
  });

  it("stops going back and forth between two windows, and lets copying from one to the other through", () => {
    expect(betweenWindows(front(4), [fronted(4), fronted(1), clicked(1), fronted(4), fronted(1), clicked(1)])).toBe(true);
    expect(betweenWindows(front(4), [fronted(4), clicked(1), fronted(1), clicked(2), fronted(4), clicked(3)])).toBe(false);
    expect(betweenWindows(front(null), [fronted(4), fronted(1), fronted(4), fronted(1)])).toBe(false);
  });
});

describe("clicking back and forth", () => {
  it("stops a fifth click that goes back to the same place again and again", () => {
    expect(clicksAround(onMark(1), seen, [clicked(1), clicked(2), clicked(1), clicked(2)])).toBe(true);
    expect(clicksAround(onMark(1), seen, [clicked(1), clicked(2), clicked(1), clicked(3)])).toBe(true);
    expect(clicksAround(atPoint(5, 6), seen, [pointed(5, 6), pointed(90, 90), pointed(5, 6), pointed(90, 90)])).toBe(true);
  });

  it("lets the same click through when the pattern is not a circle", () => {
    expect(clicksAround(onMark(3), seen, [clicked(1), clicked(2), clicked(1), clicked(2)])).toBe(false);
    expect(clicksAround(onMark(1), seen, [clicked(1), clicked(1), clicked(1), clicked(1)])).toBe(false);
    expect(clicksAround(onMark(1), seen, [clicked(2), clicked(1), clicked(2), clicked(1)])).toBe(false);
    expect(clicksAround(onMark(1), seen, [clicked(1), clicked(2), clicked(1)])).toBe(false);
  });

  it("gives the model another chance once a click was refused or failed in between", () => {
    expect(clicksAround(onMark(1), seen, [clicked(2), clicked(1), clicked(2), clicked(1, "refused")])).toBe(false);
    expect(clicksAround(onMark(1), seen, [clicked(1), clicked(2, "failed"), clicked(1), clicked(2)])).toBe(false);
  });

  it("never judges a place it cannot name", () => {
    expect(clicksAround(onMark(4), seen, [clicked(4), clicked(2), clicked(4), clicked(2)])).toBe(false);
    expect(clicksAround({ name: "key", key: "enter" }, seen, [clicked(1), clicked(2), clicked(1), clicked(2)])).toBe(false);
  });
});

describe("a download that already started", () => {
  const fetching = Observation.parse({ ...seen, downloads: { started: 1, going: 1, finished: [] } });
  const fetched = Observation.parse({ ...seen, downloads: { started: 0, going: 0, finished: ["mysql-installer.msi"] } });
  it("refuses the click that started it, by its name in the same window", () => {
    const started = new Set([clickedKey(onMark(2), seen) ?? ""]);
    expect(fetchedAgain(onMark(2), fetching, started)).toBe("That click already started a download, so I did not click it again: another click only saves another copy. Wait for it with one download pause.");
    expect(fetchedAgain(onMark(2), fetched, started)).toBe('That click already started a download, so I did not click it again: another click only saves another copy. "mysql-installer.msi" is finished in the Downloads folder, so that download is done.');
  });

  it("lets every other click through, and the same click as often as it likes when it downloaded nothing", () => {
    const started = new Set([clickedKey(onMark(2), seen) ?? ""]);
    expect(fetchedAgain(onMark(3), fetched, started)).toBeNull();
    expect(fetchedAgain(onMark(2), Observation.parse({ ...fetched, window: "Other page - Google Chrome" }), started)).toBeNull();
    expect(fetchedAgain(onMark(2), fetched, new Set())).toBeNull();
    expect([clickedKey(onMark(4), seen), clickedKey(atPoint(5, 6), seen), clickedKey({ name: "key", key: "enter" }, seen)]).toEqual([null, null, null]);
  });

  it("never refuses a wait, even when the download already finished", () => {
    expect(fetchedAgain({ name: "pause", seconds: 60, download: true }, fetched, new Set([clickedKey(onMark(2), seen) ?? ""]))).toBeNull();
    expect(fetchedAgain({ name: "pause", seconds: 5 }, fetched, new Set())).toBeNull();
  });
});

describe("her answer to a question", () => {
  it("keeps the question with the answer so the model knows what she answered", () => {
    expect(pairedWords("What would you like me to download with Slasher?", " download mysql ")).toBe('You asked: "What would you like me to download with Slasher?" The user answered: download mysql');
  });

  it("stays within one message", () => {
    expect(pairedWords("Which one?", "a".repeat(4000))).toHaveLength(4000);
  });
});

describe("a stronger engine when the brain is not thinking well", () => {
  const every: ReadonlySet<EngineId> = new Set<EngineId>(["dove", "sparrow", "turbo", "comet", "stormi", "falcon", "viper", "utopia", "phantom", "nova", "titan", "oracle"]);

  it("goes up one level to the lightest engine there", () => {
    expect(strongerEngine("dove", every, 500)?.id).toBe("turbo");
    expect(strongerEngine("sparrow", every, 500)?.id).toBe("turbo");
    expect(strongerEngine("viper", every, 500)?.id).toBe("oracle");
  });

  it("skips an engine that is resting", () => {
    expect(strongerEngine("dove", new Set<EngineId>(["dove", "comet", "stormi"]), 500)?.id).toBe("comet");
  });

  it("offers nothing above the top level, with no power left, or when nothing stronger is awake", () => {
    expect(strongerEngine("oracle", every, 500)).toBeNull();
    expect(strongerEngine("dove", every, 0)).toBeNull();
    expect(strongerEngine("dove", new Set<EngineId>(["dove", "sparrow", "utopia"]), 500)).toBeNull();
  });

  it("goes straight to the level a big job needs, and offers nothing when the engine is already strong enough", () => {
    expect(strongerEngine("dove", every, 500, "advanced")?.id).toBe("oracle");
    expect(strongerEngine("dove", every, 500, "everyday")?.id).toBe("turbo");
    expect(strongerEngine("turbo", every, 500, "everyday")).toBeNull();
    expect(strongerEngine("oracle", every, 500, "simple")).toBeNull();
  });

  it("knows her pick however she writes it", () => {
    expect(same("  switch to TURBO and carry on ", "Switch to Turbo and carry on")).toBe(true);
    expect(same("Keep trying", null)).toBe(false);
    expect(same("Keep trying please", "Keep trying")).toBe(false);
  });
});

describe("a move that changed nothing", () => {
  it("is known again whatever order its parts come back in, and a pause is never held back", () => {
    expect(sameMoveKey({ name: "click", mark: 3, point: null, double: false })).toBe(sameMoveKey(JSON.parse('{"double": false, "point": null, "mark": 3, "name": "click"}') as ScreenMove));
    expect(sameMoveKey({ name: "key", key: "alt+left" })).not.toBe(sameMoveKey({ name: "key", key: "ctrl+tab" }));
    expect(sameMoveKey({ name: "pause", seconds: 2 })).toBeNull();
  });

  it("is remembered while the screen stays the same, and forgotten once something changes", () => {
    const still = new Set<string>();
    const back = sameMoveKey({ name: "key", key: "alt+left" });
    noteStill(back, [nothingChanged], still);
    expect([...still]).toEqual([back]);
    noteStill(null, null, still);
    noteStill(null, [nothingChanged], still);
    expect([...still]).toEqual([back]);
    noteStill(sameMoveKey({ name: "key", key: "ctrl+t" }), ["A new Chrome window opened."], still);
    expect(still.size).toBe(0);
  });
});

describe("sure moves after a click", () => {
  const address: ScreenMark = { id: 5, kind: "box", name: "Address and search bar", editable: true, password: false, box };
  const brave = Observation.parse({ picture: "QUJD", width: 1280, height: 800, window: "about:blank - Brave", app: "Brave", marks: [...marks, address], focused: null });
  const typing: SureMove = { intent: "Type the Python address", effects: [], name: "type", mark: null, text: "python.org/downloads", key: null, enter: true };

  it("types into the box it just clicked, so the box's old text is replaced", () => {
    expect(sureSteps([typing], brave, onMark(5)).map((step) => step.move)).toEqual([{ name: "type", text: "python.org/downloads", mark: 5, enter: true }]);
  });

  it("types where the keyboard is when the click was not on a box that takes text", () => {
    expect(sureSteps([typing], brave, onMark(1)).map((step) => step.move)).toEqual([{ name: "type", text: "python.org/downloads", mark: null, enter: true }]);
    expect(sureSteps([typing], brave, atPoint(40, 40)).map((step) => step.move)).toEqual([{ name: "type", text: "python.org/downloads", mark: null, enter: true }]);
  });
});
