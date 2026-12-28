/**
 * Draws the blocks and lets the viewer walk a quarter of the way around them. The view is flat, with no vanishing
 * point, so at each end every letter's outline lands exactly where its text puts it. Between the ends the viewer also
 * climbs a little, and the floor plan comes into sight.
 */
import type { Block } from './floor.ts';
import { solid, STRIDE } from './solid.ts';

export type Color = readonly [number, number, number];

const LIGHT = ((l) => l.map((v) => v / Math.hypot(...l)))([0.55, 1.15, 0.62]);
const SHADOW = 2048;

const COMMON = `#version 300 es
precision highp float;
uniform mat4 view, sun; uniform vec3 at;
`;
const BLOCK_V = `${COMMON}
layout(location=0) in vec3 p; layout(location=1) in vec3 n; out vec3 normal, lit; out float height;
void main() { vec3 w = p + at; normal = n; height = p.y; vec4 s = sun * vec4(w + normalize(n) * .012, 1.); lit = s.xyz * .5 + .5; gl_Position = view * vec4(w, 1.); }`;
const PCF = `
uniform highp sampler2DShadow dark;
float sunlit(vec3 s, float soft) {
  if (s.x < 0. || s.x > 1. || s.y < 0. || s.y > 1.) return 1.;
  float sum = 0.; const float G = 2.399963;
  for (int i = 0; i < 14; i++) { float r = sqrt((float(i) + .5) / 14.) * soft, a = float(i) * G; sum += texture(dark, vec3(s.xy + r * vec2(cos(a), sin(a)), s.z - .0006)); }
  return sum / 14.;
}`;
const BLOCK_F = `${COMMON}
in vec3 normal, lit; in float height; out vec4 o; uniform vec3 ink, light; uniform float print; ${PCF}
void main() {
  vec3 n = normalize(normal); float facing = dot(n, light), sun_ = facing > 0. ? sunlit(lit, .0016) : 0.;
  // Upright faces hold the ink's own color; tops catch the light; undersides and shade go deeper.
  float up = max(n.y, 0.);
  vec3 c = ink * (.66 + .2 * (n.y * .5 + .5) + .36 * max(facing, 0.) * sun_);
  c = mix(c, mix(ink, vec3(1.), .42), up * up * (.35 + .65 * sun_) * .8);
  c *= mix(.8, 1., smoothstep(-.02, .28, height + up * .3));
  o = vec4(mix(c, ink * .9, print), 1.); // at either end, plain ink on a page
}`;
const FLOOR_V = `${COMMON}
out vec3 lit; out vec2 where; uniform float reach;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vec3 w = vec3(q.x * reach, 0., q.y * reach); where = q; lit = (sun * vec4(w, 1.)).xyz * .5 + .5; gl_Position = view * vec4(w, 1.); }`;
const FLOOR_F = `${COMMON}
in vec3 lit; in vec2 where; out vec4 o; uniform vec3 ground; uniform float seen; ${PCF}
void main() { float s = sunlit(lit, .0042); float edge = 1. - smoothstep(.55, 1., length(where)); o = vec4(ground * mix(1., .8, (1. - s) * seen * edge), 1.); }`;
const DEPTH_V = `${COMMON}
layout(location=0) in vec3 p; void main() { gl_Position = sun * vec4(p + at, 1.); }`;
const DEPTH_F = `#version 300 es
precision highp float; void main() {}`;

type Program = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const p = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(kind)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  const u: Program['u'] = {};
  for (const name of ['view', 'sun', 'at', 'ink', 'light', 'dark', 'reach', 'ground', 'seen', 'print']) u[name] = gl.getUniformLocation(p, name);
  return { p, u };
}

