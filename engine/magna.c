/*
  The Ars Magna engine.

  A text is a point in a lattice: one axis for each different letter, as long as the times that letter is used.
  Every part of the text is a point below it, and a word is a step down. An anagram is a way to walk from the text
  to nothing, with the order of the steps left out.

  Two tables are filled over that lattice:

    ways[p]   how many sets of words spell the part p exactly
    best[p]   the least any set of words for p can cost, each word priced by how rarely it is used

  ways gives exact counts, exact uniform draws, and the anagram at any position. best tells a search, before it
  takes a step, the least the rest will cost, so the search never enters a dead end and never misses.

  Letters are taken rarest first. Every set of words for p has a word that holds p's rarest letter L, so with
  n = how many L's p has,

      n * ways[p] = sum over words w that hold L of  w.L * (ways[p-w] + ways[p-2w] + ...)

  which counts sets, not sequences, and needs no order of its own among the words. (It is the derivative of the
  product of 1/(1-x^w) over the dictionary.) The top of the lattice is hardly visited, so it is worked out that way
  on demand and remembered. The rest is filled from the bottom up, one word at a time, the way change is counted:
  after word w, ways[p] += ways[p-w] for every p in order. Counts are 128 bits wide when the text needs it.

  No standard library: this file builds natively and to WebAssembly from the same source.
*/
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64;
typedef unsigned __int128 big; typedef signed char i8; typedef signed short i16; typedef int i32; typedef long long i64; typedef float f32; typedef double f64;

#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(#n), visibility("default")))
#define PAGE 65536
static void *grow(u64 need_end);
#else
#include <stdlib.h>
#define EXPORT(n)
static unsigned char *limit_;
#endif

#define DIMS 48            /* axes: letters of the text, and the extra ones that carry rules about words */
#define SYMS 64            /* symbols an alphabet may have */
#define INF 1e30f

/* ---------- memory: one long stack. The dictionary sits at the bottom; a question is dropped by resetting it. ---------- */
static u8 *base, *top_; static u64 cap_ = 0; static int oom_ = 0;
#ifdef __wasm__
extern u8 __heap_base;
static int reserve(u8 *end) {
  u64 have = (u64)__builtin_wasm_memory_size(0) * PAGE, need = (u64)(u32)end;
  if (need <= have) return 1;
  if (cap_ && need > cap_) return 0;
  return __builtin_wasm_memory_grow(0, (u32)((need - have + PAGE - 1) / PAGE)) != (u32)-1;
}
static void mem_init(void) { if (!base) { base = top_ = (u8 *)(((u32)&__heap_base + 63) & ~63u); } }
#else
static int reserve(u8 *end) { return end <= limit_; }
static void mem_init(void) { if (!base) { u64 n = 6ull << 30; base = top_ = malloc(n); limit_ = base + n; } }
#endif
static void *take(u64 bytes) {
  mem_init();
  u8 *p = (u8 *)(((u64)(unsigned long)top_ + 63) & ~63ull), *e = p + bytes;
#ifdef __wasm__
  if ((u64)(u32)p + bytes > 0xffff0000ull) { oom_ = 1; return 0; }
#endif
  if (!reserve(e)) { oom_ = 1; return 0; }
  top_ = e; return p;
}
static void zero(void *p, u64 n) { __builtin_memset(p, 0, n); }

EXPORT(set_cap) void set_cap(f64 bytes) { cap_ = (u64)bytes; }
EXPORT(alloc) void *alloc(u32 bytes) { return take(bytes); }
EXPORT(out_of_memory) int out_of_memory(void) { int o = oom_; oom_ = 0; return o; }

/* ---------- the dictionary ---------- */
static u32 nw; static u8 *text_; static u32 *off_; static u8 *tier_; static f32 *price_; static u64 *mask_; static u8 *ban_;
static u8 *mark_; static u16 *cls_; static u32 cmask_;
/* words as symbols one after another, off[i]..off[i+1]; tier[i] is the narrowest list that has it */
EXPORT(dict) void dict(u32 n, u8 *text, u32 *off, u8 *tier) {
  nw = n; text_ = text; off_ = off; tier_ = tier;
  mask_ = take(8ull * n); price_ = take(4ull * n); ban_ = take(n); zero(ban_, n);
  for (u32 i = 0; i < n; i++) { u64 m = 0; for (u32 c = off[i]; c < off[i + 1]; c++) m |= 1ull << text[c]; mask_[i] = m; price_[i] = 0; }
}
/* which kinds of term a word is, for words that are only in the search when their kind is asked for */
EXPORT(kinds) void kinds(u16 *k) { cls_ = k; }
EXPORT(kinds_at) u16 *kinds_at(void) { return cls_; }
EXPORT(allow) void allow(u32 mask) { cmask_ = mask; }
/* replaces the words from place `at` on: the numerals a text's own digits make */
EXPORT(redo) void redo(u32 at, u32 n) { nw = n; for (u32 i = at; i < n; i++) { u64 m = 0; for (u32 c = off_[i]; c < off_[i + 1]; c++) m |= 1ull << text_[c]; mask_[i] = m; } }
EXPORT(prices) f32 *prices(void) { return price_; }
EXPORT(bans) u8 *bans(void) { return ban_; }
EXPORT(mark) void mark(void) { mark_ = top_; }

/* ---------- a question ---------- */
static void forget(void);
typedef struct { u64 lo, hi; } Pack;       /* a point as packed counters with a guard bit over each */
typedef struct { u64 code; Pack pk; u32 id; f32 price, opt; u8 dim, use; } Item;    /* a word that fits: its step, and its rarest letter */
typedef struct { u64 code; Pack pk; u32 many, all; f32 price; u32 first; u8 dim, use; } Step;  /* words with the same letters: how many a count takes them for, and how many there are */
#define MOST 5             /* the kind of axis that says how many words there may be, at most */
static u64 unit_;          /* below this point every letter is used, and only that axis is left */

static int D; static u32 cnt[DIMS]; static u64 size_[DIMS + 1];  /* size_[d] = points that use only axes d.. */
static u64 stride[DIMS]; static u8 shift_[DIMS]; static Pack guard_, full_;
static int axis_of[SYMS]; static u8 kind[DIMS], param[DIMS];
static Item *items; static u32 ni; static Step *steps; static u32 ns; static u32 gs[DIMS + 1];
static u64 *ways, *wayh; static int wide_, over_, letters_; static f32 *best; static int dense; static u64 made_steps;
static u8 bit_axis[128]; static u32 field_[DIMS];

static inline int fits(Pack s, Pack w) { return (((s.lo | guard_.lo) - w.lo) & guard_.lo) == guard_.lo && (((s.hi | guard_.hi) - w.hi) & guard_.hi) == guard_.hi; }
static inline Pack less(Pack s, Pack w) { return (Pack){ s.lo - w.lo, s.hi - w.hi }; }

/* extra axes: kind 1 = one for every word (exactly `count` words), 2 = one for every word of length `param`,
   3 = one for every word that begins with symbol `param`, 4 = one for every word that ends with it,
   5 = one for every word, and not all of them need be used (at most `count` words); it has to be the last rule */
static int nx; static u8 xk[DIMS], xp[DIMS], xc[DIMS];
EXPORT(rule_clear) void rule_clear(void) { nx = 0; }
EXPORT(rule) void rule(int k, int p, int c) { if (nx < 16) { xk[nx] = k; xp[nx] = p; xc[nx] = c; nx++; } }

static u8 want[SYMS];
EXPORT(want_) u8 *want_(void) { return want; }

static u32 vec_of(u32 id, u8 *v) {  /* the word's step along each axis; 0 when it leaves the lattice */
  zero(v, DIMS);
  u32 a = off_[id], b = off_[id + 1];
  for (u32 c = a; c < b; c++) { int d = axis_of[text_[c]]; if (d < 0 || ++v[d] > cnt[d]) return 0; }
  for (int d = 0; d < D; d++) if (kind[d]) {
    int hit = kind[d] == 1 || kind[d] == MOST ? 1 : kind[d] == 2 ? (b - a) == param[d] : kind[d] == 3 ? text_[a] == param[d] : text_[b - 1] == param[d];
    if (hit) v[d] = 1; if (v[d] > cnt[d]) return 0;
  }
  return 1;
}

/* Finds every word that fits. Rules about length and beginnings are strict only when every word must meet one of them:
   with strict = 1, a word that meets no rule of kind 2 (or 3, or 4) is left out. */
