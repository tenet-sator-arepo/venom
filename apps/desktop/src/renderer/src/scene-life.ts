import type { Camera, Scene, WebGLRenderer, WebGLRenderTarget } from "three";

const pollMs = 16;
const longestMs = 8000;

export function isBuilt(programs: readonly object[] | null): boolean {
  return (programs ?? []).every((program) => (program as { readonly isReady?: () => boolean }).isReady?.() ?? true);
}

export interface SceneClock {
  requestAnimationFrame(draw: (now: number) => void): number;
  cancelAnimationFrame(id: number): void;
}

export class SceneLife {
  readonly #draw: (now: number) => void;
  readonly #clock: SceneClock;
  #frame = 0;
  #poll: ReturnType<typeof setTimeout> | undefined;
  #running = false;
  #ready = false;
  #warming = false;

  constructor(draw: (now: number) => void, clock: SceneClock) {
    this.#draw = draw;
    this.#clock = clock;
  }

  get resting(): boolean {
    return this.#ready && !this.#running;
  }

  run(on: boolean): void {
    if (on === this.#running) {
      return;
    }
    this.#running = on;
    this.#next();
  }

  warm(build: () => void, built: () => boolean): void {
    if (this.#warming) {
      return;
    }
    this.#warming = true;
    let since = 0;
    const look = (): void => {
      if (built() || performance.now() - since > longestMs) {
        this.#ready = true;
        this.#next();
        return;
      }
      this.#poll = setTimeout(look, pollMs);
    };
    this.#poll = setTimeout(() => {
      since = performance.now();
      build();
      look();
    });
  }

  close(): void {
    this.#running = false;
    clearTimeout(this.#poll);
    this.#clock.cancelAnimationFrame(this.#frame);
  }

  #next(): void {
    this.#clock.cancelAnimationFrame(this.#frame);
    if (this.#running && this.#ready) {
      this.#frame = this.#clock.requestAnimationFrame(this.#step);
    }
  }

  readonly #step = (now: number): void => {
    this.#next();
    this.#draw(now);
  };
}

export function buildPrograms(renderer: WebGLRenderer, scene: Scene, camera: Camera, targets: readonly (WebGLRenderTarget | null)[]): void {
  for (const target of targets) {
    renderer.setRenderTarget(target);
    renderer.compile(scene, camera);
  }
  renderer.setRenderTarget(null);
}
