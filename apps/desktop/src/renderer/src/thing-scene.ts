import { Group, OrthographicCamera, Scene, type WebGLRenderer } from "three";
import { discard, rendererOn, stillness, Studio, themeIsLight } from "./box-model.ts";
import type { ThingLook } from "./howto-view.ts";
import { buildPrograms, isBuilt, SceneLife } from "./scene-life.ts";
import { thingModel } from "./thing-model.ts";

export interface ShownThing {
  readonly id: string;
  readonly look: ThingLook;
}

interface Standing {
  readonly model: Group;
  readonly stamp: string;
  spin: number;
  size: number;
}

const restMs = 30;
const lean = { x: 0.26, y: -0.52 } as const;

export class ThingScene {
  readonly #canvas: HTMLCanvasElement;
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #studio: Studio;
  readonly #camera = new OrthographicCamera(0, 1, 0, 1, -2000, 2000);
  readonly #life = new SceneLife((now) => this.#draw(now), window);
  readonly #known = new Map<string, Standing>();
  #hero: Standing | null = null;
  #chosen: string | null = null;
  #drawn = 0;
  #size = "";

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    this.#renderer = rendererOn(canvas);
    this.#renderer.autoClear = false;
    this.#renderer.shadowMap.enabled = false;
    this.#studio = new Studio(this.#renderer, this.#scene);
  }

  run(on: boolean): void {
    this.#life.run(on);
  }

  show(things: readonly ShownThing[], chosen: string | null): void {
    this.#studio.match(themeIsLight());
    for (const [id, { model, stamp }] of this.#known) {
      if (!things.some((thing) => thing.id === id && JSON.stringify(thing.look) === stamp)) {
        discard(model);
        this.#known.delete(id);
      }
    }
    for (const { id, look } of things) {
      if (!this.#known.has(id)) {
        this.#known.set(id, this.#stand(look));
      }
    }
    const picked = things.find(({ id }) => id === chosen);
    if (picked === undefined || picked.id !== this.#chosen || this.#hero?.stamp !== JSON.stringify(picked.look)) {
      if (this.#hero !== null) {
        discard(this.#hero.model);
      }
      this.#hero = picked === undefined ? null : this.#stand(picked.look);
      this.#chosen = picked?.id ?? null;
    }
    this.#life.warm(
      () => buildPrograms(this.#renderer, this.#scene, this.#camera, [null]),
      () => isBuilt(this.#renderer.info.programs),
    );
  }

  close(): void {
    this.#life.close();
    this.#studio.close();
  }

  #stand(look: ThingLook): Standing {
    const model = thingModel(look);
    model.visible = false;
    this.#scene.add(model);
    return { model, stamp: JSON.stringify(look), spin: 0, size: 0.6 };
  }

  #put({ model, size }: Standing, box: DOMRect, base: DOMRect, spin: number, tip: number): void {
    const scale = (Math.min(box.width, box.height) / 2.9) * size;
    model.visible = true;
    model.position.set(box.left - base.left + box.width / 2, -(box.top - base.top + box.height / 2), 0);
    model.scale.setScalar(scale);
    model.rotation.set(lean.x + tip, lean.y + spin, 0);
  }

  readonly #draw = (now: number): void => {
    const passed = now - this.#drawn;
    const { clientWidth: wide, clientHeight: high } = this.#canvas;
    if (wide === 0 || high === 0 || document.hidden || passed < restMs) {
      return;
    }
    this.#drawn = now;
    if (this.#size !== `${wide}x${high}`) {
      this.#size = `${wide}x${high}`;
      this.#renderer.setSize(wide, high, false);
      Object.assign(this.#camera, { left: 0, right: wide, top: 0, bottom: -high });
      this.#camera.updateProjectionMatrix();
    }
    const calm = stillness.matches;
    const ease = calm ? 1 : 1 - 0.86 ** Math.min(8, passed / 16.7);
    const base = this.#canvas.getBoundingClientRect();
    const home = this.#canvas.parentElement;
    const frame = home?.querySelector("[data-things]")?.getBoundingClientRect();
    const stage = home?.querySelector("[data-hero]")?.getBoundingClientRect();
    this.#renderer.setScissorTest(false);
    this.#renderer.clear();
    this.#renderer.setScissorTest(true);
    if (frame !== undefined) {
      home?.querySelectorAll<HTMLElement>("[data-thing]").forEach((spot) => {
        const one = this.#known.get(spot.dataset["thing"] ?? "");
        const box = spot.getBoundingClientRect();
        if (one === undefined || box.bottom < frame.top || box.top > frame.bottom) {
          return;
        }
        const near = spot.closest(":hover, [aria-current=true]") !== null;
        one.spin += ((near ? 0.42 : 0) - one.spin) * ease;
        one.size += ((near ? 1.12 : 1) - one.size) * ease;
        this.#put(one, box, base, one.spin, 0);
      });
      this.#renderer.setScissor(frame.left - base.left, high - (frame.bottom - base.top), frame.width, frame.height);
      this.#renderer.render(this.#scene, this.#camera);
      this.#known.forEach(({ model }) => (model.visible = false));
    }
    if (this.#hero !== null && stage !== undefined) {
      this.#hero.size += (1 - this.#hero.size) * ease * 0.7;
      this.#put(this.#hero, stage, base, calm ? 0 : Math.sin(now / 1500) * 0.55 + 0.3, calm ? 0 : Math.sin(now / 2100) * 0.05);
      this.#renderer.setScissor(stage.left - base.left, high - (stage.bottom - base.top), stage.width, stage.height);
      this.#renderer.render(this.#scene, this.#camera);
      this.#hero.model.visible = false;
    }
  };
}