EXPORT(ask) u32 ask(int max_tier, int min_len, u64 alone, int strict) {
  forget();
  top_ = mark_; ways = wayh = 0; over_ = 0; best = 0; oom_ = 0; dense = 0; made_steps = 0; ni = ns = 0;
  /* axes, rarest first */
  int n = 0; u8 sym[DIMS]; u64 all = 0; u32 c_[DIMS]; u8 k_[DIMS];
  for (int s = 0; s < SYMS; s++) if (want[s]) { if (n >= DIMS - nx) return 0; sym[n] = s; c_[n] = want[s]; k_[n] = 0; all |= 1ull << s; n++; }
  u32 *fit = take(4ull * nw); if (!fit) return 0; u32 nf = 0; u32 seen[SYMS]; zero(seen, sizeof seen);
  u8 v[SYMS];
  for (u32 i = 0; i < nw; i++) {
    if ((mask_[i] & ~all) || ban_[i]) continue;
    u32 a = off_[i], b = off_[i + 1], len = b - a, term = cls_ ? cls_[i] : 0;
    if (term ? !(term & cmask_) : tier_[i] > max_tier || (len < (u32)min_len && !(len == 1 && (alone >> text_[a] & 1)))) continue;
    zero(v, SYMS); int ok = 1;
    for (u32 c = a; c < b; c++) if (++v[text_[c]] > want[text_[c]]) { ok = 0; break; }
    if (!ok) continue;
    if (strict && nx) { int need2 = 0, need3 = 0, need4 = 0, h2 = 0, h3 = 0, h4 = 0;
      for (int x = 0; x < nx; x++) {
        if (xk[x] == 2) { need2 = 1; h2 |= len == xp[x]; } if (xk[x] == 3) { need3 = 1; h3 |= text_[a] == xp[x]; } if (xk[x] == 4) { need4 = 1; h4 |= text_[b - 1] == xp[x]; } }
      if ((need2 && !h2) || (need3 && !h3) || (need4 && !h4)) continue; }
    fit[nf++] = i; for (u64 m = mask_[i]; m; m &= m - 1) seen[__builtin_ctzll(m)]++;
  }
  /* order: letters used least often in the text first, and among those the ones fewest words hold */
  for (int i = 1; i < n; i++) { u8 s = sym[i]; u32 c = c_[i]; int j = i - 1;
    while (j >= 0 && (c_[j] > c || (c_[j] == c && seen[sym[j]] > seen[s]))) { sym[j + 1] = sym[j]; c_[j + 1] = c_[j]; j--; }
    sym[j + 1] = s; c_[j + 1] = c; }
  D = n;
  for (int s = 0; s < SYMS; s++) axis_of[s] = -1;
  for (int d = 0; d < n; d++) { axis_of[sym[d]] = d; cnt[d] = c_[d]; kind[d] = 0; param[d] = 0; }
  for (int x = 0; x < nx; x++) { kind[D] = xk[x]; param[D] = xp[x]; cnt[D] = xc[x]; D++; }
  size_[D] = 1; unit_ = D && kind[D - 1] == MOST ? cnt[D - 1] + 1 : 1; int bit = 0; guard_ = full_ = (Pack){0, 0};
  for (int d = D - 1; d >= 0; d--) { stride[d] = size_[d + 1]; size_[d] = size_[d + 1] * (cnt[d] + 1); }
  for (int d = 0; d < D; d++) {
    int b = 1; while ((1u << b) <= cnt[d]) b++; field_[d] = (1u << b) - 1; b++;
    if (bit < 64 && bit + b > 64) bit = 64;
    if (bit + b > 128) return 0;
    shift_[d] = bit; for (int x = bit; x < bit + b; x++) bit_axis[x] = d; u64 g = 1ull << ((bit + b - 1) & 63), f = (u64)cnt[d] << (bit & 63);
    if (bit < 64) { guard_.lo |= g; full_.lo |= f; } else { guard_.hi |= g; full_.hi |= f; }
    bit += b;
  }
  items = take((u64)nf * sizeof(Item)); if (!items) return 0;
  u32 per[DIMS + 1]; zero(per, sizeof per); u8 w[DIMS];
  for (u32 i = 0; i < nf; i++) {
    if (!vec_of(fit[i], w)) continue;
    Item *t = &items[ni++]; t->id = fit[i]; u64 code = 0; Pack p = {0, 0}; int first = -1;
    for (int d = 0; d < D; d++) if (w[d]) { if (first < 0) first = d; code += stride[d] * w[d]; if (shift_[d] < 64) p.lo |= (u64)w[d] << shift_[d]; else p.hi |= (u64)w[d] << (shift_[d] - 64); }
    t->code = code; t->pk = p; t->dim = first; t->use = w[first]; per[first]++;
  }
  return ni;
}
EXPORT(axes) int axes(void) { return D; }
EXPORT(lattice) f64 lattice(void) { return (f64)size_[0]; }
EXPORT(item_id) u32 item_id(u32 i) { return items[i].id; }
EXPORT(items_) Item *items_(void) { return items; }

/* sorts the words that fit by rarest letter, then by letters, and folds words with the same letters into one step */
static int before(const Item *a, const Item *b) {
  if (a->dim != b->dim) return a->dim < b->dim;
  if (a->pk.hi != b->pk.hi) return a->pk.hi > b->pk.hi;
  if (a->pk.lo != b->pk.lo) return a->pk.lo > b->pk.lo;
  return a->id < b->id;
}
static void sort_items(void) {
  Item *a = items, *b = take((u64)ni * sizeof(Item)); if (!b) return;
  for (u32 w = 1; w < ni; w *= 2) {
    for (u32 i = 0; i < ni; i += 2 * w) { u32 l = i, m = i + w < ni ? i + w : ni, r = m, e = i + 2 * w < ni ? i + 2 * w : ni, o = i;
      while (l < m && r < e) b[o++] = before(&a[r], &a[l]) ? a[r++] : a[l++];
      while (l < m) b[o++] = a[l++]; while (r < e) b[o++] = a[r++]; }
    Item *t = a; a = b; b = t;
  }
  items = a;
}
/* letters = 1 counts one for each set of letters, 0 one for each set of words */
EXPORT(prepare) u32 prepare(int letters) {
  letters_ = letters; sort_items(); steps = take((u64)ni * sizeof(Step)); if (!steps || oom_) return 0; ns = 0;
  for (u32 i = 0; i < ni; i++) {
    Item *t = &items[i];
    if (ns && steps[ns - 1].pk.lo == t->pk.lo && steps[ns - 1].pk.hi == t->pk.hi) { steps[ns - 1].all++; if (!letters) steps[ns - 1].many++; continue; }
    steps[ns++] = (Step){ t->code, t->pk, 1, 1, 0, i, t->dim, t->use };
  }
  int d = 0; for (u32 i = 0; i < ns; i++) while (d <= steps[i].dim) gs[d++] = i;
  while (d <= DIMS) gs[d++] = ns;
  return ns;
}
EXPORT(step_count) u32 step_count(void) { return ns; }

static inline int comp(Pack p, int d) { int s = shift_[d]; u64 x = s < 64 ? p.lo >> s : p.hi >> (s - 64); return x & field_[d]; }

/* what filling the table costs from axis t down, in additions */
static f64 cost_of(int k) {
  f64 c = 0;
  for (u32 i = gs[k]; i < gs[k + 1]; i++) { f64 n = 1; Pack p = steps[i].pk; for (int d = k + 1; d < D; d++) n *= cnt[d] + 1 - comp(p, d); c += n * (cnt[k] + 1 - steps[i].use); }
  return c;
}

/* ---------- filling ---------- */
typedef struct { u32 from, run, n; u32 lim[DIMS], jump[DIMS]; } Walk;
static inline int walk_of(const Step *s, int k, Walk *w) {
  /* the box of points in one slice of axis k from which s can be taken, as runs of neighbors */
  int e = D - 1; u32 run = 1; w->n = 0;
  while (e > k && comp(s->pk, e) == 0) { run *= cnt[e] + 1; e--; }
  if (e > k) { run *= cnt[e] + 1 - comp(s->pk, e); e--; }
  for (; e > k; e--) { u32 l = cnt[e] - comp(s->pk, e); if (l) { w->lim[w->n] = l; w->jump[w->n] = (u32)stride[e]; w->n++; } }
  w->run = run; w->from = (u32)s->code; return 1;
}

static u64 add_ways(u64 *__restrict to, const u64 *__restrict from, u32 run) {
  u64 c = 0; for (u32 i = 0; i < run; i++) { u64 a = to[i], b = from[i], t = a + b; to[i] = t; c |= (a & b) | ((a | b) & ~t); } return c >> 63;
}
static void add_wide(u64 *__restrict to, u64 *__restrict th, const u64 *__restrict from, const u64 *__restrict fh, u32 run) {
  for (u32 i = 0; i < run; i++) { u64 a = to[i], b = from[i], t = a + b; to[i] = t; th[i] += fh[i] + (((a & b) | ((a | b) & ~t)) >> 63); }
}
static void min_best(f32 *__restrict to, const f32 *__restrict from, u32 run, f32 c) {
  for (u32 i = 0; i < run; i++) { f32 x = from[i] + c; to[i] = x < to[i] ? x : to[i]; }
}

