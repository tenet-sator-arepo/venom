import { bodyPixel, bodyVertex, linePixel, lineVertex } from "./shaders.ts";
import { clamp, mix, skull, skullMap, type HeadMode } from "./skull.ts";

type Uniform = number | Float32Array | readonly [number, number];

interface Paint {
  use(values: Readonly<Record<string, Uniform>>): void;
}

interface Drawing {
  readonly body: Paint;
  readonly lines: Paint;
  readonly drawBody: () => void;
  readonly drawLines: () => void;
}

const ribbons = { head: 0, ring: 1, wave: 2, job: 3 } as const;

function paintWith(gl: WebGL2RenderingContext, vertex: string, pixel: string): Paint {
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, pixel]] as const) {
    const shader = gl.createShader(kind);
    if (shader === null) {
      throw new Error("The graphics card gave no room for VENOM's head.");
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "spot");
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true && !gl.isContextLost()) {
    throw new Error(gl.getProgramInfoLog(program) ?? "The graphics card refused to draw VENOM's head.");
  }
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    use(values) {
      gl.useProgram(program);
      for (const [name, value] of Object.entries(values)) {
        if (!places.has(name)) {
          places.set(name, gl.getUniformLocation(program, name));
        }
        const place = places.get(name) ?? null;
        if (typeof value === "number") {
          gl.uniform1f(place, value);
        } else if (value instanceof Float32Array) {
          gl.uniformMatrix4fv(place, false, value);
        } else {
          gl.uniform2f(place, value[0], value[1]);
        }
      }
    },
  };
}

function sheet(gl: WebGL2RenderingContext, size: number, points: readonly number[], corners: readonly number[]): () => void {
  const array = gl.createVertexArray();
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(corners), gl.STATIC_DRAW);
  return () => {
    gl.bindVertexArray(array);
    gl.drawElements(gl.TRIANGLES, corners.length, gl.UNSIGNED_INT, 0);
  };
}

function bodySheet(gl: WebGL2RenderingContext): () => void {
  const [wide, tall] = [160, 200];
  const points: number[] = [];
  const corners: number[] = [];
  for (let row = 0; row <= tall; row += 1) {
    for (let column = 0; column <= wide; column += 1) {
      points.push((column / wide) * Math.PI * 2, mix(skullMap.low, skullMap.high, row / tall));
      if (row < tall && column < wide) {
        const at = row * (wide + 1) + column;
        corners.push(at, at + 1, at + wide + 1, at + 1, at + wide + 2, at + wide + 1);
      }
    }
  }
  return sheet(gl, 2, points, corners);
}

function lineSheet(gl: WebGL2RenderingContext): () => void {
  const points: number[] = [];
  const corners: number[] = [];
  const ribbon = (key: number, kind: number, parts: number) => {
    const base = points.length / 4;
    for (let part = 0; part <= parts; part += 1) {
      points.push(part / parts, key, -1, kind, part / parts, key, 1, kind);
      if (part < parts) {
        const at = base + part * 2;
        corners.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
      }
    }
  };
  for (let line = 0; line < 58; line += 1) {
    ribbon(mix(-1.66, 1.1, line / 57), ribbons.head, 200);
  }
  for (let ring = 0; ring < 3; ring += 1) {
    ribbon(ring, ribbons.ring, 260);
  }
  for (let wave = 0; wave < 9; wave += 1) {
    ribbon(wave, ribbons.wave, 320);
  }
  ribbon(0, ribbons.job, 520);
  return sheet(gl, 4, points, corners);
}

function camera(yaw: number, pitch: number, ratio: number): Float32Array {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const [zoom, away, near, far, lift] = [2.95, 4.9, 2, 8, 0.2];
  const depth = (far + near) / (near - far);
  const column = (x: number, y: number, z: number) => [(x * zoom) / ratio, y * zoom, z * depth, -z];
  return new Float32Array([...column(cy, sp * sy, -cp * sy), ...column(0, cp, sp), ...column(sy, -sp * cy, cp * cy), 0, lift * zoom, -away * depth + (2 * far * near) / (near - far), away]);
}

