import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { BoxLook } from "../box-model.ts";
import { BoxScene, type BoxPlaces, type BoxSceneView, type Spot } from "../box-scene.ts";
import { addingPercent, boxesAtOnce, boxKey, boxPercent, leafOf, nextLeaf, planThings, type BoxPress } from "../box-view.ts";
import { isActive, type WorldJob } from "../world-view.ts";
import { Icon } from "./Icon.tsx";
import "../boxes.css";

export type BoxTool = "add" | "plan" | "folder" | "remove" | "stop";

export interface JobBoxesProps {
  readonly jobs: readonly WorldJob[];
  readonly chosen: WorldJob;
  readonly theme: string | undefined;
  readonly starting: boolean;
  readonly shown: boolean;
  readonly onPick: (id: string) => void;
  readonly onPress: (job: WorldJob, press: BoxPress) => void;
  readonly onTool: (job: WorldJob, tool: BoxTool) => void;
  readonly onIdea: (id: string, what: string) => Promise<string | null>;
  readonly onSay: (words: string) => void;
}

interface Adding {
  readonly job: string;
  readonly what: string;
  readonly began: number;
  readonly planned: boolean;
}

const tickMs = 400;
const forgetMs = 90_000;
const kept = "Kept. VENOM adds it to the plan";

const at = ({ x, y, wide, high }: Spot): CSSProperties => ({ transform: `translate(${x}px, ${y}px)`, width: wide, height: high });
const pinned = ({ x, y }: Spot): CSSProperties => ({ transform: `translate(${x}px, ${y}px) translateY(-50%)` });

function inOrder<T extends { readonly key: string }>(order: Map<string, number>, cubes: readonly T[]): readonly T[] {
  for (const { key } of cubes) {
    if (!order.has(key)) {
      order.set(key, order.size);
    }
  }
  return [...cubes].sort((one, two) => (order.get(one.key) ?? 0) - (order.get(two.key) ?? 0));
}

function lookOf(job: WorldJob, now: number): BoxLook {
  return { name: job.title, body: job.body, glow: job.glow, pieces: job.pieces, finished: job.state === "done" ? job.pieces : job.finished, working: job.phase === "building" && job.held !== "yes", percent: boxPercent(job, now), key: boxKey(job) };
}

function Tools({ job, spot, onTool }: { readonly job: WorldJob; readonly spot: Spot; readonly onTool: (tool: BoxTool) => void }) {
  const [sure, setSure] = useState(false);
  const busy = job.phase === "planning" || job.phase === "asking" || job.phase === "building" || (job.phase === null && isActive(job.state));
  if (sure) {
    return (
      <div className="boxes-sure" style={pinned(spot)} role="group" aria-label={`Delete ${job.title}?`}>
        <button type="button" className="boxes-delete" onClick={() => onTool("remove")}>
          Delete it
        </button>
        <button type="button" onClick={() => setSure(false)}>
          Keep it
        </button>
      </div>
    );
  }
  const tools = [
    ...(busy ? [{ tool: "stop", icon: "stop", words: "Stop" } as const] : []),
    ...(job.papers ? [{ tool: "add", icon: "plus", words: "Add something" } as const, { tool: "plan", icon: "list", words: "Read the plan" } as const, { tool: "folder", icon: "folder", words: "Open the project" } as const] : []),
    ...(busy ? [] : [{ tool: "remove", icon: "trash", words: "Delete this job" } as const]),
  ];
  return (
    <div className="boxes-tools" style={pinned(spot)}>
      {tools.map(({ tool, icon, words }) => (
        <button key={tool} type="button" aria-label={words} title={words} onClick={() => (tool === "remove" ? setSure(true) : onTool(tool))}>
          <Icon name={icon} className="h-[18px] w-[18px]" />
        </button>
      ))}
    </div>
  );
}