/* one axis in parts, so a page can stay awake between them */
static u32 parts_of(int k) { u32 n = gs[k + 1] - gs[k]; if (kind[k] == MOST || !n) return 1; f64 c = cost_of(k) / 2.5e7 + 1; return c > n ? n : (u32)c; }
static void fill_axis(int k, int what, u32 part) {
  u32 slice = (u32)stride[k], n = gs[k + 1] - gs[k], parts = parts_of(k);
  if (part == 1) {
    u64 all = (u64)slice * cnt[k]; u32 on = kind[k] == MOST;
    if (what & 1) { if (on) for (u64 i = 0; i < all; i++) ways[slice + i] = 1; else zero(ways + slice, 8 * all); if (wayh) zero(wayh + slice, 8 * all); }
    if (what & 2) for (u64 i = 0; i < all; i++) best[slice + i] = on ? 0 : INF;
  }
  for (u32 i = gs[k] + (u32)((u64)n * (part - 1) / parts), e = gs[k] + (u32)((u64)n * part / parts); i < e; i++) {
    const Step *s = &steps[i]; u32 a = s->use, own = (u32)s->code, idx[DIMS], many = what & 1 ? s->many : 1; Walk w; walk_of(s, k, &w);
    for (u32 m = 0; m < many; m++) for (u32 j = a; j <= cnt[k]; j++) {
      u32 p = slice * (j - a) + own; for (u32 q = 0; q < w.n; q++) idx[q] = 0;
      for (;;) {
        if (what & 1) { if (wayh) add_wide(ways + p, wayh + p, ways + p - own, wayh + p - own, w.run); else over_ |= (int)add_ways(ways + p, ways + p - own, w.run); }
        if ((what & 2) && !m) min_best(best + p, best + p - own, w.run, s->price);
        u32 q = 0; for (; q < w.n; q++) { if (idx[q] < w.lim[q]) { idx[q]++; p += w.jump[q]; break; } p -= idx[q] * w.jump[q]; idx[q] = 0; }
        if (q == w.n) break;
      }
    }
    made_steps += 1;
  }
}

/* above the table: worked out on demand and remembered */
typedef struct { u64 code; big ways; u32 has; } Slot;
/* a wide number times and divided by a small one */
static big times(big a, u32 b) { u64 lo = (u64)a, hi = (u64)(a >> 64), x = (lo & 0xffffffffu) * b, y = (lo >> 32) * b + (x >> 32); return ((big)(hi * b + (y >> 32)) << 64) | (y << 32 | (x & 0xffffffffu)); }
static big over(big a, u32 b) { u32 w[4] = { (u32)(a >> 96), (u32)(a >> 64), (u32)(a >> 32), (u32)a }; u64 r = 0; big q = 0; for (int i = 0; i < 4; i++) { r = r << 32 | w[i]; q = q << 32 | (r / b); r %= b; } return q; }
typedef struct { u64 code; f32 best; u32 has; } BSlot;
static Slot *slots; static u32 nslots, used_slots;
static Slot *slot(u64 code) {
  u64 h = (code + 1) * 0x9E3779B97F4A7C15ull; u32 i = (u32)(h >> 32) & (nslots - 1);
  for (;;) { Slot *s = &slots[i]; if (!s->has) return s; if (s->code == code) return s; i = (i + 1) & (nslots - 1); }
}
static u64 dense_end;
static inline int pivot(Pack p) { return p.lo ? bit_axis[__builtin_ctzll(p.lo)] : p.hi ? bit_axis[64 + __builtin_ctzll(p.hi)] : D; }
static int spill_;
static big ways_at(u64 code, Pack p);
static big ways_up(u64 code, Pack p) {
  if (spill_) return 0; /* there is no room left to remember in, so the count is given up at once */
  Slot *s = slot(code); if (s->has) return s->ways;
  int k = pivot(p); big sum = 0; u32 n = comp(p, k);
  for (u32 i = gs[k]; i < gs[k + 1]; i++) { const Step *t = &steps[i]; if (!fits(p, t->pk)) continue;
    u64 c = code; Pack q = p; big part = 0; do { c -= t->code; q = less(q, t->pk); part += ways_at(c, q); } while (fits(q, t->pk)); sum += times(part, t->many * t->use); }
  if (n > 1) sum = over(sum, n);
  s = slot(code); if (!s->has) { if (used_slots * 4 >= nslots * 3) { spill_ = 1; return sum; } s->code = code; used_slots++; } s->ways = sum; s->has = 1; return sum;
}
static big ways_at(u64 code, Pack p) { return code < dense_end ? (wayh ? (big)wayh[code] << 64 : 0) | ways[code] : ways_up(code, p); }

/* chooses how much of the lattice to fill, and fills it. what: 1 ways, 2 best, 3 both. Returns the work, in additions. */
static f64 dense_cost;
EXPORT(plan) f64 plan(int what, f64 max_points) {
  f64 tail = 0, total[DIMS + 1]; total[D] = 0;
  for (int k = D - 1; k >= 0; k--) { tail += size_[k] < 4000000000ull ? cost_of(k) : 1e18; total[k] = tail; }
  /* the top costs about (points it can reach) x (words that hold the letter) */
  f64 pick = 1e300; int at = unit_ > 1 ? D - 1 : D; f64 reach = 1, top = 0;
  for (int k = 0, last = unit_ > 1 ? D - 1 : D; k <= last; k++) {
    f64 c = total[k] + top * 6;
    if ((f64)size_[k] <= max_points && c < pick) { pick = c; at = k; }
    if (k < D) { f64 g = gs[k + 1] - gs[k]; top += reach * g; reach *= g > 1 ? g * 0.7 : 1; if (reach > size_[k + 1]) reach = size_[k + 1]; }
  }
  dense = at; dense_end = size_[at]; dense_cost = total[at]; (void)what; return pick;
}
EXPORT(dense_points) f64 dense_points(void) { return (f64)dense_end; }
/* 1 to count in 128 bits, which takes twice the room; overflowed() says a count in 64 was not enough */
EXPORT(wide) void wide(int on) { wide_ = on; }
EXPORT(overflowed) int overflowed(void) { return over_; }
EXPORT(begin) int begin(int what, u32 memo_bits) {
  if (what & 1) { ways = take(8 * dense_end); wayh = wide_ ? take(8 * dense_end) : 0; if (!ways || (wide_ && !wayh)) return -1; ways[0] = 1; if (wayh) wayh[0] = 0; over_ = 0; }
  nslots = 1u << memo_bits; used_slots = 0; spill_ = 0; slots = take((u64)nslots * sizeof(Slot)); if (!slots) return -1; zero(slots, (u64)nslots * sizeof(Slot));
  return D - dense;
}
/* axis by axis, so a page can stay awake between them: call for i = 0 .. begin()-1 */
EXPORT(fills) u32 fills(int i) { return parts_of(D - 1 - i); }
EXPORT(fill_part) void fill_part(int i, int what, u32 j) { fill_axis(D - 1 - i, what, j); }
EXPORT(spilled) int spilled(void) { return spill_; }

static u64 res_[2]; static u64 *give(big x) { res_[0] = (u64)x; res_[1] = (u64)(x >> 64); return res_; }
/* every number that may be wide goes in and out as two halves, the lower first */
EXPORT(count) u64 *count(void) { u64 c = 0; for (int d = 0; d < D; d++) c += stride[d] * cnt[d]; return give(ways_at(c, full_)); }

/* ---------- any one of them: the anagram at a place in the full list ----------
   The list is filed like an index. Every anagram has a word that holds the text's rarest letter, and the list goes
   through those words from A to Z; inside each, through the words that hold the next letter still left, and so on. */
static u32 *file_; static u32 filed_; static u32 fg[DIMS + 1];     /* the words that fit, by rarest letter and then in the dictionary's order */
static Slot *cs; static u32 ncs, ucs;
EXPORT(file) int file(void) {
  file_ = take(4ull * ni); if (!file_) return 0; u32 n = 0;
  for (int d = 0; d < D; d++) { fg[d] = n; if (letters_) for (u32 s = gs[d]; s < gs[d + 1]; s++) file_[n++] = steps[s].first; else for (u32 i = 0; i < ni; i++) if (items[i].dim == d) file_[n++] = i;
    /* items of one axis are sorted by letters; put them back in dictionary order */
    u32 *a = file_ + fg[d]; u32 m = n - fg[d];
    for (u32 gap = m / 2; gap; gap /= 2) for (u32 i = gap; i < m; i++) { u32 t = a[i]; u32 j = i; while (j >= gap && items[a[j - gap]].id > items[t].id) { a[j] = a[j - gap]; j -= gap; } a[j] = t; } }
  fg[D] = n; filed_ = n; ncs = 1u << 18; ucs = 0; cs = take((u64)ncs * sizeof(Slot)); if (!cs) return 0; zero(cs, (u64)ncs * sizeof(Slot)); return 1;
}
EXPORT(file_many) u32 file_many(void) { return filed_; }
EXPORT(file_at) u32 *file_at(void) { return file_; }
/* whether any word that fits has this symbol */
EXPORT(any_with) int any_with(int s) { for (u32 i = 0; i < ni; i++) if (mask_[items[i].id] >> s & 1) return 1; return 0; }
/* sets that spell p when its words along axis k may only come from place `from` on */
static big ways_from(u64 code, Pack p, int k, u32 from) {
  if (comp(p, k) == 0) return ways_at(code, p);
  u64 key = code * 262147 + from + 1; u64 h = key * 0x9E3779B97F4A7C15ull; u32 i = (u32)(h >> 40) & (ncs - 1);
  for (int t = 0; t < 8; t++) { Slot *s = &cs[(i + t) & (ncs - 1)]; if (s->has && s->code == key) return s->ways; if (!s->has) break; }
  big sum = 0;
  for (u32 j = from; j < fg[k + 1]; j++) { Item *t = &items[file_[j]]; if (fits(p, t->pk)) sum += ways_from(code - t->code, less(p, t->pk), k, j); }
  for (int t = 0; t < 8; t++) { Slot *s = &cs[(i + t) & (ncs - 1)]; if (!s->has) { if (ucs * 2 < ncs) { s->has = 1; s->code = key; s->ways = sum; ucs++; } break; } }
  return sum;
}
static u32 row_[256];
EXPORT(row) u32 *row(void) { return row_; }
static u64 start_code; static Pack start_pk;
/* where a question starts: the text less the words already kept */
EXPORT(from_all) void from_all(void) { start_code = 0; for (int d = 0; d < D; d++) start_code += stride[d] * cnt[d]; start_pk = full_; }
EXPORT(keep) int keep(u32 id) { u8 w[DIMS]; if (!vec_of(id, w)) return 0; Pack p = {0, 0}; u64 c = 0;
  for (int d = 0; d < D; d++) if (w[d]) { c += stride[d] * w[d]; if (shift_[d] < 64) p.lo |= (u64)w[d] << shift_[d]; else p.hi |= (u64)w[d] << (shift_[d] - 64); }
  if (!fits(start_pk, p)) return 0; start_pk = less(start_pk, p); start_code -= c; return 1; }
