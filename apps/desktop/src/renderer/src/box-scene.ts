import { Group, Mesh, PerspectiveCamera, Scene, Vector3, type MeshPhysicalMaterial, type WebGLRenderer } from "three";
import { cubeShape, enamel, JobBox, rendererOn, stillness, Studio, themeIsLight, type BoxLook } from "./box-model.ts";
import { boxesAtOnce } from "./box-view.ts";
import { buildPrograms, isBuilt, SceneLife } from "./scene-life.ts";

export interface ShownBox {
  readonly id: string;
  readonly look: BoxLook;
}

export interface ShownCube {
  readonly key: string;
  readonly percent: number;
  readonly gold: boolean;
}

export interface BoxSceneView {
  readonly boxes: readonly ShownBox[];
  readonly chosen: string | null;
  readonly cubes: readonly ShownCube[];
}

export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly wide: number;
  readonly high: number;
}

export interface BoxPlaces {
  readonly bodies: readonly Spot[];
  readonly keys: readonly Spot[];
  readonly cubes: readonly Spot[];
  readonly tools: Spot;
}

const gap = 2.95;
const turned = -0.42;
const small = 0.86;
const fromRight = 186;
const lift = 0.36;
const cubeX = -2.15;
const middle = 1.12 - gap * ((boxesAtOnce - 1) / 2);
const tall = gap * boxesAtOnce - 0.1;
const cubeColors = ["#12b5ff", "#2df06a", "#ffd21f", "#ff8a00", "#ff2f7d", "#8b4dff"] as const;

interface Standing {
  readonly box: JobBox;
  at: number;
}

export class BoxScene {
  readonly #canvas: HTMLCanvasElement;
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #studio: Studio;
  readonly #camera = new PerspectiveCamera(15, 1, 1, 90);
  readonly #row = new Group();
  readonly #standing = new Map<string, Standing>();
  readonly #cubes = new Map<string, { readonly mesh: Mesh; percent: number }>();
  readonly #placed: (places: BoxPlaces) => void;
  readonly #point = new Vector3();
  #view: BoxSceneView = { boxes: [], chosen: null, cubes: [] };
  #lean = 0;
  #aim = 0;
  #last = 0;
  readonly #life = new SceneLife((now) => this.#draw(now), window);
  #size = "";