export function JobBoxes({ jobs, chosen, theme, starting, shown: visible, onPick, onPress, onTool, onIdea, onSay }: JobBoxesProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<BoxScene | null>(null);
  const [places, setPlaces] = useState<BoxPlaces | null>(null);
  const [flatly, setFlatly] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [adding, setAdding] = useState<readonly Adding[]>([]);
  const order = useRef(new Map<string, number>());
  const leaf = leafOf(jobs, chosen.id);
  const shown = jobs.slice(leaf * boxesAtOnce, (leaf + 1) * boxesAtOnce);
  const next = nextLeaf(leaf, jobs.length);
  const mine = adding.filter((one) => one.job === chosen.id);
  const moving = mine.length > 0 || jobs.some((job) => job.phase === "planning");

  useEffect(() => {
    if (!moving) {
      return;
    }
    const clock = window.setInterval(() => setNow(Date.now()), tickMs);
    return () => window.clearInterval(clock);
  }, [moving]);

  useEffect(() => {
    if (canvas.current === null) {
      return;
    }
    try {
      const made = new BoxScene(canvas.current, setPlaces);
      scene.current = made;
      return () => {
        scene.current = null;
        made.close();
      };
    } catch {
      setFlatly(true);
      return;
    }
  }, []);

  const phases = jobs.map((job) => `${job.id}:${job.phase}`).join("|");
  const known = useRef(jobs);
  known.current = jobs;
  useEffect(() => {
    setAdding((list) => {
      const following = list.flatMap((one) => {
        const planning = known.current.find((job) => job.id === one.job)?.phase === "planning";
        if (one.planned && !planning) {
          scene.current?.flash(one.job);
          return [];
        }
        return Date.now() - one.began > forgetMs && !planning ? [] : [planning && !one.planned ? { ...one, planned: true } : one];
      });
      return following.length === list.length && following.every((one, index) => one === list[index]) ? list : following;
    });
  }, [phases]);

  const things = chosen.phase === "planning" && !chosen.papers ? planThings(chosen.stage, now).filter(({ percent }) => percent > 0 && percent < 100) : [];
  const ideas = chosen.need === null && chosen.state !== "done" ? chosen.ideas.filter((idea) => !mine.some((one) => one.what === idea.what)) : [];
  const cubes = inOrder(order.current, [
    ...things.map(({ name, percent }) => ({ key: `thing:${name}`, name, percent, gold: false, press: null })),
    ...mine.map(({ what, began }) => ({ key: `idea:${what}`, name: what, percent: addingPercent(began, now), gold: true, press: null })),
    ...ideas.map(({ what, why }) => ({ key: `idea:${what}`, name: what, percent: 0, gold: true, press: why })),
  ]);

  const view: BoxSceneView = { boxes: shown.map((job) => ({ id: job.id, look: lookOf(job, now) })), chosen: chosen.id, cubes: cubes.map(({ key, percent, gold }) => ({ key, percent, gold })) };
  const held = useRef(view);
  held.current = view;
  const sight = useMemo(() => JSON.stringify([theme, view]), [theme, view]);
  useEffect(() => scene.current?.show(held.current), [sight]);
  useEffect(() => scene.current?.run(visible), [visible]);

  const add = useCallback(
    (what: string) => {
      const { id, phase } = chosen;
      const planned = phase === "ready" || phase === "planning";
      if (planned) {
        setAdding((list) => [...list, { job: id, what, began: Date.now(), planned: false }]);
      }
      void onIdea(id, what).then((reason) => {
        if (reason !== null) {
          setAdding((list) => list.filter((one) => one.job !== id || one.what !== what));
          onSay(reason);
        } else if (!planned) {
          onSay(kept);
        }
      });
    },
    [chosen, onIdea, onSay],
  );

  return (
    <section className={`boxes ${flatly ? "boxes-flat" : ""} ${visible ? "" : "hidden"}`} aria-label="Your jobs">
      <canvas ref={canvas} aria-hidden="true" />
      {shown.map((job, index) => {
        const { word, press } = boxKey(job);
        const [body, key] = [places?.bodies[index], places?.keys[index]];
        return (
          <div key={job.id} className="boxes-one" style={{ "--body": job.body } as CSSProperties}>
            <button type="button" className="boxes-body" aria-pressed={job.id === chosen.id} title={job.line} style={body === undefined ? undefined : at(body)} onClick={() => onPick(job.id)}>
              <span>
                {job.title}, {job.percent}%
              </span>
            </button>
            <button
              type="button"
              className="boxes-key"
              disabled={press === null || (press === "start" && starting)}
              style={key === undefined ? undefined : at(key)}
              onClick={() => {
                if (press !== null) {
                  onPick(job.id);
                  scene.current?.press(job.id);
                  onPress(job, press);
                }
              }}
            >
              <span>
                {word} {job.title}
              </span>
            </button>
          </div>
        );
      })}
      {cubes.map(({ key, name, percent, press }, index) => {
        const spot = places?.cubes[index];
        const style = spot === undefined ? undefined : { transform: `translate(${spot.x}px, ${spot.y}px) translate(-100%, -50%)` };
        return press === null ? (
          <p key={key} className="boxes-tag" style={style}>
            <span>{name}</span>
            <b>{percent}%</b>
          </p>
        ) : (
          <button key={key} type="button" className="boxes-tag" title={press} style={style} onClick={() => add(name)}>
            <span>+ {name}</span>
          </button>
        );
      })}
      {places !== null && <Tools key={chosen.id} job={chosen} spot={places.tools} onTool={(tool) => onTool(chosen, tool)} />}
      {next !== null && (
        <button type="button" className="boxes-next" onClick={() => jobs[next.leaf * boxesAtOnce] !== undefined && onPick(jobs[next.leaf * boxesAtOnce]?.id ?? "")}>
          {next.words}
          <Icon name="chevron" className="h-[18px] w-[18px]" />
        </button>
      )}
    </section>
  );
}
