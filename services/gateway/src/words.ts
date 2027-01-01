import { heardReplies, type ConfirmRequest, type DeviceAction, type Effect, type SkippableEffect, type Task, type TaskMove } from "@venom/contracts";

const because: Record<Effect, string> = {
  deletes: "it deletes something",
  pays: "it spends money",
  posts: "it sends or posts something other people will see",
  uses_credential: "it uses a password or a sign-in",
  reaches_outside: "it reaches outside this computer",
};

export const effectWords: Record<SkippableEffect, string> = {
  deletes: "deleting things",
  posts: "sending or posting things",
  reaches_outside: "reaching outside the computer",
};

function joined(parts: readonly string[]): string {
  if (parts.length <= 1) {
    return parts.join("");
  }
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;
}

export function quoted(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return `"${clean.length > 120 ? `${clean.slice(0, 117)}...` : clean}"`;
}

export function questionWords(request: ConfirmRequest, action: DeviceAction): string {
  const reason = request.reasons.length > 0
    ? `I am checking because ${joined(request.reasons.map((effect) => because[effect]))}.`
    : action.name === "run_script"
      ? "I always check with you before I run a script."
      : "You asked me to check with you before steps like this.";
  return `Quick check before I go on. ${request.plain_language} ${reason} Shall I do it? Just say yes or no.`;
}

export function doneWords(task: Task): string {
  const total = task.plan.length;
  return `Done. ${quoted(task.request_text)} is finished, and ${total === 1 ? "the step" : `all ${total} steps`} worked.`;
}

export function failedWords(task: Task, stepId: string, detail: string): string {
  const position = task.plan.findIndex((step) => step.id === stepId);
  const step = task.plan[position];
  const which = step === undefined ? "One step" : `Step ${position + 1} of ${task.plan.length}, ${quoted(step.summary)},`;
  return `That did not work. ${which} did not finish: ${detail} Nothing after it ran. Press Retry on the task when you want to try again.`;
}

export function stoppedWords(task: Task): string {
  return `Stopped. Nothing more will run for ${quoted(task.request_text)}.`;
}

export function declinedWords(task: Task): string {
  return `Okay, I did not do it. I cancelled the rest of ${quoted(task.request_text)} too.`;
}

export const planWaiting = 'Say "run it" or press Run it when you are ready.';

function moves(total: number): string {
  return `${total} ${total === 1 ? "move" : "moves"}`;
}

function sentence(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return /[.!?]$/.test(clean) ? clean : `${clean}.`;
}

function clause(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");
}

function lowered(text: string): string {
  return text.length === 0 ? text : `${text[0]?.toLowerCase() ?? ""}${text.slice(1)}`;
}

export function goalStartWords(task: Task, target: string, elsewhere: boolean): string {
  if (task.direct) {
    return elsewhere ? `On it, on ${target}.` : "On it.";
  }
  const where = elsewhere ? `This device cannot do it, so I am doing it on ${target}.` : `I am doing it on ${target}.`;
  return `On it, buddy. ${where} I look at the screen, make one move, look again, and tell you each move here. Type to guide me while I work, or say stop at any moment.`;
}

export function resumeStartWords(job: string, target: string): string {
  return `Picking up ${quoted(job)} where I left off, buddy, on ${target}. I check what is still open and carry on from there.`;
}

export function howToStartWords(name: string, target: string, stepByStep: boolean): string {
  const asking = stepByStep
    ? "I will ask you before each step, so you stay in charge."
    : "I know your steps by heart, so I make them exactly and only stop to think when something looks different.";
  return `On it, buddy. I am applying your how-to ${quoted(name)} on ${target}. ${asking} Type to guide me, or say stop at any moment.`;
}

export const stepByStepWords = "You asked me to go step by step.";

export const unguardedWords = "I could not check this move against your own rules just now, so I am asking first.";

export function ownRuleWords(rule: string): string {
  return `Your own rule says: "${rule.replace(/\s+/g, " ").trim()}".`;
}

export function replaySeenWords(number: number, of: number): string {
  return `Step ${number} of ${of} of your how-to, made exactly as before.`;
}

