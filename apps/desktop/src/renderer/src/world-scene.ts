import { AdditiveBlending, BoxGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, EdgesGeometry, ExtrudeGeometry, Group, IcosahedronGeometry, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending, NoToneMapping, OctahedronGeometry, PerspectiveCamera, PMREMGenerator, PointLight, Raycaster, Scene, Shape, SRGBColorSpace, Sprite, SpriteMaterial, TorusGeometry, TubeGeometry, Vector2, Vector3, WebGLRenderer, type BufferGeometry, type Material, type Object3D } from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { closeAt, dayFrom, dayKey, dayMinutes, dayPlan, lastDayOf, lengthWords, mondayOf, monthDays, openAt, plannedMinutes, weekdayNames, weekdayOf, type JobCalendar } from "../../shared/job-calendar.ts";
import { beam, deck, Ocean, seaLimits, type Island } from "./ocean.ts";
import { buildPrograms, isBuilt, SceneLife } from "./scene-life.ts";
import { apart, cityOf, crowdScale, Pace, paceLimits, shortName, type WorldJob, type WorldPlace } from "./world-view.ts";

export interface WorldSceneView {
  readonly place: WorldPlace;
  readonly jobs: readonly WorldJob[];
  readonly picked: string | null;
  readonly stop: number;
  readonly calendar: JobCalendar;
  readonly today: Date;
  readonly week: number;
  readonly month: number;
}

export interface WorldHit {
  readonly job?: string;
  readonly need?: string;
  readonly stop?: number;
  readonly day?: Date;
  readonly start?: number;
  readonly minute?: number;
}

export interface WorldTouch {
  readonly pick: (hit: WorldHit) => void;
  readonly paint: (hit: WorldHit, first: boolean) => void;
}

interface Tag {
  readonly element: HTMLElement;
  readonly at: Vector3;
}

const looks: Record<WorldPlace, { readonly from: readonly [number, number, number]; readonly to: readonly [number, number, number] }> = {
  city: { from: [0, 7, 25.2], to: [0, 4.05, 0] },
  queue: { from: [0, 7, 15.4], to: [0, 1.5, 0] },
  week: { from: [-0.4, 5.6, 18.6], to: [-0.4, 1.9, 0] },
  month: { from: [-0.4, 10.3, 13.4], to: [-0.4, 0.75, 0.2] },
};
const spots = [[0, 0], [-6.7, 1.9], [6.3, 2.1], [-4.4, -6], [4.9, -6], [-11.2, -3.4], [11.2, -3.2], [-10, -8.4], [10, -8.8]] as const;
const places: readonly WorldPlace[] = ["city", "queue", "week", "month"];
const gold = "#ffc940";
const neon = "#5dff95";
const floorHeight = 0.17;
const bigOf = (job: WorldJob): number => 1.2 + Math.min(1.1, job.floors / 40);
const dayPlace = (index: number): { readonly turn: number; readonly x: number; readonly z: number } => {
  const turn = (index - 3) * 0.2;
  return { turn, x: Math.sin(turn) * 10.5, z: 9.5 - Math.cos(turn) * 10.5 };
};
const heightOf = (minute: number): number => ((minute - openAt) / 60) * 0.42 + 0.12;