EXPORT(ways_start) u64 *ways_start(void) { return give(ways_at(start_code, start_pk)); }
/* how many hold this word as well */
EXPORT(ways_with) u64 *ways_with(u32 item) { Item *t = &items[item]; return give(fits(start_pk, t->pk) ? ways_at(start_code - t->code, less(start_pk, t->pk)) : 0); }
static u32 nth_(big at) {
  u64 code = start_code; Pack p = start_pk; u32 n = 0; int last = -1; u32 from = 0;
  while (code >= unit_) {
    int k = pivot(p); u32 j = k == last ? from : fg[k];
    for (; j < fg[k + 1]; j++) { Item *t = &items[file_[j]]; if (!fits(p, t->pk)) continue;
      Pack q = less(p, t->pk); big w = ways_from(code - t->code, q, k, j); if (at < w) { row_[n++] = file_[j]; code -= t->code; p = q; last = k; from = j; break; } at -= w; }
    if (j == fg[k + 1]) return 0;
  }
  return n;
}
EXPORT(nth) u32 nth(u32 lo, u32 hi) { return nth_((u64)hi << 32 | lo); }
static u64 arg_[2];
EXPORT(arg) u64 *arg(void) { return arg_; }
EXPORT(nth_wide) u32 nth_wide(void) { return nth_((big)arg_[1] << 64 | arg_[0]); }
/* goes on from the row that nth left, `most` rows further, without looking anything up: rows one after another in out,
   each its length and then its words. Returns how many. A row nth has not been asked for starts from the first. */
static u32 wn_, wfrom[64]; static u64 wcode[64]; static Pack wpk[64]; static int wopen;
static int down(u32 n, u64 code, Pack p, int last, u32 from) { /* the first row under a beginning; it is there, as every beginning kept can be finished */
  while (code >= unit_) {
    if (n >= 63) return 0; int k = pivot(p); u32 j = k == last ? from : fg[k];
    for (; j < fg[k + 1]; j++) { Item *t = &items[file_[j]]; if (!fits(p, t->pk)) continue; Pack q = less(p, t->pk); u64 c = code - t->code;
      if (c >= unit_ && !(comp(q, k) ? ways_from(c, q, k, j) : ways_at(c, q))) continue;
      wcode[n] = code; wpk[n] = p; wfrom[n] = j; n++; code = c; p = q; last = k; from = j; break; }
    if (j == fg[k + 1]) return 0;
  }
  wn_ = n; return 1;
}
EXPORT(walk_from) int walk_from(void) {
  u32 n = nth_((big)arg_[1] << 64 | arg_[0]); wopen = 0; if (!n) return 0; u64 code = start_code; Pack p = start_pk; wn_ = n;
  for (u32 i = 0; i < n; i++) { Item *t = &items[row_[i]]; wcode[i] = code; wpk[i] = p; int k = t->dim; u32 j = fg[k]; while (file_[j] != row_[i]) j++; wfrom[i] = j; code -= t->code; p = less(p, t->pk); }
  return wopen = 1;
}
static u32 *wroom_; static u32 wroomed;
EXPORT(walk_room) u32 *walk_room(u32 n) { if (!wroom_ || wroomed < n) { wroom_ = take(4ull * n); wroomed = n; } return wroom_; }
EXPORT(walk) u32 walk(u32 most, u32 *out, u32 room) {
  u32 m = 0, o = 0;
  while (wopen && m < most && o + wn_ + 1 <= room) {
    out[o++] = wn_; for (u32 i = 0; i < wn_; i++) out[o++] = file_[wfrom[i]]; m++;
    /* the last word that has another after it that can be finished */
    u32 n = wn_; wopen = 0;
    while (n && !wopen) { n--; u64 code = wcode[n]; Pack p = wpk[n]; int k = pivot(p);
      for (u32 j = wfrom[n] + 1; j < fg[k + 1]; j++) { Item *t = &items[file_[j]]; if (!fits(p, t->pk)) continue; Pack q = less(p, t->pk); u64 c = code - t->code; if (c >= unit_ && !(comp(q, k) ? ways_from(c, q, k, j) : ways_at(c, q))) continue;
        wfrom[n] = j; if (c < unit_) { wn_ = n + 1; wopen = 1; } else wopen = down(n + 1, c, q, k, j); break; } }
  }
  return m;
}
/* What is filed under a beginning, which row_ holds as its first n words: every word that can come next, in the list's
   order, five numbers each in out, the word and then how many places it has. The place the beginning starts at is given
   in arg_. Returns how many words, or ~0 when nothing is filed that way. */
EXPORT(under) u32 under(u32 n, u32 *out, u32 room) {
  u64 code = start_code; Pack p = start_pk; int last = -1; u32 from = 0, m = 0; big at = 0;
  for (u32 i = 0; i <= n; i++) {
    if (code < unit_) return i == n ? 0 : ~0u;
    int k = pivot(p); u32 j = k == last ? from : fg[k];
    for (; j < fg[k + 1]; j++) { Item *t = &items[file_[j]]; if (!fits(p, t->pk)) continue;
      if (i < n && file_[j] == row_[i]) break;
      big w = ways_from(code - t->code, less(p, t->pk), k, j); if (i < n) { at += w; continue; } if (!w) continue;
      if ((m + 1) * 5 > room) return m; u32 *o = out + m++ * 5; o[0] = file_[j]; for (int h = 0; h < 4; h++) o[1 + h] = (u32)(w >> 32 * h); }
    if (i == n) break;
    if (j == fg[k + 1]) return ~0u;
    Item *t = &items[file_[j]]; code -= t->code; p = less(p, t->pk); last = k; from = j;
  }
  arg_[0] = (u64)at; arg_[1] = (u64)(at >> 64); return m;
}
/* the first place filed under a word that holds the rarest letter */
EXPORT(place_of) u64 *place_of(u32 item) {
  int k = pivot(start_pk); big at = 0; give(~(big)0);
  for (u32 j = fg[k]; j < fg[k + 1]; j++) { Item *t = &items[file_[j]]; if (file_[j] == item) { give(at); break; } if (fits(start_pk, t->pk)) at += ways_from(start_code - t->code, less(start_pk, t->pk), k, j); }
  return res_;
}

/* the place a set of words has in the full list: the way nth goes, asked the other way around */
EXPORT(rank_of) u64 *rank_of(u32 n) {
  u32 left = n, it[256]; for (u32 i = 0; i < n; i++) it[i] = row_[i];
  big at = 0; u64 code = start_code; Pack p = start_pk; int last = -1; u32 from = 0; give(~(big)0);
  while (code >= unit_) {
    int k = pivot(p); u32 j = k == last ? from : fg[k], to = ~0u, which = 0;
    for (u32 a = 0; a < left; a++) if (items[it[a]].dim == k) for (u32 x = j; x < fg[k + 1] && x < to; x++) if (file_[x] == it[a]) { to = x; which = a; break; }
    if (to == ~0u) return res_;
    for (; j < to; j++) { Item *t = &items[file_[j]]; if (fits(p, t->pk)) at += ways_from(code - t->code, less(p, t->pk), k, j); }
    Item *t = &items[file_[to]]; if (!fits(p, t->pk)) return res_; code -= t->code; p = less(p, t->pk); it[which] = it[--left]; last = k; from = to;
  }
  if (!left) give(at); return res_;
}

/* ---------- common words first ----------
   Every word has a price, higher the less common it is, and an anagram costs what its words cost. best[p] is the least
   any set of words for p can cost, so a search that goes one word at a time knows before each step the least the rest
   will come to. It never starts anything it can't finish, and it misses nothing under its limit. */
