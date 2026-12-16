export type HeadMode = "rest" | "listen" | "think" | "talk";

export const skullMap = { across: 256, up: 320, low: -1.75, high: 1.119 } as const;

type Spot = readonly [number, number, number];

export const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

function join(left: number, right: number, soft: number): number {
  const near = Math.max(soft - Math.abs(left - right), 0) / soft;
  return Math.min(left, right) - near * near * soft * 0.25;
}

function egg(x: number, y: number, z: number, wide: number, tall: number, deep: number): number {
  const reach = Math.hypot(x / wide, y / tall, z / deep);
  const slope = Math.hypot(x / wide ** 2, y / tall ** 2, z / deep ** 2);
  return slope === 0 ? -Math.min(wide, tall, deep) : (reach * (reach - 1)) / slope;
}

function rod(x: number, y: number, z: number, from: Spot, to: Spot, start: number, end: number): number {
  const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const [px, py, pz] = [x - from[0], y - from[1], z - from[2]];
  const along = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return Math.hypot(px - dx * along, py - dy * along, pz - dz * along) - mix(start, end, along);
}

function face(side: number, y: number, z: number): number {
  const x = Math.abs(side);
  let depth = egg(x, y - 0.4, z + 0.12, 0.72, 0.72, 0.88);
  depth = join(depth, egg(x, y + 0.16, z - 0.16, 0.56, 0.78, 0.6), 0.22);
  depth = join(depth, egg(x, y + 0.6, z - 0.26, 0.4, 0.34, 0.42), 0.2);
  depth = join(depth, egg(x, y + 0.86, z - 0.56, 0.17, 0.12, 0.14), 0.16);
  depth = join(depth, egg(x - 0.36, y + 0.1, z - 0.5, 0.17, 0.12, 0.17), 0.2);
  depth = join(depth, rod(x, y, z, [0, -0.6, -0.22], [0, -2.1, -0.36], 0.36, 0.42), 0.16);
  depth = join(depth, rod(x, y, z, [0.06, 0.2, 0.75], [0.42, 0.23, 0.56], 0.06, 0.05), 0.14);
  depth = -join(-depth, egg(x - 0.26, y - 0.05, z - 0.83, 0.2, 0.115, 0.2), 0.12);
  depth = join(depth, egg(x - 0.26, y - 0.04, z - 0.57, 0.145, 0.095, 0.115), 0.035);
  depth = join(depth, rod(x, y, z, [0, 0.14, 0.75], [0, -0.2, 0.9], 0.05, 0.07), 0.09);
  depth = join(depth, egg(x, y + 0.22, z - 0.91, 0.085, 0.07, 0.08), 0.05);
  depth = join(depth, egg(x - 0.09, y + 0.245, z - 0.83, 0.055, 0.05, 0.07), 0.04);
  depth = join(depth, egg(x, y + 0.445, z - 0.755, 0.19, 0.05, 0.1), 0.035);
  depth = join(depth, egg(x, y + 0.55, z - 0.745, 0.16, 0.06, 0.1), 0.035);
  return join(depth, egg(x - 0.7, y - 0.02, z + 0.12, 0.06, 0.19, 0.12), 0.05);
}

let carved: Float32Array | null = null;

export function skull(): Float32Array {
  if (carved !== null) {
    return carved;
  }
  const { across, up, low, high } = skullMap;
  const radii = new Float32Array(across * up);
  for (let row = 0; row < up; row += 1) {
    const y = mix(low, high, row / (up - 1));
    const back = y < -0.6 ? -0.2 * clamp((-0.6 - y) / 0.5, 0, 1) : 0;
    for (let column = 0; column <= across / 2; column += 1) {
      const turn = (column / across) * Math.PI * 2;
      const [sine, cosine] = [Math.sin(turn), Math.cos(turn)];
      let radius = 1.35;
      for (let step = 0; step < 60 && radius > 0; step += 1) {
        const left = face(radius * sine, y, radius * cosine + back);
        if (left < 0.0008) {
          break;
        }
        radius -= left * 0.8;
      }
      radii[row * across + column] = Math.max(radius, 0);
      radii[row * across + ((across - column) % across)] = Math.max(radius, 0);
    }
  }
  carved = radii;
  return radii;
}