function painted(width: number, height: number, draw: (brush: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const brush = canvas.getContext("2d");
  if (brush !== null) {
    draw(brush);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export class WorldScene {
  readonly #canvas: HTMLCanvasElement;
  readonly #labels: HTMLElement;
  readonly #touch: WorldTouch;
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(38, 1, 0.1, 200);
  readonly #sun = new DirectionalLight("#fff", 1.7);
  readonly #fill = new PointLight("#2bff7a", 26, 40);
  readonly #ray = new Raycaster();
  readonly #still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  readonly #from = new Vector3(0, 14, 28);
  readonly #to = new Vector3(0, 2, 0);
  readonly #windows: CanvasTexture;
  readonly #halo: CanvasTexture;
  readonly #ocean: Ocean;
  #world = new Group();
  #moves: ((time: number) => void)[] = [];
  #hits: Object3D[] = [];
  #tags: Tag[] = [];
  #view: WorldSceneView | null = null;
  #light = false;
  #spin = 0;
  #held: { readonly x: number; readonly spin: number; moved: boolean; readonly painting: boolean } | null = null;
  #pace = new Pace();
  #drawn = 0;
  readonly #life = new SceneLife((now) => this.#draw(now), window);
  readonly #kept = new Map<WorldPlace, Group>();
  #built: WorldPlace = "city";
  #stale = false;
  #size = "";

  constructor(canvas: HTMLCanvasElement, labels: HTMLElement, touch: WorldTouch) {
    this.#canvas = canvas;
    this.#labels = labels;
    this.#touch = touch;
    this.#renderer = new WebGLRenderer({ canvas, antialias: true });
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.#renderer.toneMapping = NoToneMapping;
    const room = new PMREMGenerator(this.#renderer);
    this.#scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
    room.dispose();
    this.#sun.position.set(6, 14, 8);
    this.#fill.position.set(-6, 5, 4);
    this.#scene.add(this.#sun, this.#fill, this.#world);
    this.#windows = painted(128, 32, (brush) => {
      brush.fillStyle = "#000";
      brush.fillRect(0, 0, 128, 32);
      for (let index = 0; index < 8; index += 1) {
        brush.fillStyle = index % 3 === 1 ? "#777" : "#fff";
        brush.fillRect(index * 16 + 3, 8, 10, 16);
      }
    });
    this.#halo = painted(128, 128, (brush) => {
      const round = brush.createRadialGradient(64, 64, 0, 64, 64, 64);
      round.addColorStop(0, "#fff");
      round.addColorStop(0.35, "rgba(255,255,255,.35)");
      round.addColorStop(1, "rgba(255,255,255,0)");
      brush.fillStyle = round;
      brush.fillRect(0, 0, 128, 128);
    });
    this.#ocean = new Ocean(this.#halo);
    this.#scene.add(this.#ocean.group);
    canvas.addEventListener("pointerdown", this.#down);
    window.addEventListener("pointermove", this.#move);
    window.addEventListener("pointerup", this.#up);
  }

  run(on: boolean): void {
    if (on && this.#stale && this.#view !== null) {
      this.#build(this.#view);
    }
    this.#life.run(on);
  }

  close(): void {
    this.#life.close();
    this.#canvas.removeEventListener("pointerdown", this.#down);
    window.removeEventListener("pointermove", this.#move);
    window.removeEventListener("pointerup", this.#up);
    this.#clear();
    this.#kept.forEach((world) => this.#discard(world));
    this.#ocean.close();
    this.#windows.dispose();
    this.#halo.dispose();
    this.#scene.environment?.dispose();
    this.#renderer.dispose();
  }

  show(view: WorldSceneView): void {
    if (this.#view?.place !== view.place) {
      this.#spin = 0;
    }
    this.#view = view;
    if (this.#life.resting) {
      this.#stale = true;
      return;
    }
    this.#build(view);
    this.#life.warm(
      () => this.#prepare(),
      () => isBuilt(this.#renderer.info.programs),
    );
  }

  #prepare(): void {
    const view = this.#view;
    if (view === null) {
      return;
    }
    for (const place of [...places.filter((other) => other !== view.place), view.place]) {
      this.#build({ ...view, place });
      buildPrograms(this.#renderer, this.#scene, this.#camera, [null, this.#ocean.mirror]);
    }
  }

  #build(view: WorldSceneView): void {
    this.#stale = false;
    this.#light = document.documentElement.dataset["theme"] === "light";
    this.#clear();
    this.#built = view.place;
    this.#scene.environmentIntensity = this.#light ? 0.62 : 0.3;
    this.#fill.intensity = this.#light ? 0 : 26;
    this.#scene.background = new Color(this.#light ? "#e4f6ec" : "#010603");
    this.#ocean.show(this.#light, this.#islands(view));
    ({ city: () => this.#city(view), queue: () => this.#queue(view), week: () => this.#week(view), month: () => this.#month(view) })[view.place]();
  }

  #discard(world: Group): void {
    world.traverse((item) => {
      const { geometry, material } = item as Partial<{ geometry: BufferGeometry; material: Material | Material[] }>;
      geometry?.dispose();
      for (const skin of material === undefined ? [] : [material].flat()) {
        skin.dispose();
      }
    });
  }

  #clear(): void {
    const before = this.#kept.get(this.#built);
    this.#kept.set(this.#built, this.#world);
    this.#scene.remove(this.#world);
    if (before !== undefined) {
      this.#discard(before);
    }
    this.#world = new Group();
    this.#scene.add(this.#world);
    this.#moves = [];
    this.#hits = [];
    this.#tags = [];
    this.#labels.replaceChildren();
  }

  #solid(color: string, shine = 0.35, opacity = 1): MeshStandardMaterial {
    return new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: this.#light ? shine * 0.12 : Math.min(1, shine * 0.6), roughness: 0.3, metalness: 0.05, transparent: opacity < 1, opacity, envMapIntensity: this.#light ? 0.8 : 0.55, depthWrite: opacity > 0.5 });
  }

  #glass(opacity: number): MeshStandardMaterial {
    return new MeshStandardMaterial({ color: this.#light ? "#ffffff" : "#0d3a1f", roughness: 0.35, metalness: 0, transparent: true, opacity, envMapIntensity: this.#light ? 0.7 : 0.4, depthWrite: false });
  }

  #metal(): MeshStandardMaterial {
    return new MeshStandardMaterial({ color: this.#light ? "#33443c" : "#0b110e", roughness: 0.32, metalness: 0.7, envMapIntensity: this.#light ? 0.9 : 0.7 });
  }

  #put(shape: BufferGeometry, skin: Material, at: readonly [number, number, number] = [0, 0, 0], into: Object3D = this.#world): Mesh {
    const mesh = new Mesh(shape, skin);
    mesh.position.set(...at);
    into.add(mesh);
    return mesh;
  }

  #touchable(mesh: Mesh, hit: WorldHit): Mesh {
    mesh.userData = hit;
    this.#hits.push(mesh);
    return mesh;
  }

  #wire(shape: BufferGeometry, color: string, opacity: number, at: readonly [number, number, number] = [0, 0, 0], into: Object3D = this.#world): LineSegments {
    const lines = new LineSegments(new EdgesGeometry(shape), new LineBasicMaterial({ color, transparent: true, opacity }));
    lines.position.set(...at);
    into.add(lines);
    shape.dispose();
    return lines;
  }

  #glow(color: string, size: number, at: readonly [number, number, number], into: Object3D = this.#world, opacity = 0.5): Sprite {
    const sprite = new Sprite(new SpriteMaterial({ map: this.#halo, color, transparent: true, opacity: this.#light ? opacity * 0.35 : opacity, depthWrite: false, blending: this.#light ? NormalBlending : AdditiveBlending }));
    sprite.scale.set(size, size, 1);
    sprite.position.set(...at);
    into.add(sprite);
    return sprite;
  }

  #tag(words: string, small: string, at: Vector3, on = false): Tag {
    const element = document.createElement("div");
    element.className = on ? "world-tag world-tag-on" : "world-tag";
    const under = document.createElement("small");
    under.textContent = small;
    element.append(words, under);
    this.#labels.append(element);
    const tag = { element, at };
    this.#tags.push(tag);
    return tag;
  }

  #islands(view: WorldSceneView): readonly Island[] {
    if (view.place === "city") {
      const jobs = cityOf(view.jobs, view.picked);
      return jobs.map((job, index) => ({ x: spots[index]?.[0] ?? 0, z: spots[index]?.[1] ?? 0, wide: bigOf(job) * 1.76 * crowdScale(jobs.length), color: job.color }));
    }
    if (view.place === "week") {
      const today = weekdayOf(view.today);
      return weekdayNames.map((_, index) => ({ ...dayPlace(index), wide: 0.95, color: view.week === 0 && index === today ? neon : "#1c7a45" }));
    }
    return [];
  }

  #city(view: WorldSceneView): void {
    const jobs = cityOf(view.jobs, view.picked);
    for (const [index, job] of jobs.entries()) {
      this.#tower(job, spots[index] ?? [0, 0], job.id === view.picked, crowdScale(jobs.length));
    }
  }

  #tower(job: WorldJob, [x, z]: readonly [number, number], picked: boolean, scale: number): void {
    const tower = new Group();
    const big = bigOf(job);
    const top = job.floors * floorHeight;
    tower.position.set(x, seaLimits.deck * scale, z);
    tower.scale.setScalar(scale);
    this.#world.add(tower);
    const base = deck(big, job.color, this.#light);
    base.position.y = -seaLimits.deck;
    tower.add(base, beam(big * 1.16, top * 0.5, job.color, this.#light));
    const floor = (index: number): BufferGeometry => {
      const wide = big * (1 - 0.42 * (index / job.floors));
      const round = wide * 0.5 + 0.12 * Math.sin(index * 1.05);
      return job.shape === "disc" ? new CylinderGeometry(round, round, floorHeight * 0.8, 32) : job.shape === "hex" ? new CylinderGeometry(wide * 0.55, wide * 0.55, floorHeight * 0.8, 6) : new BoxGeometry(wide, floorHeight * 0.8, wide);
    };
    for (let index = 0; index < job.floors; index += 1) {
      const at = [0, index * floorHeight + floorHeight / 2, 0] as const;
      let item: Object3D;
      if (index < job.built) {
        const skin = this.#solid(job.color);
        skin.color.set(job.color).multiplyScalar(this.#light ? 0.95 : 0.34);
        skin.emissiveMap = this.#windows;
        skin.emissiveIntensity = this.#light ? 0.15 : 1.05;
        item = this.#put(floor(index), skin, at, tower);
      } else if (index === job.built && job.state === "working") {
        const skin = this.#solid(gold, 0.9);
        item = this.#put(floor(index), skin, at, tower);
        this.#moves.push((time) => void (skin.emissiveIntensity = 0.55 + 0.45 * Math.sin(time * 4)));
      } else {
        item = this.#wire(floor(index), job.color, this.#light ? 0.75 : 0.85, at, tower);
      }
      item.rotation.y = job.shape === "twist" ? index * 0.045 : 0;
    }
    if (job.state === "working") {
      const crane = new Group();
      const skin = this.#solid(gold, 0.5);
      crane.position.y = job.built * floorHeight + 0.1;
      tower.add(crane);
      this.#put(new BoxGeometry(0.05, 1, 0.05), skin, [big * 0.62, 0.5, 0], crane);
      this.#put(new BoxGeometry(big * 1.1, 0.05, 0.05), skin, [big * 0.2, 1, 0], crane);
      this.#put(new BoxGeometry(0.015, 0.5, 0.015), skin, [-big * 0.2, 0.75, 0], crane);
      this.#put(new BoxGeometry(0.13, 0.1, 0.13), this.#solid(job.color, 0.8), [-big * 0.2, 0.48, 0], crane);
      this.#moves.push((time) => void (crane.rotation.y = time * 0.35));
    }
    this.#glow(job.color, big * 4, [0, 0.4, 0], tower, 0.3);
    if (picked) {
      const ring = this.#put(new TorusGeometry(big * 1.34, 0.025, 8, 96), this.#solid(job.color, 1.2), [0, top * 0.5, 0], tower);
      ring.rotation.x = Math.PI / 2;
      this.#moves.push((time) => void (ring.position.y = top * 0.5 + 0.18 * Math.sin(time * 1.1)));
    }
    if (job.remarks.length > 0) {
      const crown = this.#put(new TorusGeometry(big * 0.5, 0.05, 8, 48), this.#solid(gold, 0.9), [0, top + 0.35, 0], tower);
      crown.rotation.x = Math.PI / 2;
      this.#moves.push((time) => void (crown.position.y = top + 0.35 + 0.08 * Math.sin(time * 2)));
    }
    this.#touchable(this.#put(new BoxGeometry(big * 1.5, top + 0.5, big * 1.5), new MeshBasicMaterial({ visible: false }), [0, top / 2, 0], tower), { job: job.id });
    this.#tag(shortName(job.title), job.remarks.length > 0 ? `Done, ${job.remarks.length} ${job.remarks.length === 1 ? "remark" : "remarks"}` : job.when, new Vector3(x, (top + seaLimits.deck) * scale + 0.85, z), picked);
    if (job.need !== null) {
      this.#beacon(job, job.need.name, tower, top + 2.15);
    }
  }

  #beacon(job: WorldJob, name: string, tower: Group, high: number): void {
    const beacon = new Group();
    const skin = this.#solid(gold, 1.1);
    const light = new MeshBasicMaterial({ color: gold, transparent: true, opacity: 0.3, side: DoubleSide, depthWrite: false });
    beacon.position.y = high;
    tower.add(beacon);
    const gem = this.#touchable(this.#put(new OctahedronGeometry(0.34), skin, [0, 0, 0], beacon), { need: job.id });
    const ring = this.#touchable(this.#put(new TorusGeometry(0.62, 0.025, 8, 48), skin, [0, 0, 0], beacon), { need: job.id });
    const outer = this.#put(new TorusGeometry(0.8, 0.014, 8, 48), skin, [0, 0, 0], beacon);
    gem.scale.y = 1.5;
    this.#put(new CylinderGeometry(0.05, 0.34, 0.9, 20, 1, true), light, [0, -1, 0], beacon);
    this.#glow(gold, 4.2, [0, 0, 0], beacon, 0.75);
    this.#moves.push((time) => {
      beacon.position.y = high + (this.#still ? 0 : 0.12 * Math.sin(time * 2.2));
      gem.rotation.y = time * 1.4;
      ring.rotation.set(1.2 + 0.3 * Math.sin(time), time * 0.9, 0);
      outer.rotation.set(0.5, -time * 0.7, 0.4);
      light.opacity = 0.2 + 0.1 * Math.sin(time * 3);
    });
    const button = document.createElement("button");
    button.type = "button";
    button.className = "world-beacon";
    button.textContent = `Needs your ${name}`;
    button.addEventListener("click", () => this.#touch.pick({ need: job.id }));
    this.#labels.append(button);
    this.#tags.push({ element: button, at: new Vector3(tower.position.x + 3.1, (high + seaLimits.deck) * tower.scale.y, tower.position.z) });
  }

  #queue(view: WorldSceneView): void {
    const rail = new CatmullRomCurve3(
      Array.from({ length: 48 }, (_, index) => {
        const turn = (index / 48) * Math.PI * 2;
        const pinch = 1 + Math.sin(turn) ** 2;
        return new Vector3((6.4 * Math.cos(turn)) / pinch, 1.15 + 0.75 * Math.sin(turn * 2 + 0.6), (7.6 * Math.sin(turn) * Math.cos(turn)) / pinch);
      }),
      true,
    );
    for (const side of [-0.17, 0.17]) {
      const points = rail.getSpacedPoints(120).slice(0, -1).map((point, index) => {
        const way = rail.getTangentAt(index / 120);
        return new Vector3(point.x - way.z * side, point.y - 0.3, point.z + way.x * side);
      });
      this.#put(new TubeGeometry(new CatmullRomCurve3(points, true), 260, 0.028, 8, true), this.#solid("#2dff82", 1));
    }
    for (let index = 0; index < 14; index += 1) {
      const point = rail.getPointAt(index / 14);
      this.#put(new CylinderGeometry(0.025, 0.05, point.y - 0.3, 8), this.#glass(0.8), [point.x, (point.y - 0.3) / 2, point.z]);
    }
    const { queue, going } = view.calendar;
    const length = rail.getLength();
    const total = Math.max(1, queue.reduce((sum, stop) => sum + stop.minutes, 0));
    const scale = Math.min(0.085, (length * 0.66) / total);
    let place = 0;
    for (const [index, stop] of queue.entries()) {
      const job = view.jobs.find((known) => known.id === stop.job);
      const color = job?.color ?? neon;
      const long = Math.max(0.42, stop.minutes * scale);
      const count = Math.max(1, Math.round(long / 0.95));
      const each = long / count;
      const middle = place + long / 2;
      const cars = Array.from({ length: count }, (_, car) => {
        const body = this.#touchable(this.#put(new CapsuleGeometry(0.25, Math.max(0.04, each - 0.56), 8, 20), this.#solid(color, index === view.stop ? 0.8 : 0.25)), { stop: index });
        this.#put(new CylinderGeometry(0.262, 0.262, Math.max(0.05, each - 0.62), 20), this.#solid(this.#light ? "#ffffff" : "#04160b", 0.1, 0.85), [0, 0, 0], body).scale.set(1, 1, 0.62);
        return { body, at: place + each * (car + 0.5) };
      });
      const halo = this.#glow(color, 2.2, [0, 0, 0]);
      const tag = this.#tag(shortName(job?.title ?? "Job", 18), `${stop.minutes} min`, new Vector3(), index === view.stop);
      this.#moves.push((time) => {
        const moved = this.#still || !going ? 0 : time * 0.16;
        const where = (at: number): number => ((((moved - at) / length) % 1) + 1) % 1;
        for (const { body, at } of cars) {
          body.position.copy(rail.getPointAt(where(at)));
          body.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), rail.getTangentAt(where(at)));
        }
        halo.position.copy(rail.getPointAt(where(middle)));
        tag.at.copy(halo.position).y += 0.62;
      });
      place += long + 0.34;
    }
    const high = rail.getPointAt(0.25).y + 1.5;
    const core = this.#put(new IcosahedronGeometry(0.62, 4), this.#solid("#35ff85", 1), [0, high, 0]);
    this.#glow("#35ff85", 4, [0, high, 0]);
    this.#moves.push((time) => core.scale.setScalar(1 + (going ? 0.05 : 0.01) * Math.sin(time * 2.6)));
  }

  #week(view: WorldSceneView): void {
    const monday = mondayOf(view.today, view.week);
    const tall = heightOf(closeAt);
    for (const [index, name] of weekdayNames.entries()) {
      const day = dayFrom(monday, index);
      const { turn, x, z } = dayPlace(index);
      const now = dayKey(day) === dayKey(view.today);
      const over = day < dayFrom(view.today);
      const plan = dayPlan(view.calendar, day);
      const used = plannedMinutes(plan);
      const tower = new Group();
      tower.position.set(x, 0, z);
      tower.rotation.y = -turn;
      this.#world.add(tower);
      this.#put(tile(1.72, 0.16, 1.42), this.#metal(), [0, -0.05, 0], tower);
      this.#wire(tile(1.72, 0.16, 1.42), now ? neon : this.#light ? "#3d9c62" : "#2a9a58", now ? 1 : 0.7, [0, -0.05, 0], tower);
      this.#touchable(this.#put(new BoxGeometry(1.35, tall, 1.05), this.#glass(this.#light ? 0.6 : 0.62), [0, tall / 2, 0], tower), { day });
      this.#wire(new BoxGeometry(1.35, tall, 1.05), now ? neon : this.#light ? "#3d9c62" : "#2a9a58", now ? 1 : 0.45, [0, tall / 2, 0], tower);
      for (let minute = openAt + 60; minute < closeAt; minute += 60) {
        this.#put(new BoxGeometry(minute % 180 === 0 ? 0.3 : 0.12, 0.012, 0.012), this.#solid("#6dffa4", 0.6), [-0.55, heightOf(minute), 0.54], tower);
      }
      for (const block of plan) {
        const color = view.jobs.find((job) => job.id === block.job)?.color ?? neon;
        const high = Math.max(0.05, (block.minutes / 60) * 0.42 - 0.035);
        this.#touchable(this.#put(new BoxGeometry(1.18, high, 0.9), this.#solid(color, 0.55, over ? 0.4 : 0.96), [0, heightOf(block.start + block.minutes / 2), 0], tower), { day, start: block.start }).renderOrder = 1;
      }
      if (used >= dayMinutes) {
        this.#glow(neon, 1.6, [0, tall + 0.05, 0], tower, 0.6);
      }
      this.#tag(`${name} ${day.getDate()}`, lengthWords(used), new Vector3(x, tall + 0.5, z), now);
    }
    for (const hour of [9, 12, 15, 18]) {
      this.#tag("", `${hour}:00`, new Vector3(-6.95, heightOf(hour * 60), 1.4));
    }
  }

  #month(view: WorldSceneView): void {
    const days = monthDays(view.today, view.month);
    const offset = weekdayOf(days[0] ?? view.today);
    const rows = Math.ceil((offset + days.length) / 7);
    for (const [index, name] of weekdayNames.entries()) {
      this.#tag("", name, new Vector3((index - 3) * 1.62, 0.15, -(rows / 2) * 1.42 - 1.7));
    }
    const ends = view.jobs.map((job) => ({ job, last: lastDayOf(view.calendar, job.id) })).filter(({ last }) => last !== null);
    for (const [index, day] of days.entries()) {
      const x = (((offset + index) % 7) - 3) * 1.62;
      const z = (Math.floor((offset + index) / 7) - (rows - 1) / 2) * 1.42;
      const now = dayKey(day) === dayKey(view.today);
      const skin = this.#glass(this.#light ? 0.75 : 0.9);
      skin.depthWrite = true;
      this.#touchable(this.#put(tile(1.48, 0.12, 1.28), skin, [x, 0, z]), { day });
      if (now) {
        this.#wire(tile(1.48, 0.12, 1.28), neon, 1, [x, 0, z]);
      }
      let high = 0.13;
      for (const block of dayPlan(view.calendar, day)) {
        const color = view.jobs.find((job) => job.id === block.job)?.color ?? neon;
        const thick = Math.max(0.03, (block.minutes / 60) * 0.17 - 0.025);
        this.#touchable(this.#put(tile(1.3, thick, 1.1), this.#solid(color, 0.42, day < dayFrom(view.today) ? 0.4 : 1), [x, high, z]), { day, start: block.start });
        high += thick + 0.025;
      }
      for (const { job, last } of ends) {
        if (last === dayKey(day) && day >= dayFrom(view.today)) {
          this.#put(new CylinderGeometry(0.02, 0.02, 0.9, 8), this.#solid("#ffffff", 0.4), [x + 0.4, high + 0.45, z]);
          this.#put(new ConeGeometry(0.17, 0.42, 4), this.#solid(job.color, 1), [x + 0.21, high + 0.76, z]).rotation.z = Math.PI / 2;
        }
      }
      this.#tag(String(day.getDate()), "", new Vector3(x - 0.48, high + 0.1, z + 0.36), now);
    }
  }

  #hit(event: PointerEvent): WorldHit | null {
    const box = this.#canvas.getBoundingClientRect();
    this.#ray.setFromCamera(new Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), this.#camera);
    const [found] = this.#ray.intersectObjects(this.#hits, false);
    return found === undefined ? null : { ...(found.object.userData as WorldHit), minute: Math.round(((found.point.y - 0.12) / 0.42) * 60 + openAt) };
  }

  readonly #down = (event: PointerEvent): void => {
    const painting = this.#view?.place === "week" || this.#view?.place === "month";
    this.#held = { x: event.clientX, spin: this.#spin, moved: false, painting };
    const hit = painting ? this.#hit(event) : null;
    if (hit !== null) {
      this.#touch.paint(hit, true);
    }
  };

  readonly #move = (event: PointerEvent): void => {
    if (this.#held === null) {
      return;
    }
    if (this.#held.painting) {
      const hit = this.#hit(event);
      if (hit !== null) {
        this.#touch.paint(hit, false);
      }
      return;
    }
    this.#held.moved ||= Math.abs(event.clientX - this.#held.x) > 5;
    const spin = this.#held.spin + (event.clientX - this.#held.x) * 0.006;
    this.#spin = Math.max(-seaLimits.sway, Math.min(seaLimits.sway, spin));
  };

  readonly #up = (event: PointerEvent): void => {
    const held = this.#held;
    this.#held = null;
    const hit = held === null || held.moved || held.painting ? null : this.#hit(event);
    if (hit !== null) {
      this.#touch.pick(hit);
    }
  };

  readonly #draw = (ms: number): void => {
    const { clientWidth: width, clientHeight: height } = this.#canvas;
    const passed = ms - this.#drawn;
    if (this.#view === null || width === 0 || height === 0 || document.hidden || passed < paceLimits.restMs) {
      return;
    }
    this.#drawn = ms;
    if (this.#pace.add(passed)) {
      this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.#pace.level === 1 ? 1 : 0.75));
      this.#ocean.rest(this.#pace.level);
      this.#size = "";
    }
    if (this.#size !== `${width}x${height}`) {
      this.#size = `${width}x${height}`;
      this.#renderer.setSize(width, height, false);
      this.#camera.aspect = width / height;
      this.#camera.updateProjectionMatrix();
    }
    const time = ms / 1000;
    const { from, to } = looks[this.#view.place];
    const wide = Math.max(1, 1.55 / this.#camera.aspect);
    const turn = this.#spin + (this.#still || this.#view.place !== "city" ? 0 : Math.sin(time * 0.1) * 0.08);
    const shift = this.#view.place === "city" && width > 860 ? 1.2 : 0;
    const pace = this.#still ? 1 : 1 - 0.93 ** Math.min(8, passed / 16.7);
    this.#from.lerp(new Vector3(from[0], this.#view.place === "city" ? from[1] : from[1] * (0.6 + 0.4 * wide), from[2] * wide).applyAxisAngle(new Vector3(0, 1, 0), turn), pace);
    this.#to.lerp(new Vector3(to[0] + shift * Math.cos(turn), to[1], to[2] - shift * Math.sin(turn)), pace);
    this.#camera.position.copy(this.#from);
    this.#camera.lookAt(this.#to);
    this.#ocean.step(this.#still ? 0 : time);
    for (const move of this.#moves) {
      move(this.#still ? 0 : time);
    }
    this.#renderer.render(this.#scene, this.#camera);
    const plates = this.#tags.map(({ element, at }) => {
      const seen = at.clone().project(this.#camera);
      return { element, seen, x: ((seen.x + 1) / 2) * width, y: ((1 - seen.y) / 2) * height, wide: element.offsetWidth, high: element.offsetHeight };
    });
    const heights = this.#view.place === "city" || this.#view.place === "queue" ? apart(plates) : plates.map(({ y }) => y);
    for (const [index, { element, seen, x, y }] of plates.entries()) {
      element.style.transform = `translate(-50%, -50%) translate(${x}px, ${heights[index] ?? y}px)`;
      element.style.visibility = seen.z < 1 ? "visible" : "hidden";
    }
  };
}

function tile(width: number, height: number, depth: number, round = 0.15): BufferGeometry {
  const shape = new Shape();
  const x = width / 2 - round;
  const y = depth / 2 - round;
  shape.absarc(x, y, round, 0, Math.PI / 2);
  shape.absarc(-x, y, round, Math.PI / 2, Math.PI);
  shape.absarc(-x, -y, round, Math.PI, Math.PI * 1.5);
  shape.absarc(x, -y, round, Math.PI * 1.5, Math.PI * 2);
  return new ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 6 }).rotateX(-Math.PI / 2);
}