#define LONG 48          /* words in an anagram, at most */
typedef struct { f32 cost; u32 hash; u32 n; u32 it[LONG]; } Found;
static u32 *rd;          /* the words of each step, cheapest first */
static u64 best_end; static int bdense; static f32 *sk;
static BSlot *bslots; static u32 nbs, ubs;
static Found *got; static u32 ngot, cap_got, want_got; static f32 bar;

static f32 best_up(u64 code, Pack p);
static inline f32 best_at(u64 code, Pack p) { return code < best_end ? best[code] : best_up(code, p); }
static BSlot *bslot(u64 code) { u64 h = (code + 1) * 0x9E3779B97F4A7C15ull; u32 i = (u32)(h >> 32) & (nbs - 1); for (;;) { BSlot *s = &bslots[i]; if (!s->has || s->code == code) return s; i = (i + 1) & (nbs - 1); } }
static f32 best_up(u64 code, Pack p) {
  BSlot *s = bslot(code); if (s->has) return s->best;
  int k = pivot(p); f32 m = INF;
  for (u32 i = gs[k]; i < gs[k + 1]; i++) { const Step *t = &steps[i]; if (!fits(p, t->pk)) continue; f32 x = t->price + best_at(code - t->code, less(p, t->pk)); if (x < m) m = x; }
  s = bslot(code); if (!s->has && ubs * 4 < nbs * 3) { s->code = code; s->best = m; s->has = 1; ubs++; } return m;
}
/* takes in the prices, which the page has written to prices(). Call after prepare. */
EXPORT(price) int price(void) {
  rd = take(4ull * ni); if (!rd) return 0;
  for (u32 i = 0; i < ni; i++) items[i].price = price_[items[i].id];
  for (u32 s = 0; s < ns; s++) { u32 a = steps[s].first, n = steps[s].all;
    for (u32 i = 0; i < n; i++) { u32 j = i; while (j && items[rd[a + j - 1]].price > items[a + i].price) { rd[a + j] = rd[a + j - 1]; j--; } rd[a + j] = a + i; }
    steps[s].price = items[rd[a]].price; }
  return 1;
}
/* room for the table of least costs, `most` points of it at once and the rest on demand. Then call fill_part(i, 2, j). */
EXPORT(new_best) int new_best(f64 most, u32 memo_bits) {
  bdense = 0; while (bdense < D && (f64)size_[bdense] > most) bdense++;
  best_end = size_[bdense]; best = take(4 * best_end); bslots = 0; if (!best) return -1;
  if (bdense) { nbs = 1u << memo_bits; ubs = 0; bslots = take((u64)nbs * sizeof(BSlot)); if (!bslots) return -1; zero(bslots, (u64)nbs * sizeof(BSlot)); }
  best[0] = 0; return D - bdense;
}
EXPORT(least) f32 least(void) { return best_at(start_code, start_pk); }

/* what was found, cheapest first */
EXPORT(results) int results(u32 k) { cap_got = k * 3; got = take((u64)cap_got * sizeof(Found)); want_got = k; ngot = 0; bar = INF; return got != 0; }
static u32 mix(u32 i) { u64 h = (u64)(i + 1) * 0x9E3779B97F4A7C15ull; h ^= h >> 29; h *= 0xBF58476D1CE4E5B9ull; return (u32)(h >> 32); }
static void sift(Found *a, u32 i, u32 n) { for (;;) { u32 c = 2 * i + 1; if (c >= n) return; if (c + 1 < n && a[c + 1].cost > a[c].cost) c++; if (a[i].cost >= a[c].cost) return; Found t = a[i]; a[i] = a[c]; a[c] = t; i = c; } }
static void tidy(void) {
  for (u32 i = ngot / 2; i-- > 0;) sift(got, i, ngot);
  for (u32 e = ngot; e > 1; e--) { Found t = got[0]; got[0] = got[e - 1]; got[e - 1] = t; sift(got, 0, e - 1); }
  if (ngot >= want_got) { ngot = want_got; bar = got[ngot - 1].cost; }
}
static void add(f32 cost, u32 n, const u32 *it) { if (cost >= bar || n > LONG) return; Found *f = &got[ngot++]; f->cost = cost; f->n = n; f->hash = 0; for (u32 i = 0; i < n; i++) { f->it[i] = it[i]; f->hash += mix(it[i]); } if (ngot == cap_got) tidy(); }
EXPORT(finish_results) u32 finish_results(void) { tidy(); return ngot; }
EXPORT(found) Found *found(void) { return got; }

typedef struct { u64 code; Pack p, r; f32 low, h; int k, open; u32 s, q; } Frame;
static u32 path[64]; static Frame fr[64]; static int depth;
static void enter(u64 code, Pack p, int n, f32 low, int lk, u32 ls, u32 lq) {
  if (code < unit_) { add(low, n, path); return; }
  if (n >= 60 || low + best_at(code, p) >= bar) return;
  int k = pivot(p); depth = n; fr[n] = (Frame){ code, p, p, low, 0, k, 0, k == lk ? ls : gs[k], k == lk ? lq : 0 };
}
/* every set of words that costs less than `limit`, or the cheapest of them when there are more than there is room for */
EXPORT(cheap_begin) void cheap_begin(f32 limit) { ngot = 0; bar = limit; depth = -1; enter(start_code, start_pk, 0, 0, -1, 0, 0); }
/* goes on for `most` steps. Returns 1 when it has been through all of them. */
EXPORT(cheap) int cheap(f64 most) {
  u64 left = (u64)most;
  while (depth >= 0) { Frame *f = &fr[depth]; if (f->s >= gs[f->k + 1]) { depth--; continue; }
    const Step *t = &steps[f->s];
    if (!f->open) { if (!fits(f->p, t->pk)) { f->s++; f->q = 0; continue; } f->r = less(f->p, t->pk); f->h = f->low + best_at(f->code - t->code, f->r); f->open = 1; }
    u32 i; if (f->q >= t->all || (i = rd[t->first + f->q], f->h + items[i].price >= bar)) { f->s++; f->q = 0; f->open = 0; continue; }
    if (!left--) return 0;
    path[depth] = i; f->q++; enter(f->code - t->code, f->r, depth + 1, f->low + items[i].price, f->k, f->s, f->q - 1); }
  return 1;
}
static void forget(void) { wroom_ = 0; filed_ = 0; best_end = 0; sk = 0; slots = 0; bslots = 0; got = 0; ngot = 0; file_ = 0; rd = 0; }

/* ---------- past the table ----------
   A text can be too long for any table. Two things can still be worked out, both from the lowest point of a smooth,
   bowl-shaped function of one number s for each letter.

     how many    The count is one coefficient of the product of 1/(1-x^w) over the dictionary. With x = e^-s at the lowest
                 point of  s.text - sum log(1 - e^-(s.w)),  the count is close to  e^that / sqrt(det(2 pi H)),  H being how
                 the bowl curves there: Laplace's method, or the saddle point.
     what next   With each word weighted by its price instead, s is what one more of each letter costs, which is what a
                 search needs to judge the letters it has left. */
