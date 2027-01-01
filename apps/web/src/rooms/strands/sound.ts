/**
 * Plucked strings, made on the spot. Each letter of the alphabet has a note of its own, so every anagram of a text is
 * the same notes in another order.
 */
const OFTEN = 'etaoinshrdlucmfwypvbgkqjxz';
const SCALE = [0, 2, 4, 7, 9];

/** A letter's pitch: common letters in the middle, rare ones at the ends, all on one five-note scale. */
export function pitch(k: number): number {
  const at = OFTEN.indexOf(String.fromCharCode(97 + k));
  const step = 9 + (at % 2 ? -1 : 1) * Math.ceil(at / 2);
  return 98 * 2 ** ((SCALE[((step % 5) + 5) % 5]! + 12 * Math.floor(step / 5)) / 12);
}

export class Sound {
  on = false;
  #ctx: AudioContext | null = null;
  #out: GainNode | null = null;
  #notes = new Map<number, AudioBuffer>();

  /** Must be called from a press: browsers keep sound off until then. */
  start(): void {
    this.on = true;
    if (!this.#ctx) {
      const c = new AudioContext({ latencyHint: 'interactive' });
      const press = c.createDynamicsCompressor();
      const out = c.createGain();
      out.gain.value = 0.55;
      out.connect(press).connect(c.destination);
      // A little room.
      const n = Math.floor(c.sampleRate * 1.3);
      const tail = c.createBuffer(2, n, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = tail.getChannelData(ch);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2;
      }
      const room = c.createConvolver();
      const wet = c.createGain();
      room.buffer = tail;
      wet.gain.value = 0.16;
      out.connect(room).connect(wet).connect(press);
      this.#ctx = c;
      this.#out = out;
    }
    void this.#ctx.resume();
  }

  stop(): void {
    this.on = false;
    void this.#ctx?.suspend();
  }

  get now(): number {
    return this.#ctx?.currentTime ?? 0;
  }

  /** A burst of noise going around a loop as long as one wave, losing its edge each time. */
  #note(c: AudioContext, k: number): AudioBuffer {
    const kept = this.#notes.get(k);
    if (kept) return kept;
    const f = pitch(k);
    const loop = c.sampleRate / f;
    const N = Math.floor(loop);
    const frac = loop - N;
    const len = Math.floor(c.sampleRate * 1.9);
    const buffer = c.createBuffer(1, len, c.sampleRate);
    const d = buffer.getChannelData(0);
    const line = new Float32Array(N + 2);
    let s = 0;
    let seed = k * 7919 + 1;
    for (let i = 0; i <= N; i++) {
      seed = (seed * 16807) % 2147483647;
      s += (seed / 1073741823.5 - 1 - s) * 0.42;
      line[i] = s;
    }
    const keep = 0.9962 - Math.min(0.004, f / 260000);
    let p = 0;
    let was = 0;
    for (let i = 0; i < len; i++) {
      const v = line[p]! * (1 - frac) + line[(p + 1) % (N + 1)]! * frac;
      const y = (v * 0.52 + was * 0.48) * keep;
      was = v;
      line[p] = y;
      p = (p + 1) % (N + 1);
      d[i] = y * 2.4 * Math.min(1, (len - i) / 4000) * Math.min(1, i / 60);
    }
    this.#notes.set(k, buffer);
    return buffer;
  }

  /** Letter `k` of the alphabet, `when` seconds from now. */
  pluck(k: number, how = 0.6, when = 0, pan = 0): void {
    const c = this.#ctx;
    if (!this.on || !c || !this.#out) return;
    const source = c.createBufferSource();
    const gain = c.createGain();
    const side = c.createStereoPanner();
    source.buffer = this.#note(c, k);
    gain.gain.value = Math.min(0.9, how);
    side.pan.value = pan;
    source.connect(gain).connect(side).connect(this.#out);
    source.start(c.currentTime + when);
  }
}
