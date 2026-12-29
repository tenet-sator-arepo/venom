import { AdditiveBlending, BufferAttribute, Color, CylinderGeometry, DataTexture, DoubleSide, Group, IcosahedronGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending, PlaneGeometry, RepeatWrapping, RGBAFormat, ShaderMaterial, Sprite, SpriteMaterial, TorusGeometry, UnsignedByteType, Vector3, Vector4, type BufferGeometry, type Texture, type WebGLRenderTarget } from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

export interface Island {
  readonly x: number;
  readonly z: number;
  readonly wide: number;
  readonly color: string;
}

export interface Rock {
  readonly at: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly seed: number;
  readonly fine?: number;
}

interface Fall {
  readonly at: readonly [number, number];
  readonly wide: number;
  readonly high: number;
}

export const seaLimits = { islands: 9, deck: 0.62, sway: 0.34 } as const;

const grain = 512;
const mirrors = [[1024, 640], [640, 400], [384, 240]] as const;
const falls: readonly Fall[] = [
  { at: [-10.6, -11.5], wide: 3.7, high: 11.4 },
  { at: [10.1, -12.5], wide: 3.7, high: 11.2 },
];
const rocks: readonly Rock[] = [
  { at: [-20, 4.5, -11], size: [7.6, 13, 7], seed: 3 },
  { at: [-15.6, 1.6, -7.2], size: [3.8, 7.4, 4], seed: 11 },
  { at: [-17.8, 0.6, -1.2], size: [4.6, 4.8, 4.2], seed: 19 },
  { at: [-13.4, 0.1, -3.4], size: [2.7, 2.6, 2.6], seed: 29 },
  { at: [-11, 5.2, -16.6], size: [7.4, 11.6, 4.6], seed: 37 },
  { at: [-6, 4, -14.6], size: [3.5, 11.6, 4], seed: 43 },
  { at: [-4.6, 1.2, -12], size: [2.6, 5, 2.6], seed: 47 },
  { at: [-1.2, 6.6, -19.4], size: [7.6, 13.4, 5], seed: 53 },
  { at: [3.4, 3.2, -15.8], size: [4, 10.6, 4], seed: 59 },
  { at: [5.6, 3.8, -14.8], size: [3.2, 11.4, 4], seed: 61 },
  { at: [5.4, 0.8, -11.6], size: [2.6, 4.4, 2.4], seed: 67 },
  { at: [10.6, 5.2, -17.4], size: [7.4, 11.8, 4.6], seed: 71 },
  { at: [20.4, 4.4, -12], size: [7, 13.4, 7], seed: 73 },
  { at: [16.6, 1.4, -8.4], size: [3.6, 7.2, 3.8], seed: 79 },
  { at: [18.6, 0.4, -2.2], size: [4.4, 4.4, 4], seed: 83 },
  { at: [13.8, 0, -4.6], size: [2.5, 1.9, 2.3], seed: 89 },
  { at: [-12.2, -0.3, 5.6], size: [4.4, 2.4, 3], seed: 97 },
  { at: [-8.2, -0.35, 8.6], size: [2.6, 1.3, 1.9], seed: 101 },
  { at: [12.8, -0.35, 6.4], size: [3.6, 2, 2.8], seed: 103 },
  { at: [9.8, -0.2, -3.4], size: [1.3, 0.8, 1], seed: 107, fine: 14 },
  { at: [-7.6, -0.2, -7.4], size: [1.5, 1, 1.2], seed: 109, fine: 14 },
];

const spheres = new Map<number, BufferGeometry>();
let kept: Uint8Array<ArrayBuffer> | null = null;

const mix = (from: number, to: number, part: number): number => from + (to - from) * part;
const soft = (part: number): number => part * part * part * (part * (part * 6 - 15) + 10);

