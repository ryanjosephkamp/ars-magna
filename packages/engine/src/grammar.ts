// A small grammar of English, written by hand. It says how well a row of words reads, so that the words of an anagram can
// be put in the order that says something, and the anagrams that say something can come first.
//
// It is a machine with states. A state is what has been said so far ("a subject, and it was plural"), a tag is a way a
// word can be used, and going from one to the next costs nothing when English does it all the time and more the odder it is.

export const TAGS: Record<string, number> = Object.fromEntries('n m p vt vi zt zi dt di k gt gi j jp jr js r rd a an t ts tp s1 sp ss sw o q b1 bs bw bp be bn bg hp hs hd xp xs xd x to i of rp nt c cn cs wh th hr u lt im sb pb thb whb sx sh xpn xsn xn bsn bpn'.split(' ').map((t, i) => [t, i]));
export const TAG_COUNT = Object.keys(TAGS).length;
type Step = [state: string, cost: number];
const WRONG = 5; // for a step English does not take

/* states are written  role|stage|number|what comes after  */
const NOUN: Record<string, string> = { n: 'sg', m: 'sg', p: 'pl' };
/** Begins a noun phrase in a role: s the subject, o an object, c what something is, b the subject of a question, p after a preposition, f after a preposition at the start */
function noun(role: string, tag: string, after = '', bare = 0.75): Step | null {
  const s = (stage: string, num: string) => `${role}|${stage}|${num}|${after}`;
  switch (tag) {
    case 'a': return [s('da', 'sg'), 0]; case 'an': return [s('dn', 'sg'), 0]; case 't': return [s('d', 'u'), 0]; case 'ts': return [s('d', 'sg'), 0]; case 'tp': return [s('d', 'pl'), 0.05];
    case 'j': return [s('j', 'u'), 0.1]; case 'jr': return [s('j', 'u'), 0.35]; case 'js': return [s('j', 'u'), 0.4]; case 'k': return [s('j', 'u'), 0.7]; case 'gi': return [s('j', 'u'), 0.7];
    case 'n': return [s('n', 'sg'), bare]; case 'm': return [s('n', 'sg'), 0.15]; case 'p': return [s('n', 'pl'), 0]; case 'q': return [s('q', 'sg'), 0.05];
  }
  return null;
}
/* a verb form that opens what a verb needs next */
const VERB: Record<string, string> = { vt: 'VT', zt: 'VT', dt: 'VT', gt: 'VT', vi: 'V', zi: 'V', di: 'V', gi: 'V' };
/** After a subject of a given number: 1 for I, sg, pl */
function predicate(tag: string, num: string, ease = 0): Step | null {
  const sg = num === 'sg', pl = num === 'pl', bad = 3.4;
  switch (tag) {
    case 'zt': case 'zi': return [VERB[tag]!, sg ? ease : bad]; case 'vt': case 'vi': return [VERB[tag]!, sg ? bad : ease]; case 'dt': case 'di': return [VERB[tag]!, ease + 0.05];
    case 'b1': return ['B|sg', num === '1' ? 0 : bad]; case 'bs': return ['B|sg', sg ? 0 : bad]; case 'bw': return ['B|sg', pl ? 2.4 : 0]; case 'bp': return ['B|pl', pl ? 0 : bad];
    case 'bsn': return ['B|sg', sg ? 0 : bad]; case 'bpn': return ['B|pl', pl ? 0 : bad];
    case 'hs': return ['H', sg ? 0 : bad]; case 'hp': return ['H', sg ? bad : 0]; case 'hd': return ['H', 0.05];
    case 'xs': case 'xsn': return ['X', sg ? 0.3 : bad]; case 'xp': case 'xpn': return ['X', sg ? bad : tag === 'xp' ? 0.5 : 0]; case 'xd': return ['X', 0.4]; case 'x': case 'xn': return ['X', 0];
  }
  return null;
}
const subject: Record<string, Step> = { s1: ['SUB|1', 0], sp: ['SUB|pl', 0], ss: ['SUB|sg', 0] };
const joined: Record<string, Step> = { im: ['B|sg', 0], sb: ['B|sg', 0], pb: ['B|pl', 0], sx: ['X', 0], sh: ['H', 0], thb: ['c0', 0.1] };
const DET = new Set(['a', 'an', 't', 'ts', 'tp']);