export function moveQuestionWords(move: TaskMove, because: readonly string[], target: string): string {
  return `Quick check, buddy. Next I would ${lowered(clause(move.intent))} on ${target}. ${because.join(" ")} Shall I do it? Just say yes or no.`;
}

export function refusedMoveWords(detail: string): string {
  return `${sentence(detail)} Say no if you want me to stop here.`;
}

const saidDone = /^\s*(?:done\b[\s.,:;!–—-]*)+/i;

function jobName(task: Task): string {
  return task.title ?? task.request_text;
}

export function doneAnswer(task: Task, answer: string): string {
  const told = clause(answer.replace(saidDone, ""));
  if (told.replace(/[^\p{L}\p{N}]/gu, "").length < 2) {
    return `I finished ${quoted(jobName(task))}.`;
  }
  return told.split(" ").length >= 3 ? sentence(told) : sentence(`${jobName(task)}: ${told}`);
}

export function goalDoneWords(task: Task, answer: string): string {
  if (task.direct) {
    return doneAnswer(task, answer);
  }
  return `Done. ${doneAnswer(task, answer)} (${moves(task.moves)} on ${quoted(jobName(task))}.)`;
}

export function askingAdvisorWords(name: string): string {
  return `I'm asking ${name} for help with this, and I'll check what it says before I trust it.`;
}

export function openedWords({ app, open }: { readonly app: string; readonly open: string | null }): string {
  const address = open === null ? "" : /^[a-z][a-z0-9+.-]*:\/\//i.test(open) ? open : `https://${open}`;
  const place = URL.canParse(address) ? new URL(address).host.replace(/^www\./, "") : "";
  const name = place.includes(".") ? place : app.trim();
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} is open now.`;
}

export function placeWords(address: string): string {
  return URL.canParse(address) ? new URL(address).host.replace(/^www\./, "") : address;
}

export const startSeenWords = "Your words already said where to start, so I started straight away.";

export function startIntent({ app, open, profile }: { readonly app: string; readonly open: string | null; readonly profile: string | null }): string {
  return `Open ${app}${profile === null ? "" : ` with the ${profile} profile`}${open === null ? "" : ` at ${open}`}`;
}

export function sureSeenWords(number: number, of: number): string {
  return `Sure move ${number} of ${of}, checked on the screen first.`;
}

export function goalPowerWords(task: Task, detail: string): string {
  return `${sentence(detail)} I paused ${quoted(task.request_text)} after ${moves(task.moves)}. Say carry on when you are ready, and I will pick it up from the screen.`;
}

export function lostDeviceWords(device: string): string {
  return `Ooh, I lost the connection to ${device}, buddy. I am holding the job and will pick it up by myself as soon as it is back.`;
}

export function backDeviceWords(device: string): string {
  return `${device} is back. I am looking at the screen again and carrying on.`;
}

export function goneDeviceWords(task: Task, device: string): string {
  return `${device} did not come back in time, so I stopped ${quoted(task.request_text)} after ${moves(task.moves)}. Say carry on when it is back, and I will pick it up from the screen.`;
}

export function lockedWords(device: string): string {
  return `Ooh, ${device} is locked, buddy. Unlock it and I will carry on by myself; I am holding the job until then.`;
}

export function unlockedWords(device: string): string {
  return `${device} is unlocked. I am looking at the screen again and carrying on.`;
}

export function stillLockedWords(task: Task, device: string): string {
  return `${device} stayed locked, so I stopped ${quoted(task.request_text)} after ${moves(task.moves)}. Unlock it and say carry on, and I will pick it up from the screen.`;
}

export const youFirstWords = "Ooh, you go first, buddy. I stopped and I'm waiting.";

export const soonWords = "I'm going to carry on, buddy.";

export const heldWords = "Okay, I'll wait until you say go.";

export const leaveChoice = "Leave it";

export const goOnNowChoice = "Go on now";

export const goOnChoice = "Go on";

export const waitChoice = "Wait";

export const youDoneWords = "You are done, so I am carrying on.";

export const slowThinkingWords = "My thinking models were too slow or answered badly just now, buddy. Your network is fine. I am holding the job and trying again by myself.";

export const busyThinkingWords = "My thinking models are busy with other requests for a moment, buddy. Your network and your credit are fine. I am holding the job and carrying on by myself.";

export const lostThinkingWords = "Ooh, I cannot reach my thinking right now, buddy; the network may have dropped. I am holding the job and will keep trying by myself.";

export function stuckWords(engine: string, stronger: string | null): string {
  return stronger === null
    ? "Oh buddy, my brain isn't thinking well right now. Your job is safe: I paused it right where it was. Say keep trying and I will pick it up again, or stop to leave it."
    : `Oh buddy, my brain isn't thinking well on ${engine} right now. Your job is safe: I paused it right where it was. ${stronger} thinks harder; want me to switch and carry on?`;
}

