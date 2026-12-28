import { CanvasTexture, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, NeutralToneMapping, PCFSoftShadowMap, PlaneGeometry, PMREMGenerator, Scene, SRGBColorSpace, WebGLRenderer, type BufferGeometry, type Material, type Object3D, type Texture } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { BoxKey, KeyTone } from "./box-view.ts";

export interface BoxLook {
  readonly name: string;
  readonly body: string;
  readonly glow: string;
  readonly pieces: number;
  readonly finished: number;
  readonly working: boolean;
  readonly percent: number | null;
  readonly key: BoxKey;
}

interface Painted {
  readonly brush: CanvasRenderingContext2D;
  readonly map: CanvasTexture;
  readonly wide: number;
  readonly high: number;
}

export const stillness = window.matchMedia("(prefers-reduced-motion: reduce)");

const face = '"Bahnschrift", "Roboto Condensed Variable", "Roboto Condensed", "Segoe UI", sans-serif';
const keyColors: Record<KeyTone, string> = { go: "#2df06a", wait: "#ffb020", still: "#9aa7b8" };
const mostTiles = 48;
const seamGlow = { on: 0.95, off: 0.45 } as const;

export function themeIsLight(): boolean {
  return document.documentElement.dataset["theme"] === "light";
}

export function rendererOn(canvas: HTMLCanvasElement): WebGLRenderer {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  return renderer;
}

export function enamel(color: string, more: ConstructorParameters<typeof MeshPhysicalMaterial>[0] = {}): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.06, ...more });
}

export function flat(color: string): MeshBasicMaterial {
  return new MeshBasicMaterial({ color, toneMapped: false });
}

export function solid(shape: BufferGeometry, skin: Material, x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(shape, skin);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function block(wide: number, high: number, deep: number, round: number, skin: Material, x = 0, y = 0, z = 0): Mesh {
  return solid(new RoundedBoxGeometry(wide, high, deep, 4, round), skin, x, y, z);
}

export function discard(root: Object3D): void {
  root.traverse((item) => {
    const { geometry, material } = item as Partial<{ geometry: BufferGeometry; material: Material | Material[] }>;
    geometry?.dispose();
    for (const skin of material === undefined ? [] : [material].flat()) {
      (skin as Partial<{ map: Texture | null }>).map?.dispose();
      skin.dispose();
    }
  });
  root.removeFromParent();
}

function studio(renderer: WebGLRenderer, light: boolean): Texture {
  const room = new Scene();
  room.background = new Color(light ? "#b8c2cf" : "#0a0d13");
  const lamps: readonly (readonly [number, number, number, number, number, number, string])[] = [
    [0, 9, 1, 9, 3, 5, "#ffffff"],
    [0, 7, 7, 6, 0.5, light ? 5 : 9, "#ffffff"],
    [-9, 3, 4, 2.2, 9, light ? 5 : 11, "#ffffff"],
    [9, 2, 3, 1.4, 9, light ? 4 : 8, "#cfe4ff"],
    [0, 2, 11, 7, 1.1, light ? 3 : 2.4, "#ffffff"],
    [0, 3, -10, 16, 2, light ? 3 : 3.5, "#bfd4ff"],
  ];
  for (const [x, y, z, wide, high, power, tint] of lamps) {
    const lamp = new Mesh(new PlaneGeometry(wide, high), new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(power), side: DoubleSide }));
    lamp.position.set(x, y, z);
    lamp.lookAt(0, 0, 0);
    room.add(lamp);
  }
  const maker = new PMREMGenerator(renderer);
  const map = maker.fromScene(room, 0.025).texture;
  maker.dispose();
  discard(room);
  return map;
}

export class Studio {
  readonly #renderer: WebGLRenderer;
  readonly #scene: Scene;
  #light: boolean | null = null;

