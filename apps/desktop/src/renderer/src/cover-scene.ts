import { Color, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Path, PerspectiveCamera, Scene, Shape, type Material, type MeshPhysicalMaterial, type WebGLRenderer } from "three";
import { block, enamel, flat, JobBox, rendererOn, solid, stillness, Studio, themeIsLight, type BoxLook } from "./box-model.ts";

export interface CoverSceneView {
  readonly look: BoxLook;
  readonly ring: number | null;
  readonly moving: boolean;
}

interface Ring {
  readonly group: Group;
  readonly skin: MeshPhysicalMaterial;
  readonly runners: Group;
  lift: number;
}

export const ringColors = ["#12b5ff", "#8b4dff", "#ff2f7d", "#ffa114"] as const;

const blocks = 45;
const frameMs = 1000 / 32;
const boxSize = 0.92;

function band(inner: number, outer: number, high: number, skin: Material): Mesh {
  const shape = new Shape();
  shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
  const hole = new Path();
  hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const mesh = solid(new ExtrudeGeometry(shape, { depth: high, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 4, curveSegments: 96 }), skin);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

export class CoverScene {
  readonly #canvas: HTMLCanvasElement;
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #studio: Studio;
  readonly #camera = new PerspectiveCamera(28, 1, 0.1, 80);
  readonly #show = new Group();
  readonly #rings: readonly Ring[];
  readonly #rim: readonly Mesh[];
  readonly #skins = { done: flat("#2df06a"), now: flat("#ffd21f"), wait: enamel("#2a3342") };
  #box: JobBox | null = null;
  #view: CoverSceneView | null = null;
  #last = 0;
  #clock = 0;
  #frame = 0;
  #size = "";

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    this.#renderer = rendererOn(canvas);
    this.#studio = new Studio(this.#renderer, this.#scene);
    const drum = solid(new CylinderGeometry(1.66, 1.7, 1.2, 96), enamel("#20262f", { metalness: 0.9, clearcoat: 0.5, clearcoatRoughness: 0.3 }), 0, 0.6, 0);
    this.#show.add(drum);
    this.#rings = ringColors.map((color, index) => {
      const group = new Group();
      const inner = 1.76 + index * 0.47;
      const high = 0.98 - index * 0.22;
      const skin = enamel(color, { metalness: 0.12, emissive: color, emissiveIntensity: 0.02 });
      const runners = new Group();
      const spark = flat("#ffffff");
      for (let dash = 0; dash < 14; dash += 1) {
        const angle = (dash / 14) * Math.PI * 2;
        const mesh = block(0.09, 0.05, 0.46, 0.024, spark, Math.cos(angle) * (inner + 0.19), high + 0.05, Math.sin(angle) * (inner + 0.19));
        mesh.rotation.y = -angle;
        mesh.castShadow = false;
        runners.add(mesh);
      }
      group.add(band(inner, inner + 0.38, high, skin), runners);
      this.#show.add(group);
      return { group, skin, runners, lift: 0 };
    });
    this.#rim = Array.from({ length: blocks }, (_, index) => {
      const angle = -Math.PI / 2 + ((index - 1.5) / blocks) * Math.PI * 2;
      const piece = block(0.42, 0.24, 0.36, 0.05, this.#skins.wait, Math.cos(angle) * 3.9, 0.14, -Math.sin(angle) * 3.9);
      piece.rotation.y = angle + Math.PI / 2;
      this.#show.add(piece);
      return piece;
    });
    this.#show.scale.setScalar(stillness.matches ? 1 : 0.8);
    this.#scene.add(this.#show);
    this.#frame = requestAnimationFrame(this.#draw);
  }

  show(view: CoverSceneView): void {
    this.#view = view;
    const light = themeIsLight();
    this.#studio.match(light);
    this.#skins.wait.color = new Color(light ? "#b4bfcd" : "#2a3342");
    if (this.#box !== null && !this.#box.fits(view.look)) {
      this.#box.close();
      this.#box = null;
    }
    if (this.#box === null) {
      this.#box = new JobBox(view.look);
      this.#box.group.position.y = 1.2;
      this.#box.group.scale.setScalar(boxSize);
      this.#show.add(this.#box.group);
    } else {
      this.#box.wear(view.look);
    }
  }

  close(): void {
    cancelAnimationFrame(this.#frame);
    this.#box?.close();
    this.#studio.close();
    for (const skin of Object.values(this.#skins)) {
      skin.dispose();
    }
  }

  readonly #draw = (now: number): void => {
    this.#frame = requestAnimationFrame(this.#draw);
    const { clientWidth: wide, clientHeight: high } = this.#canvas;
    if (this.#view === null || wide === 0 || high === 0 || now - this.#last < frameMs) {
      return;
    }
    if (this.#size !== `${wide}x${high}`) {
      this.#size = `${wide}x${high}`;
      this.#renderer.setSize(wide, high, false);
      this.#camera.aspect = wide / high;
      const far = Math.max(1, 10.4 / 7.2 / this.#camera.aspect);
      this.#camera.position.set(0, 8.6 * far, 16.6 * far);
      this.#camera.lookAt(0, 1.2, 0);
      this.#camera.setViewOffset(wide, high, 0, high * 0.1, wide, high);
      this.#camera.updateProjectionMatrix();
    }
    const dt = Math.min(0.08, (now - this.#last) / 1000);
    this.#last = now;
    this.#clock += this.#view.moving ? dt : 0;
    this.#step(dt, this.#clock, this.#view);
    this.#renderer.render(this.#scene, this.#camera);
  };

  #step(dt: number, time: number, { look, ring: on, moving }: CoverSceneView): void {
    const calm = stillness.matches;
    const soft = calm ? 1 : 1 - Math.exp(-dt * 6);
    this.#show.scale.setScalar(this.#show.scale.x + (1 - this.#show.scale.x) * soft);
    if (this.#box !== null) {
      this.#box.group.rotation.y = calm ? 0 : Math.sin(time * 0.5) * 0.28;
      this.#box.step(dt, time, true);
    }
    this.#rings.forEach((ring, index) => {
      ring.lift += ((index === on && moving ? 1 : 0) - ring.lift) * soft;
      ring.group.position.y = ring.lift * 0.2;
      ring.skin.emissiveIntensity = 0.02 + ring.lift * 0.4;
      ring.runners.visible = ring.lift > 0.05;
      ring.runners.rotation.y = calm ? 0 : -time * 0.9;
    });
    const done = Math.floor((look.finished / Math.max(1, look.pieces)) * blocks);
    this.#rim.forEach((piece, index) => {
      piece.material = index < done ? this.#skins.done : index === done ? this.#skins.now : this.#skins.wait;
      piece.position.y = 0.14 + (index === done && !calm && moving ? Math.abs(Math.sin(time * 4)) * 0.22 : 0);
    });
  }
}
