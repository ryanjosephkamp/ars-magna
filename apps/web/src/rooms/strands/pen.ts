/**
 * Draws the strands with a broad pen. A strand is a flat ribbon held at one angle, as a nib is, so it swells and thins
 * as it turns: dark where it writes a letter, and a wide pale band where it crosses to the next line. The bands
 * multiply, as printing inks do, so every crossing makes a color of its own.
 *
 * One instance is one strand on its way through one line. The curves are worked out on the graphics chip from a table
 * of the alphabet, at the screen's own pixels.
 */
import { alphabet, H, SAMPLES } from './letters.ts';
import { DOWN, FLOATS } from './weave.ts';

const VERTEX = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D letters; uniform vec2 view; uniform float scroll; uniform vec2 nib; uniform float band;
const int DOWN = ${DOWN}; const int SAMPLES = ${SAMPLES}; const float H = ${H.toFixed(3)};
layout(location=0) in vec4 a0; // x above, baseline above, size above, x here
layout(location=1) in vec4 a1; // baseline here, size here, letter, sway
layout(location=2) in vec4 a2; // color, presence
layout(location=3) in vec4 a3; // drawn from, drawn to, seed, light
layout(location=4) in vec4 a4; // where a strand with no line above starts: x, y, -, whether it does
flat out vec3 ink; out float dark, edge; flat out float light;
void main() {
  const float LAST = float(DOWN + SAMPLES - 1);
  int i = clamp(gl_VertexID >> 1, int(floor(a3.x * LAST)), int(ceil(min(a3.y, 1.) * LAST)));
  float s = (gl_VertexID & 1) == 0 ? -1. : 1.;
  int g = int(a1.z + .5); vec2 p, n; float wide, thin;
  vec4 end = texelFetch(letters, ivec2(SAMPLES - 1, g * 2), 0), start = texelFetch(letters, ivec2(0, g * 2), 0);
  if (i < DOWN) {
    float t = float(i) / float(DOWN), q = 1. - t;
    vec2 A = a4.w > .5 ? a4.xy : a0.xy + end.xy * a0.z, B = vec2(a0.w, a1.x) + start.xy * a1.y;
    vec2 h = vec2(0., max(B.y - A.y, 1.) * .58), P1 = A + h, P2 = B - h;
    p = q*q*q*A + 3.*q*q*t*P1 + 3.*q*t*t*P2 + t*t*t*B;
    vec2 d = 3.*q*q*(P1-A) + 6.*q*t*(P2-P1) + 3.*t*t*(B-P2);
    p.x += a1.w * sin(3.14159 * t); d.x += a1.w * 3.14159 * cos(3.14159 * t);
    d = normalize(d + vec2(0., 1e-4)); n = vec2(-d.y, d.x);
    float swell = smoothstep(0., .3, a4.w > .5 ? 1. : t) * smoothstep(0., .3, q);
    wide = a1.y * mix(.06, band * (.8 + .4 * a3.z), swell); thin = a1.y * .018; dark = 0.;
  } else {
    int j = i - DOWN; vec4 q = texelFetch(letters, ivec2(j, g * 2), 0); float w = texelFetch(letters, ivec2(j, g * 2 + 1), 0).x;
    p = vec2(a0.w, a1.x) + q.xy * a1.y; n = q.zw; float on = smoothstep(H, 1., w);
    wide = a1.y * mix(.06, .235 * max(1., w), on); thin = a1.y * mix(.018, .05, on); dark = smoothstep(H, .75, w);
  }
  vec2 off = nib * wide * .5; if (dot(off, n) < 0.) off = -off;
  p += (off + n * thin * .5) * s; p.y -= scroll;
  ink = a2.rgb; light = a3.w; edge = s;
  gl_Position = vec4(p / view * 2. - 1., 0., 1.); gl_Position.y *= -1.;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
flat in vec3 ink; in float dark, edge; flat in float light; out vec4 o; uniform vec3 ground; uniform float pale;
void main() {
  // The band is the ink let down with water, a little stronger along its edges, where water carries it.
  float strength = pale * (1. + .22 * smoothstep(.62, 1., abs(edge)));
  strength = light > 0. ? mix(strength, min(1., strength * 1.55), light) : strength * (1. + light * .72);
  float written = light < 0. ? 1. + light * .74 : 1.;
  vec3 band = mix(vec3(1.), ink, strength);
  o = vec4(mix(band, mix(ground, ink * .82, written), dark), 1.);
}`;

function compile(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return program;
}

export class Pen {
  readonly #gl: WebGL2RenderingContext;
  readonly #canvas: HTMLCanvasElement;
  #at: Record<string, WebGLUniformLocation | null> = {};
  #program!: WebGLProgram;
  #buffer!: WebGLBuffer;
  #room = 0;
  #view: [number, number] = [1, 1];
  ground: [number, number, number] = [0.9804, 0.9804, 0.9804];
  band = 0.62;
  pale = 0.3;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This room needs WebGL 2.');
    this.#gl = gl;
    this.#canvas = canvas;
    this.make();
  }

  /** Builds everything the drawing needs; again after a context is lost and restored. */
  make(): void {
    const gl = this.#gl;
    this.#room = 0;
    this.#program = compile(gl);
    for (const name of ['letters', 'view', 'scroll', 'nib', 'band', 'ground', 'pale']) this.#at[name] = gl.getUniformLocation(this.#program, name);
    const table = new Float32Array(SAMPLES * 4 * alphabet.length * 2);
    alphabet.forEach((letter, k) =>
      letter.points.forEach(([x, y, nx, ny, w], i) => {
        table.set([x, y, nx, ny], (k * 2 * SAMPLES + i) * 4);
        table.set([w], ((k * 2 + 1) * SAMPLES + i) * 4);
      }),
    );
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, SAMPLES, alphabet.length * 2);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SAMPLES, alphabet.length * 2, gl.RGBA, gl.FLOAT, table);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    gl.bindVertexArray(gl.createVertexArray());
    this.#buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    for (let i = 0; i < 5; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
  }

  /** The canvas's size in CSS pixels, and how many real ones each is. */
  size(w: number, h: number, dpr: number): void {
    this.#view = [w, h];
    const [W, Hh] = [Math.round(w * dpr), Math.round(h * dpr)];
    if (this.#canvas.width !== W || this.#canvas.height !== Hh) {
      this.#canvas.width = W;
      this.#canvas.height = Hh;
    }
  }

  draw(data: Float32Array, count: number, scroll: number): void {
    const gl = this.#gl;
    gl.viewport(0, 0, this.#canvas.width, this.#canvas.height);
    gl.clearColor(...this.ground, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!count) return;
    const bytes = count * FLOATS * 4;
    if (bytes > this.#room) {
      this.#room = Math.ceil(bytes * 1.5);
      gl.bufferData(gl.ARRAY_BUFFER, this.#room, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * FLOATS);
    gl.useProgram(this.#program);
    const at = this.#at;
    gl.uniform1i(at['letters']!, 0);
    gl.uniform2fv(at['view']!, this.#view);
    gl.uniform1f(at['scroll']!, scroll);
    gl.uniform2f(at['nib']!, Math.cos(0.56), -Math.sin(0.56));
    gl.uniform1f(at['band']!, this.band);
    gl.uniform1f(at['pale']!, this.pale);
    gl.uniform3fv(at['ground']!, this.ground);
    gl.enable(gl.BLEND);
    // The bands first, each multiplied into the ones before it.
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, DOWN * 2 + 2, count);
    // Then the writing, kept as dark as its darkest pass: a pen that doubles back over a stem leaves it one color.
    gl.blendEquation(gl.MIN);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, DOWN * 2, SAMPLES * 2, count);
  }
}

const channel = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;

/** A run of inks from the first letter to the last. */
export function inks(stops: readonly string[]): (t: number) => [number, number, number] {
  const list = stops.map((h) => [channel(h, 1), channel(h, 3), channel(h, 5)] as const);
  return (t) => {
    const f = Math.max(0, Math.min(1, t)) * (list.length - 1);
    const i = Math.min(list.length - 2, Math.floor(f));
    const [a, b, u] = [list[i]!, list[i + 1]!, f - i];
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  };
}