  constructor(renderer: WebGLRenderer, scene: Scene) {
    this.#renderer = renderer;
    this.#scene = scene;
    const sun = new DirectionalLight("#ffffff", 1.15);
    sun.position.set(-4, 9, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 6;
    sun.shadow.bias = -0.0004;
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
    scene.add(sun, new HemisphereLight("#ffffff", "#223044", 0.12));
  }

  match(light: boolean): void {
    if (this.#light === light) {
      return;
    }
    this.#light = light;
    this.#scene.environment?.dispose();
    this.#scene.environment = studio(this.#renderer, light);
    this.#renderer.toneMappingExposure = light ? 1 : 1.1;
  }

  close(): void {
    this.#scene.environment?.dispose();
    discard(this.#scene);
    this.#renderer.dispose();
  }
}

function painted(wide: number, high: number): Painted {
  const canvas = document.createElement("canvas");
  canvas.width = wide;
  canvas.height = high;
  const brush = canvas.getContext("2d");
  if (brush === null) {
    throw new Error("This computer cannot paint the box.");
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return { brush, map, wide, high };
}

function cut(brush: CanvasRenderingContext2D, words: string, room: number): string {
  if (brush.measureText(words).width <= room) {
    return words;
  }
  let kept = words;
  while (kept !== "" && brush.measureText(`${kept}…`).width > room) {
    kept = kept.slice(0, -1);
  }
  return `${kept.trimEnd()}…`;
}

export function twoLines(words: string, wide: (text: string) => number, room: number): readonly string[] {
  const lines: string[] = [];
  for (const word of words.split(/\s+/u).filter((one) => one !== "")) {
    const last = lines.at(-1);
    if (last !== undefined && (lines.length === 2 || wide(`${last} ${word}`) <= room)) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines;
}

export class JobBox {
  readonly group = new Group();
  readonly #screen = painted(1056, 696);
  readonly #print = painted(768, 144);
  readonly #key = new Group();
  readonly #cap = flat(keyColors.go);
  readonly #seam: MeshBasicMaterial;
  readonly #tiles: readonly Mesh[];
  readonly #skins: { readonly made: Material; readonly now: Material; readonly wait: Material };
  #look: BoxLook;
  #shown = "";
  #push = 0;
  #pulse = 0;

  constructor(look: BoxLook) {
    this.#look = look;
    const metal = enamel("#20262f", { metalness: 0.9, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    const black = enamel("#04060a", { roughness: 0.12, metalness: 0.1, clearcoatRoughness: 0.03 });
    const body = enamel(look.body);
    const deep = enamel(`#${new Color(look.body).multiplyScalar(0.55).getHexString()}`);
    this.#seam = flat(look.glow);
    this.group.add(block(2.1, 0.44, 2.1, 0.07, metal, 0, 0.26, 0), block(2.1, 1.5, 2.1, 0.07, body, 0, 1.27, 0), block(2.1, 0.16, 2.1, 0.06, metal, 0, 2.14, 0), block(2.03, 1.9, 2.03, 0.05, this.#seam, 0, 1.17, 0));
    for (const x of [-0.78, 0.78]) {
      for (const z of [-0.78, 0.78]) {
        this.group.add(block(0.34, 0.1, 0.34, 0.04, metal, x, 0.03, z));
      }
    }
    const rib = new RoundedBoxGeometry(0.05, 1.02, 0.07, 2, 0.024);
    for (const side of [-1, 1]) {
      this.group.add(block(0.05, 1.16, 1.62, 0.025, deep, side * 1.045, 1.27, 0));
      for (let index = 0; index < 11; index += 1) {
        this.group.add(solid(rib, metal, side * 1.075, 1.27, -0.7 + index * 0.14));
      }
    }
    const pane = (paint: Painted, wide: number, high: number): Mesh => new Mesh(new PlaneGeometry(wide, high), new MeshBasicMaterial({ map: paint.map, transparent: true, toneMapped: false }));
    const glass = pane(this.#screen, 1.74, 1.147);
    glass.position.set(0, 1.27, 1.0835);
    const words = pane(this.#print, 1.36, 0.255);
    words.position.z = 0.0715;
    this.#key.add(block(1.66, 0.29, 0.14, 0.05, this.#cap), words);
    this.#key.position.set(0, 0.26, 1.07);
    this.group.add(block(1.88, 1.28, 0.06, 0.03, metal, 0, 1.27, 1.04), block(1.8, 1.2, 0.06, 0.028, black, 0, 1.27, 1.052), glass, block(1.76, 0.37, 0.05, 0.024, black, 0, 0.26, 1.04), this.#key, block(1.9, 0.04, 1.9, 0.018, black, 0, 2.215, 0));
    const count = Math.max(1, Math.min(mostTiles, look.pieces));
    const across = Math.ceil(Math.sqrt(count * 1.4));
    const down = Math.ceil(count / across);
    const [wide, deepness] = [1.8 / across, 1.8 / down];
    const tile = new RoundedBoxGeometry(wide * 0.86, 0.08, deepness * 0.86, 2, 0.025);
    this.#skins = { made: flat(look.glow), now: flat("#ffffff"), wait: enamel("#2b323d", { metalness: 0.8, roughness: 0.5 }) };
    this.#tiles = Array.from({ length: count }, (_, index) => solid(tile, this.#skins.wait, -0.9 + wide * ((index % across) + 0.5), 2.25, 0.9 - deepness * (Math.floor(index / across) + 0.5)));
    this.group.add(...this.#tiles);
    this.wear(look);
  }

  fits({ name, body, pieces }: BoxLook): boolean {
    return name === this.#look.name && body === this.#look.body && Math.min(mostTiles, pieces) === Math.min(mostTiles, this.#look.pieces);
  }

  press(): void {
    this.#push = 1;
  }

  flash(): void {
    this.#pulse = 1;
  }

  wear(look: BoxLook): void {
    this.#look = look;
    const stamp = `${look.name}|${look.percent}|${look.key.word}|${look.key.tone}`;
    if (stamp === this.#shown) {
      return;
    }
    this.#shown = stamp;
    const { brush, map, wide, high } = this.#screen;
    brush.clearRect(0, 0, wide, high);
    brush.fillStyle = "#ffffff";
    brush.textBaseline = "top";
    brush.textAlign = "left";
    const room = wide - 116;
    brush.font = `800 132px ${face}`;
    const big = twoLines(look.name, (text) => brush.measureText(text).width, room);
    const size = big.some((line) => brush.measureText(line).width > room) ? 100 : 132;
    brush.font = `800 ${size}px ${face}`;
    twoLines(look.name, (text) => brush.measureText(text).width, room).forEach((line, index) => brush.fillText(cut(brush, line, room), 58, 60 + index * size * 1.04));
    if (look.percent !== null) {
      brush.fillStyle = look.glow;
      brush.font = `800 250px ${face}`;
      brush.textBaseline = "alphabetic";
      brush.textAlign = "right";
      brush.fillText(`${look.percent}%`, wide - 52, high - 62);
    }
    map.needsUpdate = true;
    const key = this.#print.brush;
    key.clearRect(0, 0, this.#print.wide, this.#print.high);
    key.fillStyle = look.key.tone === "wait" ? "#251500" : "#02200e";
    key.font = `800 104px ${face}`;
    key.textAlign = "center";
    key.textBaseline = "middle";
    key.fillText(look.key.word, this.#print.wide / 2, this.#print.high / 2 + 6);
    this.#print.map.needsUpdate = true;
    this.#cap.color.set(keyColors[look.key.tone]);
  }

  step(dt: number, time: number, bright: boolean): void {
    const calm = stillness.matches;
    this.#push *= Math.exp(-dt * 7);
    this.#pulse *= Math.exp(-dt * 3);
    this.#key.position.z = 1.075 - this.#push * 0.07;
    this.#seam.color.set(this.#look.glow).multiplyScalar(Math.min(1.4, (bright ? seamGlow.on : seamGlow.off) + this.#pulse * 0.6 + (calm ? 0 : Math.sin(time * 2.2) * 0.08)));
    const made = Math.floor((this.#look.finished / Math.max(1, this.#look.pieces)) * this.#tiles.length);
    this.#tiles.forEach((tile, index) => {
      const now = this.#look.working && index === made;
      tile.material = index < made ? this.#skins.made : now ? this.#skins.now : this.#skins.wait;
      tile.position.y = 2.25 + (index < made ? 0.07 : now && !calm ? 0.12 + Math.abs(Math.sin(time * 4)) * 0.16 : 0);
    });
  }

  close(): void {
    discard(this.group);
    for (const skin of Object.values(this.#skins)) {
      skin.dispose();
    }
  }
}

export function cubeShape(size: number): BufferGeometry {
  return new RoundedBoxGeometry(size, size, size, 4, size * 0.18);
}
