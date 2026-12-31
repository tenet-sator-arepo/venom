import { z } from "zod";
import { buildLimits, type CraftAction, type Setup } from "@venom/contracts";
import type { BuildChoice, LiveAct } from "../shared/build-view.ts";
import { computerWords, type Computer } from "./workshop-computer.ts";

export const Chosen = z.object({
  way: z.string(),
  program: z.string().nullable(),
  allowed: z.array(z.string()),
  refused: z.array(z.string()),
  front: z.boolean(),
});

export type Chosen = z.infer<typeof Chosen>;

const Choice = z.object({ way: z.string().max(buildLimits.title).nullable(), gets: z.array(z.string().max(buildLimits.title)).max(buildLimits.gets), front: z.boolean() });
const ownName = /[^\p{L}\p{N}]+/gu;
const installs = /\b(?:winget(?:\.exe)?\s+(?:install|add|upgrade)|choco(?:latey)?(?:\.exe)?\s+(?:install|upgrade)|cinst|scoop\s+install|msiexec|Install-(?:Package|Module|Script)|Add-AppxPackage|playwright(?:@\S+)?\s+install|puppeteer(?:@\S+)?\s+browsers\s+install|dotnet\s+tool\s+install\s+[^;\n|&]*(?:-g|--global)|(?:npm|pnpm)(?:\.cmd)?\s+(?:i|install|add)\s+(?:[^;\n|&]*\s)?(?:-g|--global)|yarn\s+global\s+add)(?![\w-])/iu;

export const nothingChosen: Chosen = { way: "", program: null, allowed: [], refused: [], front: true };

export function choiceOf(value: unknown): BuildChoice | null {
  const read = Choice.safeParse(value);
  return read.success ? read.data : null;
}

export function sameName(left: string, right: string): boolean {
  return left.toLowerCase().replace(ownName, "") === right.toLowerCase().replace(ownName, "");
}

export function chosenFrom(setup: Setup, choice: BuildChoice): Chosen {
  const way = setup.ways.find((one) => one.name === choice.way) ?? setup.ways[0];
  const wanted = setup.gets.filter((get) => choice.gets.includes(get.name)).map((get) => get.name);
  return {
    way: way === undefined ? "" : `${way.name}. ${way.why}`,
    program: way?.program ?? null,
    allowed: [...new Set([...(way?.missing == null ? [] : [way.missing]), ...wanted])],
    refused: setup.gets.filter((get) => !wanted.includes(get.name)).map((get) => get.name),
    front: choice.front,
  };
}

export function computerTold(computer: Computer, chosen: Chosen): string {
  return [
    computerWords(computer),
    `The way she chose: ${chosen.way || "she left it to you"}`,
    `The program she chose to work in: ${chosen.program ?? "none in particular"}.`,
    `Downloads she said yes to: ${chosen.allowed.join(", ") || "none"}. Downloads she said no to: ${chosen.refused.join(", ") || "none"}.`,
    chosen.front ? "She wants to watch: do the work in front of her, in the real programs." : "She does not want to watch: work quietly, and open no window she has not asked for.",
  ]
    .join("\n")
    .slice(0, buildLimits.computer);
}

export function installsOnComputer(command: string): boolean {
  return installs.test(command);
}

export function actOf(action: CraftAction): LiveAct {
  switch (action.kind) {
    case "write":
    case "edit":
      return "write";
    case "run":
    case "get":
      return "run";
    case "look":
    case "listen":
    case "show":
    case "hands":
      return "look";
    case "read":
    case "need":
      return "read";
  }
}

export function actionWords(action: CraftAction): string {
  switch (action.kind) {
    case "write":
      return `Write ${action.path}`;
    case "edit":
      return `Change ${action.path}`;
    case "read":
      return `Read ${action.path}`;
    case "run":
      return `Run ${action.command.trim().split("\n")[0]?.slice(0, 80) ?? ""}`;
    case "look":
      return `Look at ${action.at}`;
    case "listen":
      return `Listen for ${action.goal.length > 80 ? `${action.goal.slice(0, 79).trimEnd()}…` : action.goal}`;
    case "show":
      return `Show you ${action.at}`;
    case "hands":
      return action.goal.length > 90 ? `${action.goal.slice(0, 89).trimEnd()}…` : action.goal;
    case "get":
      return `Install ${action.name}`;
    case "need":
      return `Ask you for ${action.need.name}`;
  }
}