  constructor(canvas: HTMLCanvasElement, placed: (places: BoxPlaces) => void) {
    this.#canvas = canvas;
    this.#placed = placed;
    this.#renderer = rendererOn(canvas);
    this.#studio = new Studio(this.#renderer, this.#scene);
    this.#scene.add(this.#row);
    window.addEventListener("pointermove", this.#move);
  }

  run(on: boolean): void {
    this.#life.run(on);
  }

  show(view: BoxSceneView): void {
    this.#view = view;
    this.#studio.match(themeIsLight());
    const came = this.#standing.size > 0;
    for (const [id, { box }] of this.#standing) {
      const next = view.boxes.find((one) => one.id === id);
      if (next === undefined || !box.fits(next.look)) {
        box.close();
        this.#standing.delete(id);
      }
    }
    view.boxes.forEach(({ id, look }, index) => {
      const known = this.#standing.get(id);
      if (known !== undefined) {
        known.at = index;
        known.box.wear(look);
        return;
      }
      const box = new JobBox(look);
      box.group.rotation.y = turned;
      box.group.scale.setScalar(this.#sized(id));
      box.group.position.y = -(index * gap) - (came && !stillness.matches ? gap * 0.5 : 0);
      this.#row.add(box.group);
      this.#standing.set(id, { box, at: index });
    });
    this.#lay(view.cubes);
    this.#place();
    this.#life.warm(
      () => buildPrograms(this.#renderer, this.#scene, this.#camera, [null]),
      () => isBuilt(this.#renderer.info.programs),
    );
  }

  press(id: string): void {
    this.#standing.get(id)?.box.press();
  }

  flash(id: string): void {
    this.#standing.get(id)?.box.flash();
  }

  close(): void {
    this.#life.close();
    window.removeEventListener("pointermove", this.#move);
    for (const { box } of this.#standing.values()) {
      box.close();
    }
    this.#studio.close();
  }

  #sized(id: string): number {
    return id === this.#view.chosen ? 1 : small;
  }

  #lay(cubes: readonly ShownCube[]): void {
    for (const [key, { mesh }] of this.#cubes) {
      if (!cubes.some((cube) => cube.key === key)) {
        mesh.geometry.dispose();
        (mesh.material as MeshPhysicalMaterial).dispose();
        mesh.removeFromParent();
        this.#cubes.delete(key);
      }
    }
    cubes.forEach(({ key, percent, gold }, index) => {
      const known = this.#cubes.get(key);
      if (known !== undefined) {
        known.percent = percent;
        return;
      }
      const color = gold ? "#ffb020" : (cubeColors[index % cubeColors.length] ?? cubeColors[0]);
      const mesh = new Mesh(cubeShape(0.42), enamel(color, { emissive: color, emissiveIntensity: 0.5, metalness: 0.1 }));
      mesh.castShadow = true;
      this.#row.add(mesh);
      this.#cubes.set(key, { mesh, percent });
    });
  }

  #cubeY(index: number): number {
    const count = this.#view.cubes.length;
    const step = Math.min(0.72, 3 / Math.max(1, count));
    const half = ((count - 1) * step) / 2;
    const [top, bottom] = [middle + tall / 2 - 0.45 - half, middle - tall / 2 + 0.45 + half];
    const at = Math.max(0, this.#view.boxes.findIndex((box) => box.id === this.#view.chosen));
    return Math.max(bottom, Math.min(top, 1.2 - at * gap)) + half - index * step;
  }

  #spot(points: readonly (readonly [number, number, number])[]): Spot {
    const { clientWidth, clientHeight } = this.#canvas;
    const seen = points.map(([x, y, z]) => {
      this.#point.set(x, y, z).project(this.#camera);
      return [((this.#point.x + 1) / 2) * clientWidth, ((1 - this.#point.y) / 2) * clientHeight] as const;
    });
    const [left, top] = [Math.min(...seen.map(([x]) => x)), Math.min(...seen.map(([, y]) => y))];
    return { x: left, y: top, wide: Math.max(...seen.map(([x]) => x)) - left, high: Math.max(...seen.map(([, y]) => y)) - top };
  }

  #place(): void {
    const { clientWidth: wide, clientHeight: high } = this.#canvas;
    if (wide === 0 || high === 0) {
      this.#size = "";
      return;
    }
    const part = (index: number, id: string, half: number, low: number, up: number, depths: readonly number[]): Spot => {
      const size = this.#sized(id);
      const [sin, cos] = [Math.sin(turned), Math.cos(turned)];
      return this.#spot([-half, half].flatMap((x) => [low, up].flatMap((y) => depths.map((z) => [(x * cos + z * sin) * size, y * size - index * gap, (z * cos - x * sin) * size] as const))));
    };
    const { boxes, cubes, chosen } = this.#view;
    const at = Math.max(0, boxes.findIndex((box) => box.id === chosen));
    this.#placed({
      bodies: boxes.map(({ id }, index) => part(index, id, 1.05, 0.5, 2.3, [-1.05, 1.05])),
      keys: boxes.map(({ id }, index) => part(index, id, 0.84, 0.09, 0.44, [1.14])),
      cubes: cubes.map((_, index) => this.#spot([[cubeX - 0.36, this.#cubeY(index), 0.4]])),
      tools: this.#spot([[1.56, 1.14 - at * gap, 0]]),
    });
  }

  readonly #move = (event: PointerEvent): void => {
    this.#aim = (event.clientX / window.innerWidth) * 2 - 1;
  };

  readonly #draw = (now: number): void => {
    const { clientWidth: wide, clientHeight: high } = this.#canvas;
    if (wide === 0 || high === 0 || document.hidden) {
      return;
    }
    if (this.#size !== `${wide}x${high}`) {
      this.#size = `${wide}x${high}`;
      this.#renderer.setSize(wide, high, false);
      this.#look(wide, high);
      this.#place();
    }
    const dt = Math.min(0.05, (now - this.#last) / 1000);
    this.#last = now;
    this.step(dt, now / 1000);
  };

  #look(wide: number, high: number): void {
    const away = (tall / 2 / Math.tan((this.#camera.fov * Math.PI) / 360)) * 1.02;
    this.#camera.aspect = wide / high;
    this.#camera.position.set(0, middle + Math.sin(lift) * away, Math.cos(lift) * away);
    this.#camera.lookAt(0, middle, 0);
    this.#camera.setViewOffset(wide, high, wide / 2 - (wide - Math.min(fromRight, wide / 2)), 0, wide, high);
    this.#camera.updateProjectionMatrix();
    this.#camera.updateMatrixWorld();
  }

  step(dt: number, time: number): void {
    const calm = stillness.matches;
    const ease = (speed: number): number => (calm ? 1 : 1 - Math.exp(-dt * speed));
    this.#lean += (this.#aim - this.#lean) * ease(4);
    for (const [id, { box, at }] of this.#standing) {
      const { group } = box;
      const on = id === this.#view.chosen;
      group.position.y += (-(at * gap) - group.position.y) * ease(9);
      group.scale.setScalar(group.scale.x + (this.#sized(id) - group.scale.x) * ease(6));
      group.rotation.y += (turned + (on && !calm ? this.#lean * 0.12 : 0) - group.rotation.y) * ease(6);
      box.step(dt, time, on);
    }
    this.#view.cubes.forEach(({ key }, index) => {
      const cube = this.#cubes.get(key);
      if (cube !== undefined) {
        const drop = Math.max(0, (cube.percent - 90) / 10);
        cube.mesh.position.set(cubeX + drop * 0.6, this.#cubeY(index) + (calm ? 0 : Math.sin(time * 1.7 + index) * 0.05), 0.4);
        cube.mesh.scale.setScalar(0.62 + cube.percent * 0.004);
        cube.mesh.rotation.set(0.35, calm ? 0.6 : time * (cube.percent > 0 ? 2.2 : 0.7) + index, 0);
      }
    });
    this.#renderer.render(this.#scene, this.#camera);
  }
}
