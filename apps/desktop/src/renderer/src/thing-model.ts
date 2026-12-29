import { CylinderGeometry, ExtrudeGeometry, Group, Shape, SphereGeometry, TorusGeometry, type BufferGeometry, type Material, type Mesh } from "three";
import { block, enamel, solid } from "./box-model.ts";
import type { Thing, ThingLook } from "./howto-view.ts";

interface Skins {
  readonly body: Material;
  readonly trim: Material;
  readonly dark: Material;
}

type Place = readonly [number, number, number];

const slab = (points: readonly (readonly [number, number])[], deep: number): BufferGeometry => {
  const shape = new Shape();
  points.forEach(([x, y], index) => (index === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  return new ExtrudeGeometry(shape, { depth: deep, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 4 }).translate(0, 0, -deep / 2);
};

const turned = (mesh: Mesh, x: number, y: number, z: number): Mesh => {
  mesh.rotation.set(x, y, z);
  return mesh;
};

const grid = (across: number, down: number, make: (column: number, row: number) => Mesh): Mesh[] => Array.from({ length: across * down }, (_, index) => make(index % across, Math.floor(index / across)));

const bar = (long: number, thick: number, deep: number, skin: Material, [x, y, z]: Place, tilt: number): Mesh => turned(block(long, thick, deep, Math.min(thick, deep) * 0.35, skin, x, y, z), 0, 0, tilt);

const builders: Record<Thing, (skins: Skins) => readonly Mesh[]> = {
  globe: ({ body, trim }) => [
    solid(new SphereGeometry(0.94, 48, 32), body),
    turned(solid(new TorusGeometry(0.95, 0.055, 12, 64), trim), Math.PI / 2, 0, 0),
    solid(new TorusGeometry(0.95, 0.055, 12, 64), trim),
    turned(solid(new TorusGeometry(0.95, 0.055, 12, 64), trim), 0, Math.PI / 2, 0),
    turned(solid(new TorusGeometry(0.78, 0.05, 12, 64), trim, 0, 0.53), Math.PI / 2, 0, 0),
    turned(solid(new TorusGeometry(0.78, 0.05, 12, 64), trim, 0, -0.53), Math.PI / 2, 0, 0),
  ],
  terminal: ({ body, trim, dark }) => [block(2.2, 1.7, 0.5, 0.16, body), block(1.9, 1.4, 0.1, 0.05, dark, 0, 0, 0.24), bar(0.52, 0.17, 0.16, trim, [-0.46, 0.2, 0.34], -0.72), bar(0.52, 0.17, 0.16, trim, [-0.46, -0.12, 0.34], 0.72), bar(0.7, 0.17, 0.16, trim, [0.36, -0.3, 0.34], 0)],
  page: ({ body, trim }) => [
    solid(slab([[-0.75, -1], [0.75, -1], [0.75, 0.52], [0.27, 1], [-0.75, 1]], 0.34), body),
    solid(slab([[0.27, 0.52], [0.72, 0.52], [0.27, 0.97]], 0.42), trim),
    ...[0.3, 0, -0.3, -0.6].map((y, index) => block(index === 3 ? 0.62 : 1.06, 0.12, 0.1, 0.04, trim, index === 3 ? -0.22 : 0, y, 0.24)),
  ],
  folder: ({ body, trim, dark }) => [block(0.95, 0.4, 0.34, 0.1, body, -0.56, 0.66, -0.16), block(2.1, 1.4, 0.34, 0.12, body, 0, -0.06, -0.16), block(1.8, 1.24, 0.12, 0.04, trim, 0, 0.08, 0.08), turned(block(2.1, 1.16, 0.2, 0.09, body, 0, -0.24, 0.32), 0.16, 0, 0), block(0.5, 0.12, 0.08, 0.03, dark, 0.6, -0.5, 0.47)],
  mail: ({ body, trim }) => [block(2.2, 1.5, 0.46, 0.13, body), bar(1.3, 0.13, 0.14, trim, [-0.52, 0.24, 0.27], -0.6), bar(1.3, 0.13, 0.14, trim, [0.52, 0.24, 0.27], 0.6), bar(0.72, 0.1, 0.1, trim, [-0.7, -0.4, 0.25], 0.62), bar(0.72, 0.1, 0.1, trim, [0.7, -0.4, 0.25], -0.62)],
  sheet: ({ body, trim, dark }) => [block(2, 1.9, 0.4, 0.14, body), ...grid(3, 4, (column, row) => block(0.5, 0.33, 0.14, 0.05, row === 0 || (column + row) % 3 === 1 ? trim : dark, -0.58 + column * 0.58, 0.6 - row * 0.41, 0.22))],
  calendar: ({ body, trim, dark }) => [
    block(2, 1.8, 0.44, 0.15, trim, 0, -0.06, 0),
    block(2.02, 0.52, 0.5, 0.14, body, 0, 0.62, 0),
    ...[-0.5, 0.5].map((x) => solid(new CylinderGeometry(0.09, 0.09, 0.44, 20), dark, x, 0.94, 0)),
    ...grid(4, 3, (column, row) => block(0.3, 0.24, 0.12, 0.05, column === 2 && row === 1 ? body : dark, -0.63 + column * 0.42, 0.16 - row * 0.36, 0.24)),
  ],
  bin: ({ body, trim, dark }) => [
    solid(new CylinderGeometry(0.78, 0.6, 1.42, 40), body, 0, -0.24),
    ...Array.from({ length: 10 }, (_, index) => {
      const turn = (index / 10) * Math.PI * 2;
      const rib = block(0.09, 1.1, 0.09, 0.03, trim, Math.sin(turn) * 0.7, -0.24, Math.cos(turn) * 0.7);
      return turned(rib, Math.cos(turn) * 0.125, 0, -Math.sin(turn) * 0.125);
    }),
    solid(new CylinderGeometry(0.92, 0.92, 0.17, 40), trim, 0, 0.58),
    turned(solid(new TorusGeometry(0.27, 0.075, 12, 32, Math.PI), dark, 0, 0.66), 0, 0, 0),
  ],
  download: ({ body, trim }) => [solid(slab([[-0.26, 1], [0.26, 1], [0.26, 0.24], [0.68, 0.24], [0, -0.5], [-0.68, 0.24], [-0.26, 0.24]], 0.46), body), block(2, 0.3, 0.62, 0.1, trim, 0, -0.86, 0), block(0.3, 0.62, 0.62, 0.1, trim, -0.86, -0.66, 0), block(0.3, 0.62, 0.62, 0.1, trim, 0.86, -0.66, 0)],
  music: ({ body, trim }) => [
    ...[-0.62, 0.62].flatMap((x) => {
      const head = turned(solid(new SphereGeometry(0.4, 32, 24), body, x - 0.24, -0.64 + (x > 0 ? 0.18 : 0), 0), 0, 0, 0.4);
      head.scale.set(1.12, 0.8, 0.9);
      return [head, block(0.17, 1.44, 0.22, 0.06, body, x + 0.1, 0.12 + (x > 0 ? 0.18 : 0), 0)];
    }),
    turned(block(1.44, 0.4, 0.3, 0.1, trim, 0.1, 0.8, 0), 0, 0, 0.15),
  ],
  picture: ({ body, trim, dark }) => [block(2.2, 1.7, 0.42, 0.14, body), block(1.84, 1.34, 0.1, 0.04, dark, 0, 0, 0.2), solid(slab([[-0.82, -0.58], [-0.26, 0.24], [0.08, -0.2], [0.34, 0.1], [0.82, -0.58]], 0.14), trim, 0, 0, 0.32), solid(new SphereGeometry(0.17, 24, 16), body, 0.5, 0.36, 0.32)],
  video: ({ body, trim }) => [block(2.2, 1.6, 0.5, 0.36, body), solid(slab([[-0.36, 0.46], [-0.36, -0.46], [0.5, 0]], 0.16), trim, 0, 0, 0.32)],
  calculator: ({ body, trim, dark }) => [block(1.5, 2.1, 0.46, 0.16, body), block(1.18, 0.46, 0.12, 0.05, dark, 0, 0.7, 0.24), ...grid(3, 4, (column, row) => block(0.32, 0.25, 0.18, 0.06, column === 2 ? trim : dark, -0.41 + column * 0.41, 0.24 - row * 0.34, 0.26))],
  key: ({ body, trim }) => [solid(new TorusGeometry(0.46, 0.18, 20, 48), body, -0.56), block(1.36, 0.27, 0.3, 0.09, body, 0.42), block(0.2, 0.44, 0.28, 0.06, trim, 0.62, -0.26), block(0.2, 0.36, 0.28, 0.06, trim, 0.96, -0.22), solid(new SphereGeometry(0.14, 20, 16), trim, -0.56)],
  chat: ({ body, trim }) => [block(2.1, 1.4, 0.5, 0.3, body, 0, 0.18), solid(slab([[-0.62, -0.4], [0, -0.4], [-0.66, -0.96]], 0.36), body), ...[-0.5, 0, 0.5].map((x) => solid(new SphereGeometry(0.16, 24, 16), trim, x, 0.18, 0.28))],
  bag: ({ body, trim }) => [solid(slab([[-0.84, -0.96], [0.84, -0.96], [0.72, 0.44], [-0.72, 0.44]], 0.66), body), solid(new TorusGeometry(0.4, 0.075, 14, 36, Math.PI), trim, 0, 0.46, 0.2), block(0.7, 0.14, 0.08, 0.03, trim, 0, -0.34, 0.4)],
  code: ({ body, trim }) => [bar(0.96, 0.27, 0.42, body, [-0.72, 0.28, 0], 0.76), bar(0.96, 0.27, 0.42, body, [-0.72, -0.28, 0], -0.76), bar(0.96, 0.27, 0.42, body, [0.72, 0.28, 0], -0.76), bar(0.96, 0.27, 0.42, body, [0.72, -0.28, 0], 0.76), bar(1.7, 0.22, 0.34, trim, [0, 0, 0], 1.25)],
  server: ({ body, trim, dark }) => [0.66, 0, -0.66].flatMap((y, index) => [block(2, 0.56, 1.1, 0.12, body, 0, y), block(1.1, 0.13, 0.08, 0.03, dark, -0.28, y, 0.55), ...[0.52, 0.76].map((x, lamp) => solid(new SphereGeometry(0.085, 16, 12), (index + lamp) % 2 === 0 ? trim : dark, x, y, 0.56))]),
  phone: ({ body, trim, dark }) => [block(1.14, 2.1, 0.3, 0.13, body), block(0.98, 1.72, 0.08, 0.03, dark, 0, 0.04, 0.14), ...grid(2, 2, (column, row) => block(0.32, 0.32, 0.1, 0.045, trim, -0.21 + column * 0.42, 0.5 - row * 0.42, 0.2)), block(0.4, 0.07, 0.06, 0.02, trim, 0, -0.68, 0.18)],
  lens: ({ body, trim, dark }) => [solid(new TorusGeometry(0.62, 0.17, 20, 56), body, -0.2, 0.22), turned(solid(new CylinderGeometry(0.56, 0.56, 0.1, 48), dark, -0.2, 0.22), Math.PI / 2, 0, 0), bar(0.96, 0.32, 0.32, trim, [0.6, -0.6, 0], -0.78)],
  keyboard: ({ body, trim, dark }) => [block(2.3, 1.3, 0.4, 0.14, body), ...grid(5, 2, (column, row) => block(0.32, 0.27, 0.2, 0.06, column === 4 && row === 1 ? trim : dark, -0.8 + column * 0.4, 0.34 - row * 0.36, 0.22)), block(1.2, 0.24, 0.2, 0.06, trim, 0, -0.38, 0.22)],
  cursor: ({ body, trim }) => [solid(slab([[-0.66, 1], [-0.66, -0.7], [-0.24, -0.34], [0.06, -1.02], [0.4, -0.87], [0.11, -0.2], [0.66, -0.16]], 0.44), body), solid(slab([[-0.46, 0.5], [-0.46, -0.22], [-0.1, 0.12]], 0.5), trim)],
};

export function thingModel({ thing, body, trim }: ThingLook): Group {
  const made = new Group();
  const gloss = { metalness: 0.12, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.08 };
  made.add(...builders[thing]({ body: enamel(body, gloss), trim: enamel(trim, gloss), dark: enamel("#12151b", { metalness: 0.4, roughness: 0.3 }) }));
  return made;
}
