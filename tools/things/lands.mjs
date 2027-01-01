/**
 * The outlines of three places, in kilometers about their middles, for holding a sheet of anagrams up against. They come
 * from the U.S. Census Bureau's 2017 boundaries as `us-atlas` packs them, in an equal-area projection, so sizes are true.
 *
 *   node tools/things/lands.mjs
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';

const load = createRequire(import.meta.url);
/** Kilometers to a unit: the files are drawn at 1,300 units to the radian. */
const KM = 6371 / 1300;

function simple(points, limit) {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const go = (a, b) => {
    const [[ax, ay], [bx, by]] = [points[a], points[b]];
    const l = Math.hypot(bx - ax, by - ay);
    let [far, at] = [limit, -1];
    for (let i = a + 1; i < b; i++) {
      const [x, y] = points[i];
      const d = l < 1e-9 ? Math.hypot(x - ax, y - ay) : Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / l;
      if (d > far) [far, at] = [d, i];
    }
    if (at > 0) { keep[at] = 1; go(a, at); go(at, b); }
  };
  const half = Math.floor(points.length / 2);
  keep[half] = 1;
  go(0, half);
  go(half, points.length - 1);
  return points.filter((_, i) => keep[i]);
}
const size = (ring) => Math.abs(ring.reduce((s, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]; return s + x * b - a * y; }, 0) / 2);

const nation = load('us-atlas/nation-albers-10m.json');
const states = load('us-atlas/states-albers-10m.json');
const shape = (name) => (name ? feature(states, states.objects.states).features.find((f) => f.properties.name === name) : feature(nation, nation.objects.nation).features[0]).geometry;
const place = (name, limit, least) => {
  const g = shape(name);
  const rings = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => p[0].map(([x, y]) => [x * KM, y * KM])).sort((a, b) => size(b) - size(a));
  const kept = rings.slice(0, name ? 3 : 1).filter((r) => size(r) > least).map((r) => simple(r, limit));
  const [xs, ys] = [0, 1].map((k) => kept.flat().map((p) => p[k]));
  const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const digits = name === 'Rhode Island' ? 10 : 1;
  const out = kept.map((r) => r.slice(0, -1).map(([x, y]) => [Math.round((x - cx) * digits) / digits, Math.round((y - cy) * digits) / digits]));
  console.log(name ?? 'United States', out.map((r) => r.length), 'area', Math.round(kept.reduce((s, r) => s + size(r), 0)), 'km2', 'wide', Math.round(Math.max(...xs) - Math.min(...xs)));
  return out;
};
const lands = { us: place(null, 9, 1), texas: place('Texas', 6, 1), rhode: place('Rhode Island', 0.8, 1) };
writeFileSync(new URL('../../apps/web/src/rooms/every/lands.json', import.meta.url), JSON.stringify(lands) + '\n');