export class HeadScene {
  mode: HeadMode = "rest";
  readonly #canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #loudness: () => number;
  readonly #calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  readonly #shown = { listen: 0, think: 0, talk: 0 };
  readonly #gaze = { x: 0, y: 0, toX: 0, toY: 0 };
  #drawing: Drawing;
  #frame = 0;
  #before = 0;
  #awake = false;
  #waiting: (() => void)[] = [];

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, loudness: () => number) {
    this.#canvas = canvas;
    this.#loudness = loudness;
    this.#gl = gl;
    this.#drawing = this.#build();
    canvas.addEventListener("webglcontextlost", this.#lost);
    canvas.addEventListener("webglcontextrestored", this.#restored);
  }

  static on(canvas: HTMLCanvasElement, loudness: () => number): HeadScene | null {
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
    return gl === null ? null : new HeadScene(canvas, gl, loudness);
  }

  look(x: number, y: number): void {
    this.#gaze.toX = clamp(x, -0.6, 0.6);
    this.#gaze.toY = clamp(y, -0.6, 0.6);
  }

  wake(): void {
    cancelAnimationFrame(this.#frame);
    this.#awake = true;
    this.#before = 0;
    this.#frame = requestAnimationFrame(this.#draw);
  }

  rest(): void {
    cancelAnimationFrame(this.#frame);
    this.#awake = false;
    this.#tell();
  }

  drawn(): Promise<void> {
    return this.#awake ? new Promise((resolve) => this.#waiting.push(resolve)) : Promise.resolve();
  }

  #tell(): void {
    for (const resolve of this.#waiting.splice(0)) {
      resolve();
    }
  }

  readonly #lost = (event: Event) => {
    event.preventDefault();
    cancelAnimationFrame(this.#frame);
  };

  readonly #restored = () => {
    this.#drawing = this.#build();
    if (this.#awake) {
      this.wake();
    }
  };

  #build(): Drawing {
    const gl = this.#gl;
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, skullMap.across, skullMap.up, 0, gl.RED, gl.FLOAT, skull());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return { body: paintWith(gl, bodyVertex, bodyPixel), lines: paintWith(gl, lineVertex, linePixel), drawBody: bodySheet(gl), drawLines: lineSheet(gl) };
  }

  #fit(): readonly [number, number] {
    const density = Math.min(window.devicePixelRatio, 2);
    const width = Math.max(1, Math.round(this.#canvas.clientWidth * density));
    const height = Math.max(1, Math.round(this.#canvas.clientHeight * density));
    if (this.#canvas.width !== width || this.#canvas.height !== height) {
      this.#canvas.width = width;
      this.#canvas.height = height;
    }
    return [width, height];
  }

  readonly #draw = (stamp: number) => {
    this.#frame = requestAnimationFrame(this.#draw);
    const now = stamp / 1000;
    const passed = now - this.#before;
    if (document.hidden || (this.mode === "rest" && passed < 0.03)) {
      return;
    }
    this.#before = now;
    const gl = this.#gl;
    const shown = this.#shown;
    const gaze = this.#gaze;
    const ease = 1 - Math.exp(-clamp(passed, 0, 0.05) * 7);
    for (const name of ["listen", "think", "talk"] as const) {
      shown[name] = mix(shown[name], this.mode === name ? 1 : 0, ease);
    }
    gaze.x = mix(gaze.x, gaze.toX, ease * 0.6);
    gaze.y = mix(gaze.y, gaze.toY, ease * 0.6);
    const time = now * (this.#calm ? 0.35 : 1);
    const voice = this.#loudness();
    const [width, height] = this.#fit();
    const yaw = -0.36 * Math.cos(time * 0.42) * (1 - shown.listen * 0.5) + gaze.x * 0.9;
    const pitch = 0.04 + Math.sin(time * 0.7) * 0.03 + gaze.y * 0.4 - shown.think * 0.09 + shown.talk * voice * 0.035;
    const calm = 1 - 0.95 * Math.max(0, Math.sin(time * 1.3 + Math.sin(time * 0.37) * 2)) ** 220;
    const light = document.documentElement.dataset["theme"] === "light" ? 1 : 0;
    const values = { view: camera(yaw, pitch, width / height), time, voice, calm, light, dim: 1, level: 0.3 + 0.7 * voice, ...shown, hold: 0, pixels: [width / 2, height / 2] as const, wide: clamp(height * 0.0078, 1.7, 9) };
    const { body, lines, drawBody, drawLines } = this.#drawing;
    gl.viewport(0, 0, width, height);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    body.use(values);
    drawBody();
    gl.depthMask(false);
    if (light === 0) {
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    lines.use(values);
    drawLines();
    this.#tell();
  };
}