function dice(seed: number): () => number {
  let state = seed * 2654435761;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function stoneGrain(): Uint8Array<ArrayBuffer> {
  const heights = new Float32Array(grain * grain);
  for (const [octave, cells] of [4, 8, 16, 32, 64].entries()) {
    const roll = dice(octave + 7);
    const lattice = Float32Array.from({ length: cells * cells }, roll);
    for (let y = 0; y < grain; y += 1) {
      for (let x = 0; x < grain; x += 1) {
        const [fx, fy] = [(x / grain) * cells, (y / grain) * cells];
        const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
        const [px, py] = [soft(fx - ix), soft(fy - iy)];
        const corner = (dx: number, dy: number): number => lattice[((iy + dy) % cells) * cells + ((ix + dx) % cells)] ?? 0;
        const at = y * grain + x;
        heights[at] = (heights[at] ?? 0) + mix(mix(corner(0, 0), corner(1, 0), px), mix(corner(0, 1), corner(1, 1), px), py) * 0.5 ** (octave + 1);
      }
    }
  }
  const cells = 7;
  const roll = dice(5);
  const seeds = Array.from({ length: cells * cells }, () => [roll(), roll()] as const);
  const data = new Uint8Array(grain * grain * 4);
  const height = (x: number, y: number): number => heights[((y + grain) % grain) * grain + ((x + grain) % grain)] ?? 0;
  for (let y = 0; y < grain; y += 1) {
    for (let x = 0; x < grain; x += 1) {
      const bend = (height(x, y) - 0.5) * 1.5;
      const [fx, fy] = [(x / grain) * cells + bend, (y / grain) * cells - bend];
      const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
      let [near, next] = [9, 9];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const [sx, sy] = seeds[((iy + dy + cells) % cells) * cells + ((ix + dx + cells) % cells)] ?? [0, 0];
          const away = Math.hypot(ix + dx + sx - fx, iy + dy + sy - fy);
          [near, next] = away < near ? [away, near] : [near, Math.min(next, away)];
        }
      }
      const at = (y * grain + x) * 4;
      data[at] = 128 + (height(x + 1, y) - height(x - 1, y)) * 1500;
      data[at + 1] = 128 + (height(x, y + 1) - height(x, y - 1)) * 1500;
      data[at + 2] = height(x, y) * 255;
      data[at + 3] = Math.max(0, 1 - (next - near) * 9) * 255;
    }
  }
  return data;
}

