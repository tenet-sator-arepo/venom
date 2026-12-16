import { skullMap } from "./skull.ts";

const shape = `
uniform sampler2D radii;
uniform mat4 view;
uniform float time, voice, talk, think, calm;
const float LOW = ${skullMap.low.toFixed(3)}, HIGH = ${skullMap.high.toFixed(3)}, TAU = 6.2831853;
float radiusAt(float turn, float y) {
  vec2 p = vec2(fract(turn / TAU) * ${skullMap.across}.0, clamp((y - LOW) / (HIGH - LOW), 0.0, 1.0) * ${skullMap.up - 1}.0);
  ivec2 a = ivec2(floor(p)); vec2 f = fract(p);
  int x0 = a.x % ${skullMap.across}, x1 = (a.x + 1) % ${skullMap.across}, y1 = min(a.y + 1, ${skullMap.up - 1});
  return mix(mix(texelFetch(radii, ivec2(x0, a.y), 0).r, texelFetch(radii, ivec2(x1, a.y), 0).r, f.x), mix(texelFetch(radii, ivec2(x0, y1), 0).r, texelFetch(radii, ivec2(x1, y1), 0).r, f.x), f.y);
}
vec3 bodyAt(float turn, float y) {
  float r = radiusAt(turn, y);
  float back = y < -0.6 ? -0.2 * clamp((-0.6 - y) / 0.5, 0.0, 1.0) : 0.0;
  vec3 p = vec3(r * sin(turn), y, r * cos(turn) + back);
  float front = smoothstep(0.1, 0.75, p.z);
  float jaw = smoothstep(-0.485, -0.53, y) * smoothstep(-1.25, -0.8, y) * front;
  p.y -= jaw * voice * talk * 0.1;
  float far = length(vec2(p.x, p.y + 0.5));
  float shake = sin(far * 30.0 - time * 34.0) * 0.6 + sin(turn * 46.0 + y * 21.0 + time * 51.0) * 0.4;
  p += normalize(vec3(p.x, 0.0, p.z) + 1e-4) * shake * voice * talk * 0.034 * exp(-far * 0.9);
  return p;
}`;

export const bodyVertex = `#version 300 es
precision highp float;
in vec2 spot;
out vec3 normal; out vec3 place; out float height;
${shape}
void main() {
  vec3 p = bodyAt(spot.x, spot.y);
  vec3 a = bodyAt(spot.x + 0.03, spot.y) - bodyAt(spot.x - 0.03, spot.y);
  vec3 b = bodyAt(spot.x, spot.y + 0.012) - bodyAt(spot.x, spot.y - 0.012);
  normal = mat3(view) * normalize(cross(a, b));
  height = spot.y;
  gl_Position = view * vec4(p, 1.0);
  place = p;
}`;

export const bodyPixel = `#version 300 es
precision highp float;
in vec3 normal; in vec3 place; in float height;
uniform float light, time, think, listen, calm, dim;
out vec4 color;
void main() {
  vec3 n = normalize(normal); n.z = -n.z;
  float edge = pow(1.0 - clamp(n.z, 0.0, 1.0), 2.6);
  float key = clamp(dot(n, normalize(vec3(-0.5, 0.75, 0.55))), 0.0, 1.0);
  float shine = pow(clamp(dot(reflect(vec3(0.0, 0.0, -1.0), n), normalize(vec3(-0.45, 0.6, 0.66))), 0.0, 1.0), 26.0);
  vec3 dark = vec3(0.006, 0.020, 0.012) + key * vec3(0.014, 0.075, 0.036) + shine * vec3(0.30, 0.55, 0.40) + edge * vec3(0.07, 0.82, 0.32);
  vec3 pale = mix(vec3(0.52, 0.66, 0.57), vec3(0.98, 1.0, 0.985), 0.25 + key * 0.75) + shine * 0.25 - edge * vec3(0.50, 0.12, 0.36);
  vec2 lid = vec2(abs(place.x) - 0.262, place.y - 0.034 + 0.9 * pow(abs(place.x) - 0.262, 2.0));
  float open = step(0.3, place.z) * calm * (0.8 + listen * 0.5);
  float iris = exp(-pow(lid.x / 0.085, 4.0)) * exp(-pow(lid.y / (0.004 + 0.019 * calm), 2.0)) * open;
  float spill = exp(-dot(lid / vec2(0.15, 0.075), lid / vec2(0.15, 0.075))) * open;
  vec3 c = mix(dark + iris * vec3(0.80, 1.30, 0.92) + spill * vec3(0.03, 0.46, 0.18), mix(pale, vec3(0.0, 0.50, 0.19), clamp(iris, 0.0, 1.0)), light);
  float fade = smoothstep(-1.62, -1.02, height);
  color = vec4(c * fade, fade) * dim;
}`;