export function switchChoice(engine: string): string {
  return `Switch to ${engine} and carry on`;
}

export const keepTryingChoice = "Keep trying";

export function switchedWords(engine: string): string {
  return `Switched to ${engine}. Carrying on from where I stopped, buddy.`;
}

export const keepTryingWords = "Okay, trying again from where I stopped.";

export interface Offer {
  readonly question: string;
  readonly switching: string | null;
  readonly keep: string;
  readonly kept: string;
  readonly switched: string | null;
}

export function offerWords(reason: "struggling" | "big_job", engine: string, stronger: string | null): Offer {
  if (reason === "struggling") {
    return { question: stuckWords(engine, stronger), switching: stronger === null ? null : switchChoice(stronger), keep: keepTryingChoice, kept: keepTryingWords, switched: stronger === null ? null : switchedWords(stronger) };
  }
  return {
    question: `This one's a big job for ${engine}, buddy. ${stronger ?? engine} thinks harder; want me to switch before I start?`,
    switching: stronger === null ? null : `Switch to ${stronger} and start`,
    keep: `Try anyway with ${engine}`,
    kept: `Okay, trying it with ${engine}.`,
    switched: stronger === null ? null : `Switched to ${stronger}. Starting now, buddy.`,
  };
}

export const backThinkingWords = "I can think again. I am looking at the screen again and carrying on.";

export function goneThinkingWords(task: Task): string {
  return `I still could not reach my thinking, so I stopped ${quoted(task.request_text)} after ${moves(task.moves)}. Say carry on when the network is back, and I will pick it up from the screen.`;
}

export function goalCannotWords(task: Task, reason: string): string {
  return `I could not finish ${quoted(task.request_text)}: ${lowered(sentence(reason))} I stopped after ${moves(task.moves)}.`;
}

export const rereadWords = "I already read this part and kept notes on it, so I did not scroll back again.";

export function greyedWords(wanted: string, pointed: string): string {
  return `"${wanted}" is greyed out right now, so there is nothing for it to do, and the place I was about to click is "${pointed}". I did not click. I go on with the next step.`;
}

export const retypedWords = "I typed exactly this text here twice already and it was not taken, so I did not type it again. The text itself is wrong for this place: read what the message on the screen says, close it, and use another text or another way.";

export const toggledWords = "I clicked this same spot twice already, and one more click only switches it on or off again, so I did not click. Look at the picture as it is now, take it as it is, and go on with another place or the next step.";

export const draggedWords = "I did not drag: a file cannot be dragged between windows here. In the program, click its import, browse or upload button, or the middle of the words in its drop area. When the file window opens, type the full path of the file with enter true; it goes into the file name box by itself.";

export const deadSpotWords = "I clicked here before and nothing happened, so I did not click again. What you want is not at this spot. Find its words or its picture on the screen as it is now, and click in the middle of them, not beside them.";

export const betweenWords = "I only went back and forth between windows, so I stayed here. Each window fills the screen when it comes to the front, so two never stand side by side. Do the next step inside the window that is in front now.";