function grainTexture(): DataTexture {
  kept ??= stoneGrain();
  const texture = new DataTexture(kept, grain, grain, RGBAFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function sphere(fine: number): BufferGeometry {
  const known = spheres.get(fine);
  if (known !== undefined) {
    return known;
  }
  const raw = new IcosahedronGeometry(1, fine);
  raw.deleteAttribute("uv");
  raw.deleteAttribute("normal");
  const made = mergeVertices(raw, 1e-4);
  raw.dispose();
  spheres.set(fine, made);
  return made;
}

export function stone({ seed, size, fine = 30 }: Rock): BufferGeometry {
  const roll = dice(seed);
  const cuts = Array.from({ length: 34 }, (_, index) => {
    const up = roll() * 2 - 1;
    const turn = roll() * Math.PI * 2;
    const flat = Math.sqrt(1 - up * up);
    return { way: new Vector3(Math.cos(turn) * flat, up, Math.sin(turn) * flat), far: index < 12 ? 0.6 + roll() * 0.22 : 0.76 + roll() * 0.2 };
  });
  const waves = Array.from({ length: 9 }, (_, index) => ({ way: new Vector3(roll() - 0.5, roll() - 0.5, roll() - 0.5).normalize().multiplyScalar(4 + index * 2.3), shift: roll() * 9, tall: 0.06 / (1 + index * 0.35) }));
  const shape = sphere(fine).clone();
  const places = shape.getAttribute("position") as BufferAttribute;
  const point = new Vector3();
  for (let index = 0; index < places.count; index += 1) {
    point.fromBufferAttribute(places, index).normalize();
    let far = 1.12;
    for (const cut of cuts) {
      const facing = point.dot(cut.way);
      if (facing > 0.05) {
        far = Math.min(far, cut.far / facing);
      }
    }
    for (const { way, shift, tall } of waves) {
      far += (Math.abs(Math.sin(point.dot(way) + shift)) - 0.6) * tall;
    }
    const ledge = (point.y * far * size[1] * 0.85 + Math.sin(point.x * 5 + seed) * 0.4) % 1;
    far *= 1 - 0.035 * Math.abs(ledge);
    point.multiplyScalar(far);
    places.setXYZ(index, point.x * size[0], point.y * size[1], point.z * size[2]);
  }
  shape.computeVertexNormals();
  return shape;
}

const hazeWords = `
  vec3 inHaze(vec3 color, vec3 place, float far) {
    float low = exp(-max(place.y, 0.0) * 0.42);
    float deep = smoothstep(24.0, 52.0, far);
    return mix(color, uHaze, clamp(deep * (0.05 + 0.6 * low), 0.0, 0.9));
  }`;

const rockLooks = {
  vertexShader: `
    varying vec3 vPlace;
    varying vec3 vWay;
    void main() {
      vec4 place = modelMatrix * vec4(position, 1.0);
      vPlace = place.xyz;
      vWay = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * place;
    }`,
  fragmentShader: `
    uniform sampler2D uGrain;
    uniform vec3 uStone;
    uniform vec3 uGlow;
    uniform vec3 uSky;
    uniform vec3 uHaze;
    uniform vec3 uFalls[2];
    uniform float uDay;
    uniform float uTime;
    varying vec3 vPlace;
    varying vec3 vWay;
    ${hazeWords}
    void main() {
      vec3 share = pow(abs(vWay), vec3(5.0));
      share /= share.x + share.y + share.z;
      vec4 x1 = texture2D(uGrain, vPlace.zy * vec2(0.1, 0.062));
      vec4 y1 = texture2D(uGrain, vPlace.xz * 0.13);
      vec4 z1 = texture2D(uGrain, vPlace.xy * vec2(0.1, 0.062));
      vec4 x2 = texture2D(uGrain, vPlace.zy * vec2(0.7, 0.26));
      vec4 y2 = texture2D(uGrain, vPlace.xz * 0.6);
      vec4 z2 = texture2D(uGrain, vPlace.xy * vec2(0.7, 0.26));
      vec3 bump = share.x * vec3(0.0, (x1.g + x2.g) - 1.004, (x1.r + x2.r) - 1.004) + share.y * vec3((y1.r + y2.r) - 1.004, 0.0, (y1.g + y2.g) - 1.004) + share.z * vec3((z1.r + z2.r) - 1.004, (z1.g + z2.g) - 1.004, 0.0);
      vec3 cut = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
      cut *= sign(dot(cut, vWay));
      vec3 way = normalize(mix(vWay, cut, 0.55) - bump * mix(2.1, 1.05, uDay));
      float rough = share.x * x2.b + share.y * y2.b + share.z * z2.b;
      float crack = share.x * x1.a + share.y * y1.a + share.z * z1.a;
      vec3 eye = normalize(cameraPosition - vPlace);
      float up = way.y * 0.5 + 0.5;
      vec3 light = uSky * (0.18 + 0.82 * up * up);
      vec3 sun = normalize(vec3(-0.35, 0.75, 0.55));
      light += uSky * max(dot(way, sun), 0.0) * mix(0.9, 1.5, uDay);
      for (int i = 0; i < 2; i++) {
        vec3 path = vec3(uFalls[i].x, clamp(vPlace.y, 0.0, uFalls[i].y), uFalls[i].z + 1.4) - vPlace;
        float far = length(path);
        light += uGlow * max(dot(way, path / far) * 0.75 + 0.25, 0.0) * 15.0 / (5.0 + far * far) * (1.0 - uDay * 0.8);
      }
      float wet = 1.0 - smoothstep(0.0, 1.5, vPlace.y);
      light += uGlow * wet * (0.28 + 0.4 * max(-way.y + 0.4, 0.0)) * (1.0 - uDay * 0.7);
      vec3 color = uStone * mix(0.12 + rough * rough * 3.2, 0.5 + rough * 0.55, uDay) * light * (1.0 - crack * mix(0.6, 0.3, uDay));
      color += mix(uGlow, uSky, 0.5) * pow(max(dot(way, normalize(sun + eye)), 0.0), 42.0) * (0.1 + wet * 0.55) * (1.0 - uDay * 0.85);
      float vein = smoothstep(0.62, 1.0, crack) * smoothstep(0.5, 0.62, texture2D(uGrain, vPlace.xy * 0.05 + vPlace.z * 0.03).b);
      vein *= 0.72 + 0.28 * sin(uTime * 1.3 + vPlace.y * 0.8 + vPlace.x * 0.5);
      color += uGlow * vein * mix(1.9, 0.3, uDay) * (0.3 + 0.65 * exp(-max(vPlace.y - 0.5, 0.0) * 0.16));
      gl_FragColor = vec4(inHaze(color, vPlace, length(cameraPosition - vPlace)), 1.0);
      #include <colorspace_fragment>
    }`,
};

const seaLooks = {
  name: "VenomSea",
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uGrain: { value: null }, uDeep: { value: new Color() }, uGlow: { value: new Color() }, uHaze: { value: new Color() }, uTime: { value: 0 }, uDay: { value: 0 }, uCount: { value: 0 }, uIslands: { value: [] as Vector4[] }, uTints: { value: [] as Color[] }, uFalls: { value: [] as Vector3[] } },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 vMirror;
    varying vec3 vPlace;
    void main() {
      vMirror = textureMatrix * vec4(position, 1.0);
      vPlace = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D uGrain;
    uniform vec3 uDeep;
    uniform vec3 uGlow;
    uniform vec3 uHaze;
    uniform vec4 uIslands[${seaLimits.islands}];
    uniform vec3 uTints[${seaLimits.islands}];
    uniform vec3 uFalls[2];
    uniform int uCount;
    uniform float uTime;
    uniform float uDay;
    varying vec4 vMirror;
    varying vec3 vPlace;
    ${hazeWords}
    void main() {
      vec2 at = vPlace.xz;
      vec2 wave = texture2D(uGrain, at * vec2(0.03, 0.11) + vec2(uTime * 0.012, uTime * 0.022)).rg - 0.502;
      wave += texture2D(uGrain, at * vec2(0.07, 0.32) - vec2(uTime * 0.018, uTime * -0.03)).rg - 0.502;
      wave += (texture2D(uGrain, at * vec2(0.24, 0.9) + vec2(uTime * 0.05, 0.0)).rg - 0.502) * 0.6;
      vec3 pool = vec3(0.0);
      for (int i = 0; i < ${seaLimits.islands}; i++) {
        if (i >= uCount) break;
        vec2 path = at - uIslands[i].xy;
        float far = length(path) - uIslands[i].z;
        float ring = sin(far * 6.5 - uTime * 2.1) * exp(-max(far, 0.0) * 0.55) * step(0.0, far);
        wave += path / max(length(path), 0.01) * ring * 0.22;
        pool += uTints[i] * (exp(-max(far, 0.0) * 1.5) * 0.5 + max(ring, 0.0) * 0.12);
      }
      float foam = 0.0;
      for (int i = 0; i < 2; i++) {
        vec2 path = (at - uFalls[i].xz - vec2(0.0, 1.0)) * vec2(0.62, 1.0);
        float far = length(path);
        wave += path / max(far, 0.01) * sin(far * 5.0 - uTime * 4.2) * exp(-far * 0.4) * 0.4;
        foam += exp(-far * 0.85) * (0.4 + 1.2 * texture2D(uGrain, at * 0.35 - vec2(0.0, uTime * 0.12)).b);
      }
      vec3 eye = normalize(cameraPosition - vPlace);
      float away = length(cameraPosition - vPlace);
      vec3 way = normalize(vec3(wave.x * 0.4, 1.0, wave.y * 0.4));
      vec2 bend = wave * vec2(0.026, 0.085) * clamp(26.0 / away, 0.35, 1.3);
      vec3 mirror = texture2D(tDiffuse, vMirror.xy / vMirror.w + bend).rgb;
      float graze = 0.3 + 0.7 * pow(1.0 - max(dot(way, eye), 0.0), 3.0);
      vec3 color = mix(uDeep, mirror, graze * mix(1.0, 0.72, uDay));
      float glint = pow(max(dot(way, normalize(vec3(0.05, 0.55, -1.0) + eye)), 0.0), 140.0);
      color += mix(uGlow, vec3(1.0), uDay) * glint * 0.35;
      color += pool * mix(1.0, 0.3, uDay);
      color = mix(color, mix(uGlow * 0.75 + 0.2, vec3(1.0), uDay), clamp(foam, 0.0, 0.85));
      gl_FragColor = vec4(inHaze(color, vPlace, away), 1.0);
      #include <colorspace_fragment>
    }`,
};

const fallLooks = {
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D uGrain;
    uniform vec3 uGlow;
    uniform float uTime;
    uniform float uDay;
    uniform float uShift;
    varying vec2 vUv;
    void main() {
      float drop = pow(1.0 - vUv.y, 0.72);
      vec2 at = vec2(vUv.x * 0.42 + uShift, -drop * 0.55);
      float thick = texture2D(uGrain, at * vec2(1.0, 0.55) + vec2(0.0, uTime * 0.2)).b;
      float thread = texture2D(uGrain, at * vec2(3.4, 0.5) + vec2(0.37, uTime * 0.34)).b;
      float mist = texture2D(uGrain, at * vec2(7.0, 1.6) + vec2(0.7, uTime * 0.52)).b;
      float body = smoothstep(0.24, 0.6, thick * 0.4 + thread * 0.36 + mist * 0.26);
      float wander = (texture2D(uGrain, vec2(vUv.x * 0.2 + uShift, drop * 0.7)).b - 0.5) * 0.4;
      float side = smoothstep(0.0, 0.2, vUv.x + wander) * smoothstep(0.0, 0.2, 1.0 - vUv.x + wander);
      vec3 color = mix(uGlow * 0.22, mix(uGlow, vec3(1.0), 0.66), body * body);
      color = mix(color, mix(vec3(0.6, 0.86, 0.8), vec3(1.0), body), uDay);
      gl_FragColor = vec4(color, side * (0.74 + 0.26 * body) * smoothstep(0.0, 0.04, 1.0 - vUv.y));
      #include <colorspace_fragment>
    }`,
};

function fallShape({ wide, high }: Fall): BufferGeometry {
  const shape = new PlaneGeometry(wide, 1, 10, 40);
  const places = shape.getAttribute("position") as BufferAttribute;
  for (let index = 0; index < places.count; index += 1) {
    const down = 0.5 - places.getY(index);
    const lip = Math.min(1, down / 0.07);
    places.setXYZ(index, places.getX(index) * (1 + down * 0.22), high * (1 - down) - (1 - lip) * 0.1, -1.6 * (1 - lip) ** 2 + down * 1.1 + Math.cos(places.getX(index) * 2.4) * 0.16);
  }
  return shape;
}

export class Ocean {
  readonly group = new Group();
  readonly #grain = grainTexture();
  readonly #halo: Texture;
  readonly #sea: Reflector;
  readonly #stone: ShaderMaterial;
  readonly #water: readonly ShaderMaterial[];
  readonly #mists: { readonly sprite: Sprite; readonly x: number; readonly y: number; readonly pace: number; readonly thin: number }[] = [];
  readonly #glow = new Color();
  readonly #haze = new Color();

  constructor(halo: Texture) {
    this.#halo = halo;
    const places = falls.map(({ at: [x, z], high }) => new Vector3(x, high, z));
    this.#stone = new ShaderMaterial({ ...rockLooks, uniforms: { uGrain: { value: this.#grain }, uStone: { value: new Color() }, uGlow: { value: this.#glow }, uSky: { value: new Color() }, uHaze: { value: this.#haze }, uFalls: { value: places }, uDay: { value: 0 }, uTime: { value: 0 } } });
    for (const rock of rocks) {
      const mesh = new Mesh(stone(rock), this.#stone);
      mesh.position.set(...rock.at);
      this.group.add(mesh);
    }
    this.#water = falls.map((fall, index) => {
      const skin = new ShaderMaterial({ ...fallLooks, transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uGrain: { value: this.#grain }, uGlow: { value: this.#glow }, uTime: { value: 0 }, uDay: { value: 0 }, uShift: { value: index * 0.41 } } });
      const mesh = new Mesh(fallShape(fall), skin);
      mesh.position.set(fall.at[0], 0, fall.at[1] + 1.4);
      this.group.add(mesh);
      return skin;
    });
    this.#sea = new Reflector(new PlaneGeometry(130, 90), { textureWidth: 1024, textureHeight: 640, clipBias: 0.002, multisample: 0, shader: seaLooks });
    this.#sea.rotation.x = -Math.PI / 2;
    this.#sea.position.z = -8;
    const { uniforms } = this.#seaSkin;
    Object.assign(uniforms, { uGrain: { value: this.#grain }, uGlow: { value: this.#glow }, uHaze: { value: this.#haze }, uFalls: { value: places }, uIslands: { value: Array.from({ length: seaLimits.islands }, () => new Vector4()) }, uTints: { value: Array.from({ length: seaLimits.islands }, () => new Color()) } });
    this.group.add(this.#sea);
    const roll = dice(23);
    for (const { at: [x, z] } of falls) {
      for (let index = 0; index < 9; index += 1) {
        this.#mist(x + (roll() - 0.5) * 6.5, 0.5 + roll() * 1.7, z + 2.4 + roll() * 2.4, 3.4 + roll() * 3.6, 0.16, roll);
      }
    }
    for (let index = 0; index < 12; index += 1) {
      this.#mist((roll() - 0.5) * 34, 0.4 + roll() * 0.9, -9.5 + roll() * 3, 6 + roll() * 6, 0.075, roll);
    }
  }

  get #seaSkin(): ShaderMaterial {
    return this.#sea.material as ShaderMaterial;
  }

  get mirror(): WebGLRenderTarget {
    return this.#sea.getRenderTarget();
  }

  show(light: boolean, islands: readonly Island[]): void {
    const day = light ? 1 : 0;
    this.#glow.set(light ? "#19b866" : "#1dff6e");
    this.#haze.set(light ? "#d9f1e4" : "#063a1d");
    this.#stone.uniforms["uStone"]?.value.set(light ? "#7f958b" : "#2b332f");
    this.#stone.uniforms["uSky"]?.value.set(light ? "#f4fffa" : "#6f8f80");
    const { uniforms } = this.#seaSkin;
    uniforms["uDeep"]?.value.set(light ? "#3f9d86" : "#010d07");
    for (const skin of [this.#stone, this.#seaSkin, ...this.#water]) {
      const { uDay } = skin.uniforms;
      if (uDay !== undefined) {
        uDay.value = day;
      }
    }
    const spots = uniforms["uIslands"]?.value as Vector4[];
    const tints = uniforms["uTints"]?.value as Color[];
    islands.slice(0, seaLimits.islands).forEach(({ x, z, wide, color }, index) => {
      spots[index]?.set(x, z, wide, 0);
      tints[index]?.set(color);
    });
    if (uniforms["uCount"] !== undefined) {
      uniforms["uCount"].value = Math.min(seaLimits.islands, islands.length);
    }
    for (const { sprite } of this.#mists) {
      sprite.material.color.set(light ? "#ffffff" : "#2fe27c");
      sprite.material.blending = light ? NormalBlending : AdditiveBlending;
    }
  }

  rest(level: number): void {
    const [wide, high] = mirrors[Math.min(level, mirrors.length - 1)] ?? mirrors[0];
    this.#sea.getRenderTarget().setSize(wide, high);
  }

  step(time: number): void {
    for (const skin of [this.#stone, this.#seaSkin, ...this.#water]) {
      const { uTime } = skin.uniforms;
      if (uTime !== undefined) {
        uTime.value = time;
      }
    }
    for (const { sprite, x, y, pace, thin } of this.#mists) {
      sprite.position.x = x + Math.sin(time * pace) * 0.9;
      sprite.position.y = y + Math.sin(time * pace * 1.7 + x) * 0.25;
      sprite.material.opacity = thin * (0.8 + 0.2 * Math.sin(time * pace * 2.3 + y));
    }
  }

  close(): void {
    this.group.traverse((item) => {
      if (item instanceof Mesh) {
        (item.geometry as BufferGeometry).dispose();
      }
    });
    this.#sea.dispose();
    this.#stone.dispose();
    this.#water.forEach((skin) => skin.dispose());
    this.#mists.forEach(({ sprite }) => sprite.material.dispose());
    this.#grain.dispose();
    this.group.removeFromParent();
  }

  #mist(x: number, y: number, z: number, size: number, thin: number, roll: () => number): void {
    const sprite = new Sprite(new SpriteMaterial({ map: this.#halo, transparent: true, depthWrite: false, opacity: thin }));
    sprite.position.set(x, y, z);
    sprite.scale.set(size * 1.5, size, 1);
    this.group.add(sprite);
    this.#mists.push({ sprite, x, y, pace: 0.1 + roll() * 0.2, thin });
  }
}

export function deck(wide: number, color: string, light: boolean): Group {
  const made = new Group();
  const metal = new MeshStandardMaterial({ color: light ? "#33443c" : "#0b110e", roughness: 0.32, metalness: 0.7, envMapIntensity: light ? 0.9 : 0.7 });
  const lamp = new MeshBasicMaterial({ color });
  const add = (shape: BufferGeometry, skin: MeshStandardMaterial | MeshBasicMaterial, y: number): Mesh => {
    const mesh = new Mesh(shape, skin);
    mesh.position.y = y;
    made.add(mesh);
    return mesh;
  };
  const flat = (radius: number, thick: number, y: number): void => void (add(new TorusGeometry(radius, thick, 8, 96), lamp, y).rotation.x = Math.PI / 2);
  add(new CylinderGeometry(wide * 1.66, wide * 1.76, 0.3, 72), metal, 0.1);
  add(new CylinderGeometry(wide * 1.48, wide * 1.54, 0.16, 72), metal, 0.33);
  add(new CylinderGeometry(wide * 1.18, wide * 1.24, 0.2, 72), metal, 0.5);
  flat(wide * 1.685, 0.016, 0.25);
  flat(wide * 1.27, 0.035, 0.42);
  for (let index = 0; index < 8; index += 1) {
    const arc = add(new CylinderGeometry(wide * 1.72, wide * 1.745, 0.09, 12, 1, true, (index / 8) * Math.PI * 2, 0.24), lamp, 0.12);
    arc.rotation.y = 0.12;
  }
  return made;
}

export function beam(wide: number, high: number, color: string, light: boolean): Mesh {
  const skin = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: light ? NormalBlending : AdditiveBlending,
    uniforms: { uTint: { value: new Color(color) }, uThick: { value: light ? 0.3 : 0.42 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform vec3 uTint; uniform float uThick; varying vec2 vUv; void main() { gl_FragColor = vec4(uTint, uThick * pow(1.0 - vUv.y, 2.2)); \n#include <colorspace_fragment>\n }",
  });
  const mesh = new Mesh(new CylinderGeometry(wide, wide, high, 64, 1, true), skin);
  mesh.position.y = high / 2;
  return mesh;
}