/** What a finished noun phrase can go on with, whatever its role: another noun, a preposition, a joining word */
function onward(tag: string, num: string, role: string, after: string): Step | null {
  const same = `${role}|n|${num}|${after}`;
  switch (tag) {
    case 'n': case 'm': case 'p': return [`${role}|n|${NOUN[tag]!}|${after}`, num === 'pl' ? 2.6 : tag === 'm' ? 0.95 : 0.8];
    case 'of': return [`P|${role}${num}`, 0.05]; case 'i': return [`P|${role}${num}`, 0.2]; case 'to': return ['TO', 0.9];
    case 'c': return [`C|${role}|${after}`, 0.2]; case 'sw': return [`SUB|${num}`, 0.5]; case 'cs': return ['S1', 0.8]; case 'cn': return [`P|${role}${num}`, 1.2];
    case 's1': case 'sp': case 'ss': return [subject[tag]![0], 1.3]; case 'gt': case 'gi': return [VERB[tag]!, 0.5]; case 'k': return ['V', 0.8];
    case 'jp': return [same, 1.2]; case 'j': return [same, 2.6]; case 'jr': return [same, 1.6]; case 'r': return [same, 0.8]; case 'rp': return [same, 1.2]; case 'nt': return [same, 2]; case 'u': return [same, 1.6]; case 'o': return ['V', 3]; case 'xn': case 'x': case 'xd': return [`q|n|${num}|`, 3];
  }
  if (DET.has(tag)) return [noun('o', tag)![0], 2.6];
  return null;
}
/** After something that could be the whole of a sentence */
function wholly(tag: string): Step | null {
  switch (tag) {
    case 'i': return ['P|v', 0.1]; case 'of': return ['P|v', 0.8]; case 'rp': return ['V', 0.12]; case 'r': return ['V', 0.18]; case 'rd': return ['RD|v', 0.4]; case 'c': return ['CV', 0.3]; case 'cs': return ['S1', 0.35]; case 'cn': return ['P|v', 1.4]; case 'to': return ['TO', 0.45]; case 'u': return ['V', 0.6]; case 'gt': case 'gi': return [VERB[tag]!, 0.7]; case 'j': return ['V', 1.5]; case 'jp': return ['V', 0.7]; case 'jr': return ['V', 1.1]; case 'nt': return ['V', 1.3]; case 'k': return ['V', 1.6]; case 'o': return ['V', 2.6]; case 'wh': return ['W', 1]; case 'sw': return ['SUB|sg', 1.2];
  }
  if (subject[tag]) return [subject[tag]![0], 1.6]; if (joined[tag]) return [joined[tag]![0], 1.6];
  const n = noun('o', tag); if (n) return [n[0], 2.5 + n[1] * 0.4];
  return null;
}