static f64 exp_(f64 x) { if (x < -700) return 0; if (x > 700) x = 700; f64 y = x * 1.4426950408889634; i64 i = (i64)(y < 0 ? y - 0.5 : y + 0.5); f64 f = (y - (f64)i) * 0.6931471805599453, r = 1, t = 1; for (int k = 1; k < 14; k++) { t *= f / k; r += t; } union { u64 u; f64 f; } v; v.u = (u64)(i + 1023) << 52; return r * v.f; }
static f64 log_(f64 x) { union { u64 u; f64 f; } v; v.f = x; int e = (int)(v.u >> 52) - 1023; v.u = (v.u & 0xfffffffffffffull) | 1023ull << 52; f64 m = v.f; if (m > 1.4142135623730951) { m /= 2; e++; } f64 z = (m - 1) / (m + 1), q = z * z, r = 0; for (int k = 21; k >= 1; k -= 2) r = r * q + 1.0 / k; return 2 * z * r + e * 0.6931471805599453; }
typedef struct { u8 n, d[31], c[32]; } Sparse;
static Sparse *sp; static u32 nsp; static f64 *spc;    /* the steps, axis by axis, and what each is weighted by */
static f64 S[DIMS], T_[DIMS], G_[DIMS], H_[DIMS][DIMS];   /* the point, and the letters it is worked out for */
static f64 bowl(const f64 *at, int bose, int full) {
  f64 v = 0; for (int d = 0; d < D; d++) v += at[d] * T_[d]; if (full) { for (int d = 0; d < D; d++) { G_[d] = T_[d]; for (int e = 0; e < D; e++) H_[d][e] = 0; } }
  for (u32 i = 0; i < nsp; i++) { const Sparse *w = &sp[i]; f64 u = 0; for (int a = 0; a < w->n; a++) u += at[w->d[a]] * w->c[a]; f64 g, h;
    if (bose) { if (u < 1e-9) return 1e300; f64 x = exp_(-u), y = 1 - x; v -= spc[i] * log_(y); g = spc[i] * x / y; h = g / y; }
    else { g = h = exp_(-u - spc[i]); v += g; }
    if (full) for (int a = 0; a < w->n; a++) { f64 c = w->c[a]; G_[w->d[a]] -= g * c; f64 *r = H_[w->d[a]]; for (int b = 0; b <= a; b++) r[w->d[b]] += h * c * w->c[b]; } }
  if (full) for (int d = 0; d < D; d++) for (int e = 0; e < d; e++) { f64 x = H_[d][e] + H_[e][d]; H_[d][e] = H_[e][d] = x; }
  return v;
}
/* Cholesky, in place; returns log det */
static f64 factor(f64 A[DIMS][DIMS], f64 ridge) { f64 l = 0; for (int i = 0; i < D; i++) for (int j = 0; j <= i; j++) { f64 x = A[i][j] + (i == j ? ridge : 0); for (int k = 0; k < j; k++) x -= A[i][k] * A[j][k]; if (i == j) { if (x < 1e-300) x = 1e-300; A[i][i] = __builtin_sqrt(x); l += log_(x); } else A[i][j] = x / A[j][j]; } return l; }
static f64 lowest(int bose, int again) {
  if (!again) for (int d = 0; d < D; d++) S[d] = bose ? 1.5 : 0; f64 v = bowl(S, bose, 1);
  for (int t = 0; t < 120; t++) { factor(H_, 1e-9); f64 y[DIMS], big = 0, slope = 0;
    for (int i = 0; i < D; i++) { f64 x = -G_[i]; for (int k = 0; k < i; k++) x -= H_[i][k] * y[k]; y[i] = x / H_[i][i]; }
    for (int i = D - 1; i >= 0; i--) { f64 x = y[i]; for (int k = i + 1; k < D; k++) x -= H_[k][i] * y[k]; y[i] = x / H_[i][i]; }
    for (int i = 0; i < D; i++) { f64 a = y[i] < 0 ? -y[i] : y[i]; if (a > big) big = a; slope += y[i] * G_[i]; }
    f64 step = big > 2 ? 2 / big : 1, at[DIMS], n = 0; int ok = 0;
    for (int b = 0; b < 40; b++) { for (int i = 0; i < D; i++) at[i] = S[i] + step * y[i]; n = bowl(at, bose, 0); if (n <= v + 1e-4 * step * slope + 1e-12) { ok = 1; break; } step /= 2; }
    if (!ok) { bowl(S, bose, 1); break; } for (int i = 0; i < D; i++) S[i] = at[i]; v = bowl(S, bose, 1); if (big * step < (again ? 1e-3 : 1e-7)) break; }
  return v;
}
static int lay_out(u32 n) { sp = take((u64)n * sizeof(Sparse)); spc = take(8ull * n); nsp = n; return sp && spc; }
static void lay(u32 i, Pack p) { Sparse *w = &sp[i]; w->n = 0; for (int d = 0; d < D; d++) { int c = kind[d] == MOST ? 0 : comp(p, d); if (c && w->n < 31) { w->d[w->n] = d; w->c[w->n++] = c; } } }
/* the natural logarithm of about how many there are */
EXPORT(guess) f64 guess(void) {
  u8 *t0 = top_; if (!lay_out(ns)) { top_ = t0; return -1; } for (u32 i = 0; i < ns; i++) { lay(i, steps[i].pk); spc[i] = steps[i].many; }
  for (int d = 0; d < D; d++) T_[d] = kind[d] == MOST ? 0 : cnt[d]; f64 v = lowest(1, 0), l = factor(H_, 0); v -= 0.5 * (l + D * 1.8378770664093453);
  /* a letter used once or twice is not a bell curve: put back what Stirling's formula leaves out */
  for (int d = 0; d < D; d++) { f64 f = 0; for (u32 k = 2; k <= cnt[d]; k++) f += log_(k); f64 n = cnt[d]; v += n * log_(n) - n - f + 0.5 * log_(6.283185307179586 * n); }
  top_ = t0; return v;
}
/* Goes on one word at a time, keeping the `wide` most promising beginnings at each length. Each next word is one that
   holds the rarest letter left, so no set of words comes up twice. What the rest will cost is judged letter by letter,
   each letter at what one more of it costs, until few enough are left to be exact. */
/* The sketch: a second, smaller table for judging what the letters left will cost. The commonest letters are set aside,
   and the least cost of the others is worked out exactly, with every word made cheaper by what the letters it takes from
   the ones set aside are worth. That, plus the worth of the ones left, is never more than the true cost, and is close. */
static f32 glet[DIMS]; static u32 *sk_code; static f32 *sk_worth; static u32 sk_start; static f32 sk_first;
typedef struct { u32 cnt[DIMS]; u64 size_[DIMS + 1], stride[DIMS]; u32 gs[DIMS + 1]; Step *steps; u32 ns; f32 *best; } Lat;
static Lat other;
static void trade(void) { Lat t; for (int d = 0; d <= DIMS; d++) { if (d < DIMS) { t.cnt[d] = cnt[d]; t.stride[d] = stride[d]; cnt[d] = other.cnt[d]; stride[d] = other.stride[d]; } t.size_[d] = size_[d]; t.gs[d] = gs[d]; size_[d] = other.size_[d]; gs[d] = other.gs[d]; }
  t.steps = steps; t.ns = ns; t.best = best; steps = other.steps; ns = other.ns; best = other.best; other = t; }
static int lay_out(u32 n); static void lay(u32 i, Pack p);
EXPORT(sketch) int sketch(f32 heat, f64 most) {
  sk = 0; if (!lay_out(ni)) return -1;
  for (u32 i = 0; i < ni; i++) { lay(i, items[i].pk); spc[i] = items[i].price / heat; } for (int d = 0; d < D; d++) T_[d] = kind[d] == MOST ? 0 : cnt[d];
  lowest(0, 0); for (int d = 0; d < D; d++) glet[d] = (f32)(-S[d] * heat);
  u8 aside[DIMS]; zero(aside, DIMS); f64 n = (f64)size_[0];
  while (n > most) { int k = -1; for (int d = 0; d < D; d++) if (!aside[d] && kind[d] != MOST && (k < 0 || cnt[d] >= cnt[k])) k = d; if (k < 0) return -1; aside[k] = 1; n /= cnt[k] + 1; }
  for (int d = 0; d < D; d++) if (aside[d] && n * (cnt[d] + 1) <= most) { aside[d] = 0; n *= cnt[d] + 1; }
  other.size_[D] = 1; for (int d = D - 1; d >= 0; d--) { other.cnt[d] = aside[d] ? 0 : cnt[d]; other.stride[d] = other.size_[d + 1]; other.size_[d] = other.size_[d + 1] * (other.cnt[d] + 1); }
  Pack keep = {0, 0}; for (int d = 0; d < D; d++) if (!aside[d]) { if (shift_[d] < 64) keep.lo |= (u64)field_[d] << shift_[d]; else keep.hi |= (u64)field_[d] << (shift_[d] - 64); }
  sk_code = take(4ull * ni); sk_worth = take(4ull * ni); Step *st = take((u64)ns * sizeof(Step)), *tmp = take((u64)ns * sizeof(Step)); other.best = take(4 * other.size_[0]); if (!sk_code || !sk_worth || !st || !tmp || !other.best) return -1;
  for (u32 i = 0; i < ni; i++) { u32 c = 0; f32 w = 0; for (int d = 0; d < D; d++) { int v = comp(items[i].pk, d); if (aside[d]) w += glet[d] * v; else c += (u32)other.stride[d] * v; } sk_code[i] = c; sk_worth[i] = w; }
  u32 m = 0; for (u32 s = 0; s < ns; s++) { u32 i = steps[s].first; if (!sk_code[i]) continue; Step *t = &st[m++]; t->code = sk_code[i]; t->pk = (Pack){ steps[s].pk.lo & keep.lo, steps[s].pk.hi & keep.hi }; t->many = 1; t->first = 0; t->price = steps[s].price - sk_worth[i]; t->dim = pivot(t->pk); t->use = comp(t->pk, t->dim); }
  for (u32 w = 1; w < m; w *= 2) { for (u32 i = 0; i < m; i += 2 * w) { u32 l = i, e1 = i + w < m ? i + w : m, r = e1, e = i + 2 * w < m ? i + 2 * w : m, o = i;
      while (l < e1 && r < e) tmp[o++] = st[r].code > st[l].code || (st[r].code == st[l].code && st[r].price < st[l].price) ? st[r++] : st[l++]; while (l < e1) tmp[o++] = st[l++]; while (r < e) tmp[o++] = st[r++]; }
    Step *t = st; st = tmp; tmp = t; }
  u32 u = 0; for (u32 i = 0; i < m; i++) if (!u || st[u - 1].code != st[i].code) st[u++] = st[i];
  other.steps = st; other.ns = u; { int d = 0; for (u32 i = 0; i < u; i++) while (d <= st[i].dim) other.gs[d++] = i; while (d <= DIMS) other.gs[d++] = u; }
  other.best[0] = 0; sk = other.best; sk_start = 0; sk_first = 0; for (int d = 0; d < D; d++) { if (aside[d]) sk_first += glet[d] * cnt[d]; else sk_start += (u32)other.stride[d] * cnt[d]; }
  return D;
}
EXPORT(sketch_fills) u32 sketch_fills(int i) { trade(); u32 n = parts_of(D - 1 - i); trade(); return n; }
EXPORT(sketch_part) void sketch_part(int i, u32 j) { trade(); fill_axis(D - 1 - i, 2, j); trade(); }