type Vec = readonly [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A flat view along `-toward`: `right` and `up` scaled to the edges of the picture, `deep` the depth it holds. */
function flat(right: Vec, up: Vec, toward: Vec, center: Vec, sx: number, sy: number, deep: number): Float32Array<ArrayBuffer> {
  const row = (v: Vec, s: number) => [v[0] * s, v[1] * s, v[2] * s, -dot(v, center) * s];
  const [a, b, c] = [row(right, sx), row(up, sy), row(toward, -1 / deep)];
  return new Float32Array([0, 1, 2, 3].flatMap((i) => [a[i]!, b[i]!, c[i]!, i === 3 ? 1 : 0]));
}

/** How far the viewer climbs on the way around: further where the picture is taller, to fill it with the floor. */
const climbFor = (shape: number) => Math.max(0.6, Math.min(0.95, 0.95 - (shape - 1) * 0.35));

export class Scene {
  readonly #gl: WebGL2RenderingContext;
  readonly #canvas: HTMLCanvasElement;
  #programs!: { block: Program; floor: Program; depth: Program };
  #meshes = new Map<string, { vao: WebGLVertexArrayObject; count: number }>();
  #none!: WebGLVertexArrayObject;
  #shadow!: { texture: WebGLTexture; frame: WebGLFramebuffer };
  #blocks: readonly Block[] = [];
  #inks: readonly Color[] = [];
  #sun: Float32Array<ArrayBuffer> = new Float32Array(16);
  #shadowDrawn = false;
  #dpr = 1;
  ground: Color = [0.9647, 0.9529, 0.9294];
  /** Room kept clear around the letters, in CSS pixels. */
  margin = 24;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This room needs WebGL 2.');
    this.#gl = gl;
    this.#canvas = canvas;
    this.make();
  }

  make(): void {
    const gl = this.#gl;
    this.#meshes.clear();
    this.#shadowDrawn = false;
    this.#programs = { block: program(gl, BLOCK_V, BLOCK_F), floor: program(gl, FLOOR_V, FLOOR_F), depth: program(gl, DEPTH_V, DEPTH_F) };
    this.#none = gl.createVertexArray();
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.#shadow = { texture, frame };
  }

  #mesh(letter: string) {
    const kept = this.#meshes.get(letter);
    if (kept) return kept;
    const gl = this.#gl;
    const data = solid(letter);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, STRIDE * 4, i * 12);
    }
    const mesh = { vao, count: data.length / STRIDE };
    this.#meshes.set(letter, mesh);
    return mesh;
  }

  size(dpr: number): void {
    this.#dpr = dpr;
    const [w, h] = [Math.round(this.#canvas.clientWidth * dpr), Math.round(this.#canvas.clientHeight * dpr)];
    if (this.#canvas.width !== w || this.#canvas.height !== h) {
      this.#canvas.width = w;
      this.#canvas.height = h;
    }
  }

  show(blocks: readonly Block[], inks: readonly Color[]): void {
    this.#blocks = blocks;
    this.#inks = inks;
    this.#shadowDrawn = false;
  }

  /** Draws from `turn` of the way around: 0 is the front, 1 the right. */
  draw(turn: number): void {
    const gl = this.#gl;
    if (!this.#shadowDrawn) this.#cast();
    const { width: W, height: H } = this.#canvas;
    const angle = (turn * Math.PI) / 2;
    const climb = climbFor(W / H) * Math.max(0, Math.sin(angle * 2)) ** 1.15;
    const [s, c, se, ce] = [Math.sin(angle), Math.cos(angle), Math.sin(climb), Math.cos(climb)];
    const toward: Vec = [s * ce, se, c * ce];
    const right: Vec = [c, 0, -s];
    const up = cross(toward, right);

    // The picture always just holds every block.
    const box = [Infinity, -Infinity, Infinity, -Infinity] as [number, number, number, number];
    for (const b of this.#blocks)
      for (const y of [0, 1])
        for (const i of [-1, 1])
          for (const j of [-1, 1]) {
            const p: Vec = [b.x + i * b.half, y, -b.back + j * b.half];
            const [u, v] = [dot(p, right), dot(p, up)];
            box[0] = Math.min(box[0], u);
            box[1] = Math.max(box[1], u);
            box[2] = Math.min(box[2], v);
            box[3] = Math.max(box[3], v);
          }
    if (!this.#blocks.length) box.splice(0, 4, -1, 1, 0, 1);
    const room = this.margin * this.#dpr * 2;
    const scale = Math.min((W - room) / (box[1] - box[0]), (H - room) / (box[3] - box[2]), H * 0.42);
    const [mu, mv] = [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2];
    const center: Vec = [right[0] * mu + up[0] * mv, right[1] * mu + up[1] * mv, right[2] * mu + up[2] * mv];
    const view = flat(right, up, toward, center, (2 * scale) / W, (2 * scale) / H, 90);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.clearColor(...this.ground, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#shadow.texture);

    const { floor, block } = this.#programs;
    if (climb > 0.002) {
      gl.useProgram(floor.p);
      gl.bindVertexArray(this.#none);
      gl.uniformMatrix4fv(floor.u['view']!, false, view);
      gl.uniformMatrix4fv(floor.u['sun']!, false, this.#sun);
      gl.uniform1i(floor.u['dark']!, 0);
      gl.uniform1f(floor.u['reach']!, this.#reach * 1.6);
      gl.uniform1f(floor.u['seen']!, Math.min(1, climb * 5));
      gl.uniform3fv(floor.u['ground']!, this.ground as unknown as number[]);
      gl.disable(gl.CULL_FACE);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.useProgram(block.p);
    gl.enable(gl.CULL_FACE);
    gl.uniformMatrix4fv(block.u['view']!, false, view);
    gl.uniformMatrix4fv(block.u['sun']!, false, this.#sun);
    gl.uniform3fv(block.u['light']!, LIGHT);
    gl.uniform1i(block.u['dark']!, 0);
    gl.uniform1f(block.u['print']!, Math.max(0, 1 - climb / 0.3) ** 1.5);
    this.#each((b, i) => {
      gl.uniform3f(block.u['at']!, b.x, 0, -b.back);
      gl.uniform3fv(block.u['ink']!, this.#inks[i] as unknown as number[]);
    });
  }

  get #reach(): number {
    return Math.max(2, ...this.#blocks.map((b) => Math.hypot(Math.abs(b.x) + b.half, Math.abs(b.back) + b.half))) + 0.6;
  }

  #each(set: (block: Block, i: number) => void): void {
    this.#blocks.forEach((b, i) => {
      const { vao, count } = this.#mesh(b.letter);
      set(b, i);
      this.#gl.bindVertexArray(vao);
      this.#gl.drawArrays(this.#gl.TRIANGLES, 0, count);
    });
  }

  /** The sun does not move, so its shadows are worked out once for each arrangement. */
  #cast(): void {
    const gl = this.#gl;
    const reach = this.#reach;
    const toward = LIGHT as unknown as Vec;
    const flatRight = cross([0, 1, 0], toward);
    const l = Math.hypot(...flatRight);
    const right: Vec = [flatRight[0] / l, flatRight[1] / l, flatRight[2] / l];
    this.#sun = flat(right, cross(toward, right), toward, [0, 0.4, 0], 1 / reach, 1 / reach, reach * 1.6);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#shadow.frame);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    const { depth } = this.#programs;
    gl.useProgram(depth.p);
    gl.uniformMatrix4fv(depth.u['sun']!, false, this.#sun);
    this.#each((b) => gl.uniform3f(depth.u['at']!, b.x, 0, -b.back));
    this.#shadowDrawn = true;
  }
}