function step(state: string, tag: string): Step | null {
  const [role = '', stage = '', num = '', after = ''] = state.split('|'); let r: Step | null | undefined;
  switch (role) {
    case 'S': case 'S1': {
      if (subject[tag]) return subject[tag]!; if (joined[tag]) return joined[tag]!;
      switch (tag) {
        case 'vt': case 'vi': return [VERB[tag]!, 0.3]; case 'zt': case 'zi': return [VERB[tag]!, 1.2]; case 'dt': case 'di': return [VERB[tag]!, 1.1]; case 'gt': case 'gi': return ['G' + (tag === 'gt' ? 'T' : ''), 0.45];
        case 'bs': case 'bw': return ['BQ|sg', 0.35]; case 'bsn': return ['BQ|sg', 0.35]; case 'bp': case 'bpn': return ['BQ|pl', 0.35]; case 'b1': return ['BQ|1', 0.7]; case 'be': return ['B|sg', 0.4];
        case 'x': case 'xn': return ['XQ', 0.25]; case 'xp': return ['XQ', 0.2]; case 'xpn': return ['X', 0]; case 'xs': case 'xd': case 'xsn': return ['XQ', 0.4]; case 'hs': case 'hd': case 'hp': return ['HQ', 1.1];
        case 'to': return ['TO', 0.8]; case 'i': return ['P|f', 0.45]; case 'of': return ['P|f', 1.1]; case 'r': return [role, 0.55]; case 'rd': return ['RD|n', 0.35]; case 'rp': return [role, 1.2]; case 'c': return ['S1', 1.3]; case 'cs': return ['S1', 0.6]; case 'cn': return ['S1', 3];
        case 'wh': return ['W', 0.15]; case 'whb': return ['BQ|sg', 0.15]; case 'sw': return ['SUB|sg', 0.4]; case 'th': return ['TH', 0.1]; case 'hr': return ['HR', 0.05]; case 'u': return ['S', 0.45]; case 'nt': return ['S', 0.9]; case 'lt': return ['X', 0]; case 'o': return ['OF', 1.2]; case 'jp': return ['BJ', 1]; case 'bn': case 'bg': return ['B|sg', 1.6];
      }
      return noun('s', tag);
    }
    case 'SUB': if ((r = predicate(tag, stage))) return r; if (tag === 'r') return [state, 0.25]; if (tag === 'c') return ['C|s|', 0.8]; if (tag === 'tp' && stage === 'pl') return ['SUB|pl', 0.7]; if (tag === 'p' && stage === 'pl') return ['s|n|pl|', 1.2]; return null;
    case 'OF': if ((r = predicate(tag, 'sg'))) return [r[0], r[1] + 2]; if (tag === 'c') return ['C|s|', 0.6]; if (subject[tag]) return subject[tag]!; return wholly(tag) && [wholly(tag)![0], 1 + wholly(tag)![1]];
    case 's': case 'o': case 'c': case 'p': case 'b': case 'f': case 'x': case 'q': {
      const mk = (st: string, nu: string) => `${role}|${st}|${nu}|${after}`;
      if (stage[0] === 'd' || stage === 'j') { // still waiting for its noun
        const fit = (n: string) => (num === 'u' || num === n ? 0 : 3.2), J = stage === 'j' ? 0.45 : 0;
        switch (tag) {
          case 'j': return [mk('j', num), 0.05 + J]; case 'jr': return [mk('j', num), 0.3 + J]; case 'js': return [mk('j', num), 0.2 + J]; case 'k': return [mk('j', num), 0.5 + J]; case 'gi': return [mk('j', num), 0.5 + J]; case 'rd': return [mk('d', num), 0.3 + J]; case 'r': return [mk('d', num), 1.5 + J];
          case 'n': return [mk('n', 'sg'), fit('sg') + (stage === 'j' && num === 'u' ? 0.3 : 0)]; case 'm': return [mk('n', 'sg'), fit('sg') + (stage === 'da' || stage === 'dn' ? 1.4 : 0)]; case 'p': return [mk('n', 'pl'), fit('pl')];
          case 'c': return stage === 'j' ? [mk('d', num), 0.6] : null; case 'tp': return [mk('d', 'pl'), stage === 'd' ? 0.35 : 2]; case 'q': return stage === 'd' ? null : [mk('q', 'sg'), 1.5];
        }
        if (stage === 'j' && (tag === 'i' || tag === 'to')) return [tag === 'i' ? 'P|v' : 'TO', 0.7]; // "good at", "ready to"
        return null;
      }
      /* the noun is there */
      if (role === 's' || role === 'q') { if ((r = predicate(tag, num, 0))) return r; if (role === 's' && tag === 't') return ['o|d|u|', 2.6]; }
      if (role === 'b') { switch (tag) { case 'j': case 'jp': return ['BJ', 0]; case 'k': return ['V', 0.1]; case 'gt': case 'gi': return [VERB[tag]!, 0]; case 'nt': return [state, 0.3]; } if (DET.has(tag)) return [noun('c', tag)![0], 0.4]; }
      if (role === 'x') { switch (tag) { case 'vt': case 'vi': return [VERB[tag]!, 0]; case 'be': return ['B|sg', 0]; case 'nt': return ['X', 0.2]; case 'hp': return ['H', 0.1]; } }
      if (role === 'p') { // after a preposition: back to whatever it hung from
        const o = onward(tag, num, 'p', after); if ('sobcxf'.includes(after[0] ?? '-') && after.length > 1) { const [ro, nu] = [after[0]!, after.slice(1)]; const v = step(`${ro}|n|${nu}|`, tag); if (v && (!o || v[1] < o[1])) return v; }
        else if (after === 'f') { const v = step('S1', tag); if (v && (!o || v[1] + 0.3 < o[1])) return [v[0], v[1] + 0.3]; } else { const v = wholly(tag); if (v && (!o || v[1] < o[1])) return v; }
        return o;
      }
      if (role === 'o' || role === 'c') { const o = onward(tag, num, role, after), v = wholly(tag); if (role === 'o' && (tag === 'vi' || tag === 'vt')) return [VERB[tag]!, 1.5]; if (role === 'o' && tag === 'jp') return ['BJ', 0.4]; return v && (!o || v[1] < o[1]) ? v : o; }
      return onward(tag, num, role, after);
    }
    case 'VT': {
      if (tag === 'o') return ['VO', 0]; if (tag === 'q') return ['o|q|sg|', 0]; if ((r = noun('o', tag, '', 0.8))) return tag === 'k' ? ['V', 1.4] : r;
      switch (tag) { case 'r': return ['VT', 0.7]; case 'rp': return ['VT', 0.35]; case 'gt': return ['VT', 0.8]; case 'i': return ['P|v', 1.3]; case 'of': return ['P|v', 1.6]; case 'to': return ['TO', 0.7]; case 'cs': return ['S1', 0.8]; case 'wh': return ['W', 0.5]; case 'c': return ['CV', 1.6]; case 'jp': return ['V', 1.2]; case 'rd': return ['RD|o', 0.6]; case 'nt': return ['VT', 1.5]; case 'be': return ['B|sg', 3]; case 'u': return ['V', 1.8]; case 'th': case 'hr': return ['V', 0.8]; }
      if (subject[tag]) return [subject[tag]![0], 0.9]; if (joined[tag]) return [joined[tag]![0], 0.9]; return null;
    }
    case 'VO': // after "give me", "let it"
      switch (tag) { case 'vi': case 'vt': return [VERB[tag]!, 0.6]; case 'be': return ['B|sg', 0.7]; case 'j': case 'jp': return ['BJ', 0.7]; case 'gt': case 'gi': return [VERB[tag]!, 0.5]; case 'k': return ['V', 0.8]; }
      if ((r = noun('o', tag, '', 1.2))) return [r[0], r[1] + 0.6]; return wholly(tag);
    case 'V': if (tag === 'th' || tag === 'hr') return ['V', 0.2]; return wholly(tag);
    case 'G': case 'GT': if ((r = step(role === 'GT' ? 'VT' : 'V', tag)) && r[1] < 0.9) return r; switch (tag) { case 'n': return ['s|n|sg|', 0.5]; case 'm': return ['s|n|sg|', 0.5]; case 'p': return ['s|n|pl|', 0.4]; } if ((r = predicate(tag, 'sg', 0.3)) && r[1] < 2) return r; return step('V', tag);
    case 'B': {
      if (DET.has(tag) || tag === 'q') return noun('c', tag); if (tag === 'gt' || tag === 'gi') return [VERB[tag]!, 0];
      switch (tag) { case 'j': case 'jp': return ['BJ', 0]; case 'jr': return ['BJ', 0.1]; case 'js': return ['BJ', 0.7]; case 'k': return ['V', 0.05]; case 'i': return ['P|v', 0.1]; case 'of': return ['P|v', 0.9]; case 'nt': return [state, 0.05]; case 'r': return [state, 0.2]; case 'rd': return ['RD|b', 0.05]; case 'rp': return ['V', 0.3]; case 'o': return ['V', 0.9]; case 'to': return ['TO', 0.6]; case 'wh': return ['W', 0.6]; case 'th': case 'hr': return ['V', 0]; case 'cs': return ['S1', 0.9]; case 'n': return ['c|n|sg|', 1.3]; case 'm': return ['c|n|sg|', 0.45]; case 'p': return ['c|n|pl|', stage === 'pl' ? 0.1 : 1.1]; case 'bn': case 'bg': return ['B|sg', 0.8]; }
      return null;
    }
    case 'BJ': switch (tag) { case 'n': case 'm': return ['c|n|sg|', 1.3]; case 'p': return ['c|n|pl|', 0.4]; case 'j': return ['BJ', 1.4]; case 'i': return ['P|v', 0.1]; case 'of': return ['P|v', 0.5]; case 'c': return ['CJ', 0.25]; case 'cn': return ['P|v', 0.3]; case 'to': return ['TO', 0.2]; } return wholly(tag);
    case 'c0': r = noun('c', tag, '', 1); return r ?? step('B|sg', tag);
    case 'BQ': { // is it, are the
      if (tag === 'ss') return ['B|sg', stage === 'sg' ? 0 : 3]; if (tag === 'sp') return ['B|pl', stage === 'pl' ? 0 : 3]; if (tag === 's1') return ['B|sg', stage === '1' ? 0 : 2]; if (tag === 'th') return ['c0', 0]; if (tag === 'nt') return [state, 0.3];
      if (DET.has(tag) || tag === 'q') return noun('b', tag); r = step(`B|${stage}`, tag); return r && [r[0], r[1] + 0.75];
    }
    case 'H': if (tag === 'k') return ['K', 0]; if (tag === 'bn') return ['B|sg', 0]; if (tag === 'r' || tag === 'nt') return ['H', 0.15]; if (tag === 'to') return ['TO', 0.2]; if (tag === 'o') return ['V', 0.3]; r = noun('o', tag, '', 0.9); return r && tag !== 'k' ? [r[0], r[1] + 0.1] : null;
    case 'HQ': if (subject[tag]) return ['H', 0]; r = noun('x', tag); return r && [r[0], r[1] + 0.8];
    case 'K': r = step('VT', tag); { const v = wholly(tag); return v && (!r || v[1] < r[1]) ? v : r; }
    case 'X': case 'TO':
      switch (tag) { case 'vt': case 'vi': return [VERB[tag]!, 0]; case 'be': return ['B|sg', 0]; case 'hp': return ['H', 0.1]; case 'xp': return ['VT', 0.4]; case 'r': return [role, 0.3]; case 'nt': return [role, 0.1]; case 'rp': return [role, 2]; }
      if (role === 'TO') { r = noun('p', tag, 'v'); if (r) return [r[0], r[1] + 0.05]; if (tag === 'o') return ['V', 0.1]; if (tag === 'gt' || tag === 'gi') return [VERB[tag]!, 1]; } return null;
    case 'XQ': if (subject[tag]) return ['X', tag === 'ss' ? 0.1 : 0]; if (tag === 'nt') return ['XQ', 0.2]; if (tag === 'vt' || tag === 'vi') return [VERB[tag]!, 0.9]; if (tag === 'be') return ['B|sg', 0.8]; if (tag === 'th') return ['X', 0.5]; r = noun('x', tag); return r && [r[0], r[1] + 0.15];
    case 'P': {
      const a = stage ?? 'v'; if (tag === 'o') return [a === 'f' ? 'S1' : a === 'v' ? 'V' : `${a[0]}|n|${a.slice(1)}|`, 0]; if (tag === 'gt' || tag === 'gi') return [VERB[tag]!, 0.5]; if (tag === 'i') return [state, 1.1]; if (tag === 'of') return [state, 0.7]; if (tag === 'wh') return ['W', 0.8]; if (tag === 'rp') return [state, 1.5]; if (tag === 'rd') return [state, 1]; if (tag === 'hr' || tag === 'th') return ['V', 0.4]; if (tag === 'sp' && a !== 'f') return ['V', 3];
      return noun('p', tag, a, 0.55);
    }
    case 'C': { // a noun, and another
      if (tag === 'o' || subject[tag]) return [`${stage}|n|pl|${num}`, 0.4]; r = noun(stage, tag, num); if (r && r[0].includes('|n|')) return [`${stage}|n|pl|${num}`, r[1]]; if (r) return r; if (tag === 'vt' || tag === 'vi' || tag === 'zt' || tag === 'zi' || tag === 'dt' || tag === 'di') return [VERB[tag]!, 1]; return null;
    }
    case 'CV': if (['vt', 'vi', 'zt', 'zi', 'dt', 'di', 'gt', 'gi'].includes(tag)) return [VERB[tag]!, 0.1]; r = step('S1', tag); return r && [r[0], r[1] + 0.3];
    case 'CJ': if (tag === 'j' || tag === 'jr' || tag === 'jp' || tag === 'k') return ['BJ', 0]; r = step('CV', tag); return r && [r[0], r[1] + 0.3];
    case 'W': switch (tag) { case 'bs': case 'bw': return ['BQ|sg', 0]; case 'bp': return ['BQ|pl', 0]; case 'x': case 'xd': case 'xp': case 'xs': case 'xn': case 'xsn': case 'xpn': return ['XQ', 0]; case 'to': return ['TO', 0.2]; case 'zt': case 'zi': case 'dt': case 'di': return [VERB[tag]!, 0.5]; case 'j': return ['BJ', 0.7]; case 'nt': return ['W', 0.6]; case 'p': return ['s|n|pl|', 0.4]; } if (subject[tag]) return [subject[tag]![0], 0.15]; if (joined[tag]) return [joined[tag]![0], 0.2]; r = noun('s', tag, '', 0.8); return r && [r[0], r[1] + 0.4];
    case 'TH': case 'HR': if (tag === 'bs' || tag === 'bw' || tag === 'bsn') return ['c0', 0]; if (tag === 'bp' || tag === 'bpn') return ['c0p', 0]; if (role === 'HR' && (tag === 'vt' || tag === 'vi')) return ['INVp', 0.15]; if (role === 'HR' && (tag === 'zt' || tag === 'zi')) return ['INV', 0.15]; if (subject[tag]) return [subject[tag]![0], 0.2]; if (tag === 'x') return ['X', 0.4]; r = step('S1', tag); return r && [r[0], r[1] + 0.7];
    case 'c0p': r = noun('c', tag, '', 2.6); return r ?? step('B|pl', tag);
    case 'INV': case 'INVp': r = noun('o', tag, '', 1); return r ? [r[0], r[1] + (r[0].includes('|sg|') === (role === 'INV') || r[0].includes('|u|') ? 0 : 2.4)] : wholly(tag);
    case 'RD': { // so, very, too
      if (tag === 'j' || tag === 'jr' || tag === 'jp' || tag === 'k') return stage === 'n' ? ['s|j|u|', tag === 'j' ? 0.1 : 0.5] : ['BJ', tag === 'j' || tag === 'jp' ? 0 : 0.4]; if (tag === 'r') return [stage === 'n' ? 'S' : 'V', 0.1]; if (tag === 'tp' || tag === 't') return [`${stage === 'n' ? 's' : 'o'}|d|u|`, 0.6]; if (tag === 'rd') return [state, 0.6]; return null;
    }
  }
  return null;
}
/** What it costs to stop here */
function end(state: string): number {
  const [role = '', stage = ''] = state.split('|');
  switch (role) {
    case 'S': return 1.1; case 'S1': return 3; case 'SUB': return 3.2; case 'OF': return 1.2; case 'VT': return 1.9; case 'VO': case 'V': case 'BJ': return 0; case 'K': return 0.3; case 'G': return 0.7; case 'GT': return 1.1; case 'B': return 2.6; case 'BQ': return 3; case 'H': case 'HQ': return 2.8; case 'X': case 'XQ': case 'TO': return 2.4; case 'P': return stage === 'v' ? 2 : 2.4; case 'C': case 'CV': case 'CJ': return 3.4; case 'W': return 2; case 'TH': case 'HR': return 1.4; case 'INV': case 'INVp': return 1.6; case 'c0': case 'c0p': return 2.6; case 'RD': return 2.6;
  }
  if (stage[0] === 'd') return 3.4; if (stage === 'j') return role === 's' ? 1.5 : 1.3; if (role === 'o' || role === 'c') return 0; if (role === 'p') return state.endsWith('v') ? 0 : state.endsWith('f') ? 0.7 : /\|[oc][a-z1]+$/.test(state) ? 0 : 0.35; if (role === 'b') return 0.35; if (role === 'x') return 2.6; return 0.35;
}