typedef struct { u64 code; Pack rest; f32 cost, worth; u32 item, up, sc; } Node;
typedef struct { f32 f, cost; u32 node, item; } Cand;
static Node *nd; static Cand *cd; static u32 b_wide, b_cap, b_nc, b_lo, b_hi, b_len, b_all; static f32 tau; static f64 b_exact;
static void csift(Cand *a, u32 i, u32 n) { for (;;) { u32 c = 2 * i + 1; if (c >= n) return; if (c + 1 < n && a[c + 1].f > a[c].f) c++; if (a[i].f >= a[c].f) return; Cand t = a[i]; a[i] = a[c]; a[c] = t; i = c; } }
static void cut(void) { for (u32 x = b_nc / 2; x-- > 0;) csift(cd, x, b_nc); while (b_nc > b_wide) { cd[0] = cd[--b_nc]; csift(cd, 0, b_nc); } tau = cd[0].f; }
static f64 box(Pack p) { f64 n = 1; for (int d = 0; d < D; d++) n *= comp(p, d) + 1; return n; }
/* call after sketch, and after its parts are filled */
EXPORT(far_begin) int far_begin(u32 wide, f64 exact) {
  b_exact = exact; b_wide = wide; b_cap = wide * 4; b_all = wide * (LONG + 1) + 1; nd = take((u64)b_all * sizeof(Node)); cd = take((u64)b_cap * sizeof(Cand)); if (!nd || !cd || !sk || sk[sk_start] >= INF / 2) return 0; /* the last: not even the letters that were kept can be used up */
  nd[0] = (Node){ start_code, start_pk, 0, sk_first, ~0u, ~0u, sk_start }; b_lo = 0; b_hi = 1; b_len = 0; ngot = 0; bar = INF; return 1;
}
/* one more word on every beginning. Returns 0 when nothing is left to go on with. */
EXPORT(far_step) int far_step(void) {
  if (b_len >= LONG || b_lo >= b_hi) return 0; b_nc = 0; tau = INF;
  if (bslots && ubs * 2 > nbs) { ubs = 0; zero(bslots, (u64)nbs * sizeof(BSlot)); }
  for (u32 a = b_lo; a < b_hi; a++) { Node *d = &nd[a]; int k = pivot(d->rest); u32 x = gs[k] < ns ? steps[gs[k]].first : ni, e = gs[k + 1] < ns ? steps[gs[k + 1]].first : ni;
    for (; x < e; x++) { u32 i = rd[x]; Item *t = &items[i]; if (!fits(d->rest, t->pk)) continue; f32 cost = d->cost + t->price, f = cost + sk[d->sc - sk_code[i]] + d->worth - sk_worth[i]; if (f >= tau) continue;
      if (d->code - t->code < unit_) { if (cost < bar) { u32 it[LONG], n = b_len + 1, u = a; it[n - 1] = i; for (int q = n - 2; q >= 0; q--) { it[q] = nd[u].item; u = nd[u].up; } add(cost, n, it); } continue; }
      Pack r = less(d->rest, t->pk); if (box(r) <= b_exact) { f32 h = best_up(d->code - t->code, r); if (h >= INF / 2) continue; f = cost + h; if (f >= tau) continue; }
      cd[b_nc++] = (Cand){ f, cost, a, i }; if (b_nc == b_cap) cut(); } }
  if (b_nc > b_wide) cut();
  b_lo = b_hi; for (u32 x = 0; x < b_nc && b_hi < b_all; x++) { Node *d = &nd[cd[x].node]; Item *t = &items[cd[x].item]; Pack r = less(d->rest, t->pk); nd[b_hi++] = (Node){ d->code - t->code, r, cd[x].cost, d->worth - sk_worth[cd[x].item], cd[x].item, cd[x].node, d->sc - sk_code[cd[x].item] }; }
  b_len++; return b_lo < b_hi;
}

/* ---------- saying something ----------
   The words of an anagram come out of the search as a set. A grammar, written by hand as a machine with states, says what
   each order of them costs to read: next[state][tag] and cost[state][tag] for each way a word can be used. */
static u32 g_states, g_tags; static u16 *g_next; static f32 *g_cost, *g_end; static u8 *g_sound, *g_vowel; static u16 *g_use; static u32 *g_at; static u8 *g_tag; static f32 *g_tcost;
EXPORT(grammar) void grammar(u32 states, u32 tags, u16 *next, f32 *cost, f32 *end, u8 *sound, u8 *vowel, u16 *use, u32 *at, u8 *tag, f32 *tcost) {
  g_states = states; g_tags = tags; g_next = next; g_cost = cost; g_end = end; g_sound = sound; g_vowel = vowel; g_use = use; g_at = at; g_tag = tag; g_tcost = tcost;
}
typedef struct { u32 mask; u16 state, up; f32 cost; u8 word; } Say;
#define SAYS 512
#define SAYN 1024
static Say say_[LONG + 1][SAYS]; static u16 sayh[SAYN]; static u16 say_state;
/* the best order of n words: writes their places to order, returns what it costs to read. `from` is the state it goes on from. */
static f32 read_set(u32 n, const u32 *id, u8 *order, u32 from, int last, u32 room) {
  u32 many = 1; say_[0][0] = (Say){ 0, (u16)from, 0, 0, 0 };
  for (u32 d = 0; d < n; d++) {
    Say *a = say_[d], *b = say_[d + 1]; u32 nb = 0; for (u32 i = 0; i < SAYN; i++) sayh[i] = 0xffff; f32 worst = INF;
    for (u32 x = 0; x < many; x++) { const Say *s = &a[x]; u32 snd = g_sound[s->state];
      for (u32 w = 0; w < n; w++) { if (s->mask >> w & 1) continue;
        int twin = 0; for (u32 q = 0; q < w; q++) if (id[q] == id[w] && !(s->mask >> q & 1)) twin = 1; if (twin) continue;
        u32 u = g_use[id[w]]; f32 base = s->cost + (snd && (snd == 2) != g_vowel[id[w]] ? 4.f : 0.f); u32 m = s->mask | 1u << w;
        for (u32 t = g_at[u]; t < g_at[u + 1]; t++) { u32 e = s->state * g_tags + g_tag[t]; f32 c = base + g_tcost[t] + g_cost[e]; if (nb >= room && c >= worst) continue; u16 st = g_next[e];
          u32 h = (m * 2654435761u ^ st * 40503u) >> 7 & (SAYN - 1); int at = -1; while (sayh[h] != 0xffff) { Say *z = &b[sayh[h]]; if (z->mask == m && z->state == st) { at = sayh[h]; break; } h = (h + 1) & (SAYN - 1); }
          if (at >= 0) { if (c < b[at].cost) { b[at].cost = c; b[at].up = x; b[at].word = w; } continue; }
          if (nb == room) { u32 k = 0; for (u32 q = 1; q < nb; q++) if (b[q].cost > b[k].cost) k = q; if (c >= b[k].cost) { worst = b[k].cost; continue; }
            /* the one it takes the place of keeps its slot in the table, which only costs a second copy */
            b[k] = (Say){ m, st, (u16)x, c, (u8)w }; continue; }
          sayh[h] = nb; b[nb++] = (Say){ m, st, (u16)x, c, (u8)w }; } } }
    many = nb; }
  u32 k = 0; f32 low = INF; for (u32 x = 0; x < many; x++) { f32 c = say_[n][x].cost + (last ? g_end[say_[n][x].state] : 0); if (c < low) { low = c; k = x; } }
  say_state = say_[n][k].state; for (u32 d = n; d > 0; d--) { order[d - 1] = say_[d][k].word; k = say_[d][k].up; }
  return low;
}
/* reads everything the search found, together with the words that are kept. Each is put in its best order; `weigh` is how
   much reading well counts against using common words. */
static u32 kept_[8], nkept; static u8 *said; static f32 *said_cost;
EXPORT(kept) u32 *kept(u32 n) { nkept = n; return kept_; }
EXPORT(read_begin) int read_begin(void) { said = take((u64)cap_got * (LONG + 2)); said_cost = take(4ull * cap_got); return said && said_cost; }
EXPORT(read_some) u32 read_some(u32 from, u32 to) {
  for (u32 i = from; i < to && i < ngot; i++) { Found *f = &got[i]; u32 id[LONG + 8], n = 0; for (; n < nkept; n++) id[n] = kept_[n]; for (u32 k = 0; k < f->n && n < LONG + 2; k++) id[n++] = items[f->it[k]].id;
    u8 *o = said + (u64)i * (LONG + 2); if (n > 14) { said_cost[i] = 20; for (u32 k = 0; k < n && k < LONG; k++) o[k] = k; continue; } said_cost[i] = read_set(n, id, o, 0, 1, n < 6 ? SAYS / 2 : 96); }
  return to < ngot ? to : ngot;
}
EXPORT(said_order) u8 *said_order(void) { return said; }
EXPORT(said_size) u32 said_size(void) { return LONG + 2; }
EXPORT(said_costs) f32 *said_costs(void) { return said_cost; }
/* one row of words, given in row_ as word numbers: its order is written back to row_ */
EXPORT(read_row) f32 read_row(u32 n) { u8 o[LONG + 8]; if (n > 14) return 20; f32 c = read_set(n, row_, o, 0, 1, 96); u32 t[LONG]; for (u32 k = 0; k < n; k++) t[k] = row_[o[k]]; for (u32 k = 0; k < n; k++) row_[k] = t[k]; return c; }
EXPORT(found_size) u32 found_size(void) { return sizeof(Found); }