export const lineVertex = `#version 300 es
precision highp float;
in vec4 spot;
uniform vec2 pixels;
uniform float wide, listen, hold, level;
out float side; out float glow; out float tint;
${shape}
vec3 ringAt(float u, float which) {
  float turn = u * TAU;
  float size = 1.17 + which * 0.085 + level * listen * 0.07 * sin(turn * 3.0 + which + time * 5.0);
  vec3 p = vec3(cos(turn) * size, 0.0, sin(turn) * size);
  float tip = which < 0.5 ? 0.34 : which < 1.5 ? -0.46 : 0.10;
  float lean = which < 0.5 ? 0.30 : which < 1.5 ? 0.16 : -0.24;
  p.yz = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * p.yz;
  p.xy = mat2(cos(tip), sin(tip), -sin(tip), cos(tip)) * p.xy;
  return p + vec3(0.0, 0.08, 0.0);
}
vec3 stringAt(float u, float which) {
  float x = (u * 2.0 - 1.0) * 1.78;
  float off = which - 4.0;
  float pull = exp(-pow((abs(x) - 1.08) * 1.9, 2.0));
  float wave = sin(abs(x) * (13.0 + which * 1.7) - time * (21.0 + which * 2.3)) * 0.55 + sin(abs(x) * (27.0 - which) - time * 33.0 + which) * 0.45;
  return vec3(x, -0.5 + off * 0.017 + wave * pull * voice * 0.46 * (1.0 - abs(off) * 0.09), 0.12);
}
vec3 moonAt(float u) {
  float turn = u * TAU;
  vec3 p = vec3(cos(turn) * 1.30, 0.0, sin(turn) * 1.30);
  p.yz = mat2(cos(0.22), sin(0.22), -sin(0.22), cos(0.22)) * p.yz;
  p.xy = mat2(cos(-0.2), sin(-0.2), -sin(-0.2), cos(-0.2)) * p.xy;
  return p + vec3(0.0, 0.1, 0.0);
}
vec3 at(float u) {
  if (spot.w < 0.5) { vec3 p = bodyAt(u * TAU, spot.y); return p + normalize(vec3(p.x, 0.0, p.z) + 1e-4) * 0.006; }
  if (spot.w < 1.5) return ringAt(u, spot.y);
  if (spot.w < 2.5) return stringAt(u, spot.y);
  return moonAt(u);
}
void main() {
  float u = spot.x, stepped = 0.004;
  vec4 p = view * vec4(at(u), 1.0);
  vec4 a = view * vec4(at(u - stepped), 1.0), b = view * vec4(at(u + stepped), 1.0);
  vec2 along = (b.xy - a.xy) * pixels;
  along = length(along) < 1e-4 ? vec2(1.0, 0.0) : normalize(along);
  side = spot.z; tint = 0.0;
  float girth = wide;
  if (spot.w < 0.5) {
    vec3 q = at(u);
    float far = length(vec2(q.x, q.y + 0.5));
    glow = 0.42 * smoothstep(-1.68, -1.0, spot.y);
    glow += think * 1.1 * pow(max(0.0, sin(spot.y * 2.6 - time * 4.2)), 14.0);
    glow += talk * voice * 1.1 * exp(-far * 2.0) * step(0.0, q.z);
    glow += listen * level * 0.45 * exp(-abs(abs(q.x) - 0.72) * 6.0) * exp(-abs(q.y) * 3.0);
    vec2 eye = vec2(abs(q.x) - 0.26, q.y - 0.035) / vec2(0.13, 0.034);
    glow += 1.5 * calm * exp(-dot(eye, eye)) * step(0.3, q.z);
  } else if (spot.w < 1.5) {
    float way = spot.y == 1.0 ? -1.0 : 1.0;
    float run = fract(way * u - time * (0.34 + spot.y * 0.09) + spot.y * 0.31);
    glow = listen * (0.26 + 1.7 * pow(run, 5.0) + 0.8 * pow(fract(run + 0.5), 9.0));
    girth *= 1.25 + pow(run, 6.0) * 1.9;
  } else if (spot.w < 2.5) {
    float x = abs(u * 2.0 - 1.0);
    glow = talk * (0.22 + voice * 0.8) * smoothstep(1.0, 0.72, x) * smoothstep(0.20, 0.34, x) * (1.0 - abs(spot.y - 4.0) * 0.15);
  } else {
    float run = fract(u - time * 0.11 + 0.03);
    float d = min(abs(run - 0.5), 0.5);
    tint = 1.0;
    glow = hold * (0.42 + (run < 0.5 ? 0.9 * pow(run * 2.0, 7.0) : 0.0) + 5.0 * smoothstep(0.012, 0.0, d));
    girth *= 1.25 + 7.5 * smoothstep(0.016, 0.004, d);
  }
  p.xy += vec2(-along.y, along.x) * spot.z * girth / pixels * p.w;
  p.z -= 0.004 * p.w;
  gl_Position = p;
}`;

export const linePixel = `#version 300 es
precision highp float;
in float side; in float glow; in float tint;
uniform float light, dim;
out vec4 color;
void main() {
  float d = abs(side);
  float core = smoothstep(0.34, 0.12, d);
  float halo = exp(-d * d * 5.0) - 0.0067;
  vec3 near = mix(vec3(0.72, 1.0, 0.82), vec3(1.0, 0.93, 0.70), tint);
  vec3 far = mix(vec3(0.10, 0.95, 0.38), vec3(1.0, 0.66, 0.08), tint);
  if (light > 0.5) { near = mix(vec3(0.02, 0.60, 0.22), vec3(0.93, 0.58, 0.0), tint); far = mix(vec3(0.07, 0.78, 0.32), vec3(1.0, 0.72, 0.12), tint); }
  float strength = clamp(glow, 0.0, 1.8);
  vec3 c = near * core * strength + far * halo * strength * 0.5;
  float a = clamp((core + halo * 0.42) * strength, 0.0, 1.0);
  color = light > 0.5 ? vec4(mix(far, near, core) * a, a) * dim : vec4(c, a * 0.55) * dim;
}`;