/** Every state the grammar can reach, as tables: next[state * tags + tag], cost[same], end[state], and which sound the next word must begin with (1 a consonant, 2 a vowel) */
export function tables() {
  const names = Object.keys(TAGS), index = new Map([['S', 0]]), list = ['S'], next: number[] = [], cost: number[] = [];
  for (let s = 0; s < list.length; s++) {
    for (const tag of names) {
      let r = step(list[s]!, tag); if (!r) { r = step('S1', tag); r = r ? [r[0], r[1] * 0.5 + WRONG] : ['V', WRONG + 1]; }
      if (!index.has(r[0])) { index.set(r[0], list.length); list.push(r[0]); } next.push(index.get(r[0])!); cost.push(r[1]);
    }
  }
  return { states: list, tags: names.length, next: Uint16Array.from(next), cost: Float32Array.from(cost), end: Float32Array.from(list.map(end)), sound: Uint8Array.from(list.map((s) => (s.includes('|da|') ? 1 : s.includes('|dn|') ? 2 : 0))) };
}
/** Whether a word is said with a vowel first */
export const vowel = (w: string): boolean => (/^(hour|honest|honou?r|heir)/.test(w) ? true : /^(uni([^mn]|que)|use|usu|uti|eu|one|once|ewe|u$|ura)/.test(w) ? false : /^[aeiou]/.test(w));