/* A search that speaks as it goes: it adds a word at a time from the left, keeps the `wide` beginnings that cost least
   (what they cost to read, what their words cost, and the least the letters left over can cost), and so finds the
   sentences that a search by words alone would not get to. Call after new_best. */
typedef struct { u64 code; Pack rest; f32 cost; u32 hash, up, item; u16 state; u32 sc; f32 worth; } Talk;
typedef struct { f32 f, cost; u32 up, item, hash; u16 state; } Next;
static Talk *tk; static Next *nx_; static u32 *th, *tord, t_lo, t_hi, t_wide, t_all, t_hn, t_len; static f32 t_read;
typedef struct { f32 cost; u32 hash, n, it[LONG]; } Told;
static Told *told_; static u32 ntold, captold; static f32 tolow;
static int t_far; static u32 t_a, t_n; static f32 t_tau;    /* where a word that is not finished has got to */
/* the least the letters left over can cost: exact from the table, or letter by letter for a text past it */
static inline f32 rest_low(u64 code, Pack r, u32 sc, f32 worth) { if (!t_far) return best_at(code, r); if (code < best_end) return best[code]; f32 h = sk[sc]; return h >= INF / 2 || box(r) > b_exact ? h + worth : best_up(code, r); }
/* call with far 1 after far_begin */
EXPORT(talk_begin) int talk_begin(u32 wide, f32 reading, u32 most, int far) {
  t_far = far; t_wide = wide; t_read = reading; t_all = wide * (LONG - 1) + 1; tk = take((u64)t_all * sizeof(Talk)); nx_ = take((u64)wide * 3 * sizeof(Next)); t_hn = 1; while (t_hn < wide * 8) t_hn *= 2; th = take(4ull * t_hn); tord = take(4ull * ni);
  captold = most; told_ = take((u64)captold * sizeof(Told)); ntold = 0; if (!tk || !nx_ || !th || !tord || !told_) return 0;
  /* the words that fit, cheapest first */
  for (u32 i = 0; i < ni; i++) tord[i] = i;
  for (u32 gap = ni / 2; gap; gap /= 2) for (u32 i = gap; i < ni; i++) { u32 t = tord[i], j = i; while (j >= gap && items[tord[j - gap]].price > items[t].price) { tord[j] = tord[j - gap]; j -= gap; } tord[j] = t; }
  u16 st = 0; f32 c0 = 0; if (nkept) { u8 o[16]; c0 = read_set(nkept, kept_, o, 0, 0, 96) * reading; st = say_state; }
  t_a = 0; tk[0] = (Talk){ start_code, start_pk, c0, 0, ~0u, ~0u, st, sk_start, sk_first }; t_lo = 0; t_hi = 1; t_len = 0; tolow = INF; return 1;
}
static void nsift(Next *a, u32 i, u32 n) { for (;;) { u32 c = 2 * i + 1; if (c >= n) return; if (c + 1 < n && a[c + 1].f > a[c].f) c++; if (a[i].f >= a[c].f) return; Next t = a[i]; a[i] = a[c]; a[c] = t; i = c; } }
static void tell(f32 cost, u32 hash, u32 up, u32 item) {
  if (ntold == captold) { u32 k = 0; for (u32 i = 1; i < ntold; i++) if (told_[i].cost > told_[k].cost) k = i; if (told_[k].cost <= cost) return; told_[k] = told_[--ntold]; }
  for (u32 i = 0; i < ntold; i++) if (told_[i].hash == hash) { if (told_[i].cost <= cost) return; told_[i] = told_[--ntold]; break; }
  Told *t = &told_[ntold++]; t->cost = cost; t->hash = hash; t->n = t_len + 1; t->it[t_len] = item; for (int q = (int)t_len - 1; q >= 0; q--) { t->it[q] = tk[up].item; up = tk[up].up; }
}
/* one more word, or a part of the work of one. Returns 0 when there is nothing to go on with. */
EXPORT(talk_step) int talk_step(void) {
  if (t_lo >= t_hi || t_len >= LONG - 2) return 0; if (t_far && ubs * 2 > nbs) { ubs = 0; zero(bslots, (u64)nbs * sizeof(BSlot)); } u32 n = 0, cap = t_wide * 2, a = t_lo, work = 0; f32 tau = INF; if (t_a) { a = t_a; n = t_n; tau = t_tau; t_a = 0; } else for (u32 i = 0; i < t_hn; i++) th[i] = 0;
  for (; a < t_hi; a++) { if (work > 1000000) { t_a = a; t_n = n; t_tau = tau; return 1; } const Talk *d = &tk[a]; u32 snd = g_sound[d->state];
    for (u32 x = 0; x < ni; x++) { u32 i = tord[x]; const Item *t = &items[i]; f32 c0 = d->cost + t->price; work++; if (c0 >= tau) break; if (!fits(d->rest, t->pk)) continue;
      u64 code = d->code - t->code; u32 sc = t_far ? d->sc - sk_code[i] : 0; f32 worth = t_far ? d->worth - sk_worth[i] : 0, h = code >= unit_ ? rest_low(code, less(d->rest, t->pk), sc, worth) : 0; if (c0 + h >= tau) continue;
      u32 w = t->id, u = g_use[w], hash = d->hash + mix(i); f32 b = snd && (snd == 2) != g_vowel[w] ? 4.f : 0.f;
      for (u32 q = g_at[u]; q < g_at[u + 1]; q++) { u32 e = d->state * g_tags + g_tag[q]; f32 c = c0 + t_read * (b + g_tcost[q] + g_cost[e]); u16 st = g_next[e];
        if (code < unit_) { tell(c + t_read * g_end[st], hash, a, i); continue; }
        f32 f = c + h; if (f >= tau) continue;
        u32 key = (hash ^ st * 2654435761u) * 0x9E3779B1u, s = key >> 8 & (t_hn - 1); int put = 1; for (int g = 0; g < 8; g++) { u32 v = th[(s + g) & (t_hn - 1)]; if (!v) break; if (v - 1 < n && nx_[v - 1].hash == hash && nx_[v - 1].state == st) { if (nx_[v - 1].f > f) { nx_[v - 1].f = f; nx_[v - 1].cost = c; nx_[v - 1].up = a; nx_[v - 1].item = i; } put = 0; break; } }
        if (!put) continue;
        if (n == cap) { for (u32 z = n / 2; z-- > 0;) nsift(nx_, z, n); while (n > t_wide) { nx_[0] = nx_[--n]; nsift(nx_, 0, n); } tau = nx_[0].f; for (u32 z = 0; z < t_hn; z++) th[z] = 0;
          for (u32 z = 0; z < n; z++) { u32 k = (nx_[z].hash ^ nx_[z].state * 2654435761u) * 0x9E3779B1u, r = k >> 8 & (t_hn - 1); for (int g = 0; g < 8; g++) if (!th[(r + g) & (t_hn - 1)]) { th[(r + g) & (t_hn - 1)] = z + 1; break; } } if (f >= tau) continue; }
        for (int g = 0; g < 8; g++) if (!th[(s + g) & (t_hn - 1)]) { th[(s + g) & (t_hn - 1)] = n + 1; break; }
        nx_[n++] = (Next){ f, c, a, i, hash, st }; } } }
  if (n > t_wide) { for (u32 z = n / 2; z-- > 0;) nsift(nx_, z, n); while (n > t_wide) { nx_[0] = nx_[--n]; nsift(nx_, 0, n); } }
  t_lo = t_hi; for (u32 z = 0; z < n && t_hi < t_all; z++) { const Next *k = &nx_[z]; const Talk *d = &tk[k->up]; const Item *t = &items[k->item]; tk[t_hi++] = (Talk){ d->code - t->code, less(d->rest, t->pk), k->cost, k->hash, k->up, k->item, k->state, t_far ? d->sc - sk_code[k->item] : 0, t_far ? d->worth - sk_worth[k->item] : 0 }; }
  t_len++; return t_lo < t_hi;
}
/* makes a word dearer, so that the next search looks elsewhere */
EXPORT(tax) void tax(u32 item, f32 more) { items[item].price += more; }
EXPORT(told) Told *told(void) { return told_; }
EXPORT(told_many) u32 told_many(void) { return ntold; }
EXPORT(told_size) u32 told_size(void) { return sizeof(Told); }