export function manyClicksWords(clicks: number): string {
  return `This needs many small clicks inside a picture, such as a grid or a canvas, and ${clicks} of them did not finish it. Clicking on is slow and goes wrong. Make this content as a file with a script, such as a MIDI or WAV file for music, and give the hands one goal: bring that file in through the program's import or open button.`;
}

export const circleWords = "I clicked these same two places back and forth and it did not get me further, so I did not click again. I will try another way.";

export const sameBoxWords = "I have worked on that same box 4 times in a row and it did not get me further, so I did not touch it again. I will try another way.";
export const stillWords = "That same move changed nothing on the screen last time, so I did not make it again. I will try another way.";

function filesNamed(files: readonly string[]): string {
  return files.map(quoted).join(", ");
}

export function fetchedWords(files: readonly string[]): string {
  return files.length === 0 ? "This click started a download, and it is still going." : `This click downloaded ${filesNamed(files)}, finished in the Downloads folder.`;
}

export function movesFailedWords(made: number, intent: string, why: string): string {
  return `${made} moves in a row did not work. The last one was "${intent}": ${why}`;
}

export const endBriefs = {
  failing: "My moves kept failing",
  held: "I couldn't find another way",
  alone: "It needed something only you know",
  moves: "It took too many moves",
  time: "Ran out of time",
  power: "Not enough power left",
  stopped: "Stopped as you asked",
  gone: "Lost touch with the computer",
  locked: "The computer stayed locked",
  thinking: "Couldn't reach my thinking",
  unsealed: "You kept the secret to yourself",
} as const;

export function fetchedBrief(files: readonly string[]): string {
  return `${files[0] ?? "Your download"} is in Downloads`;
}

export function fetchedDoneAnswer(files: readonly string[]): string {
  return `I downloaded ${filesNamed(files)}. ${files.length === 1 ? "It is" : "They are"} in your Downloads folder.`;
}

export function fetchedAgainWords(files: readonly string[]): string {
  const again = "That click already started a download, so I did not click it again: another click only saves another copy.";
  return files.length === 0
    ? `${again} Wait for it with one download pause.`
    : `${again} ${filesNamed(files)} ${files.length === 1 ? "is" : "are"} finished in the Downloads folder, so that download is done.`;
}

export function pairedWords(question: string, answer: string): string {
  const asked = `You asked: ${quoted(question)} The user answered: `;
  return `${asked}${answer.trim().slice(0, 4000 - asked.length)}`;
}

export function goalFailedWords(task: Task, detail: string): string {
  return `That did not work. ${sentence(detail)} I stopped working on ${quoted(task.request_text)} after ${moves(task.moves)}.`;
}

export function keepGoingWords(task: Task, made: number, more: number): string {
  return `Shall I keep going? I made ${moves(made)} and it is not finished yet: ${quoted(task.request_text)}. Say yes for ${more} more, or no to stop here.`;
}

function spent(minutes: number): string {
  return minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
}

export function timeUpWords(task: Task, minutes: number): string {
  return `I have worked on ${quoted(task.request_text)} for ${spent(minutes)}, so I stopped there after ${moves(task.moves)}. Ask me again if you want me to carry on.`;
}

export function goalDeclinedWords(task: Task): string {
  return `Okay, I did not do it, and I stopped working on ${quoted(task.request_text)}.`;
}

export function unsealedGoalWords(task: Task): string {
  return `Okay, I left that box empty and stopped working on ${quoted(task.request_text)}. Ask me again whenever you want to finish it.`;
}

export function stopHereWords(goal: string): string {
  return `Okay, I stopped working on ${quoted(goal)} there.`;
}

export function holdingWords(job: string): string {
  return `I'm holding ${quoted(job)} and I'll go back to it right after.`;
}

export function backToWords(task: Task, question: string | null): string {
  const back = `Back to ${quoted(jobName(task))}, buddy.`;
  return question === null ? back : `${back} ${question}`;
}

export const stillAskingWords = "I still need your yes or no on what I asked you.";

export const guidedWords = heardReplies.guided;

export const carryOnWords = heardReplies.agreed;

export const answeredWords = heardReplies.answered;
