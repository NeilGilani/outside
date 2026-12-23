// Keeps each real object as one thing over time, and decides how sure the app is allowed to sound about it.
import type { Box, Det, Kind, Trust } from './types.ts';
export interface Track { id: number; kind: Kind; label: string; box: Box; show: Box; p: number; hits: number; agree: number; miss: number; born: number; last: number; poly?: number[]; polyBox?: Box; exact?: boolean; asked?: boolean; place?: string; n: number; fade: number }
const over = (a: Box, b: Box) => { const w = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2), h = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2); return w <= 0 || h <= 0 ? 0 : w * h / (a.w * a.h + b.w * b.h - w * h); };
/** how much of the smaller box lies in the other */
const inside = (a: Box, b: Box) => { const w = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2), h = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2); return w <= 0 || h <= 0 ? 0 : w * h / Math.min(a.w * a.h, b.w * b.h); };
const like = (a: Box, b: Box) => over(a, b) + Math.max(0, .5 - Math.hypot((a.x - b.x) / (a.w + b.w), (a.y - b.y) / (a.h + b.h))) * .7;
const union = (a: Box, b: Box): Box => { const x0 = Math.min(a.x - a.w / 2, b.x - b.w / 2), x1 = Math.max(a.x + a.w / 2, b.x + b.w / 2), y0 = Math.min(a.y - a.h / 2, b.y - b.h / 2), y1 = Math.max(a.y + a.h / 2, b.y + b.h / 2); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }; };
/** a row of café chairs is one place to sit, not nine */
export function gather(D: Det[]): Det[] {
  const c = D.filter(d => d.kind === 'chair'), out = D.filter(d => d.kind !== 'chair'); const used = new Set<Det>();
  for (const d of c) { if (used.has(d)) continue; const g = [d]; used.add(d); for (let i = 0; i < g.length; i++) for (const e of c) if (!used.has(e)) { const a = g[i].box, b = e.box; if (Math.abs(a.x - b.x) < (a.w + b.w) * .85 && Math.abs(a.y - b.y) < (a.h + b.h) * .6 && Math.max(a.h, b.h) < 2.4 * Math.min(a.h, b.h)) { used.add(e); g.push(e); } }
    out.push(g.length === 1 ? { ...d, n: 1 } : { kind: 'chair', label: 'Chairs', n: g.length, p: Math.max(...g.map(q => q.p)), box: g.map(q => q.box).reduce(union) }); }
  return out;
}
/** things the camera alone may call by name; everything else is a question */
export function trustOf(t: Track): Trust | null {
  if (t.hits < 3) return null; if (t.kind === 'door') return 'unsure';
  if (t.kind === 'stairs' || t.kind === 'escalator') return t.hits >= 4 && t.p > .58 ? 'seen' : t.p > .42 ? 'unsure' : null;
  if (t.kind === 'cover') return t.hits >= 4 && (t.p > .62 || t.agree >= 2) ? 'seen' : 'unsure';
  return (t.hits >= 5 && t.p > .56) || (t.agree >= 3 && t.p > .42) ? 'seen' : t.p > .38 ? 'unsure' : null;
}
export class Tracker {
  all: Track[] = []; private next = 1;
  /** the camera moved: everything moves with it until the next look */
  shift(dx: number, dy: number, k = 1) { for (const t of this.all) for (const b of [t.box, t.show]) { b.x = .5 + (b.x - .5) * k + dx; b.y = .5 + (b.y - .5) * k + dy; b.w *= k; b.h *= k; } }
  /** one look from one model. `kinds` are the kinds that model can see, so silence about others means nothing */
  look(D: Det[], kinds: Kind[], now: number) {
    const mine = this.all.filter(t => kinds.includes(t.kind)), pairs: [number, Track, Det][] = []; for (const t of mine) for (const d of D) if (d.kind === t.kind) { const s = like(t.box, d.box); if (s > .14) pairs.push([s, t, d]); }
    pairs.sort((a, b) => b[0] - a[0]); const T = new Set<Track>(), U = new Set<Det>();
    for (const [, t, d] of pairs) { if (T.has(t) || U.has(d)) continue; T.add(t); U.add(d); t.box = { ...d.box }; t.p += (d.p - t.p) * (t.hits < 4 ? .5 : .25); t.hits++; t.miss = 0; t.last = now; t.n = Math.max(t.n, d.n ?? 1); if (d.agree) t.agree++; if (d.label) t.label = d.label; if (d.poly?.length && !t.exact) { t.poly = d.poly; t.polyBox = { ...d.box }; } }
    for (const t of mine) if (!T.has(t)) t.miss++;
    for (const d of D) if (!U.has(d)) this.all.push({ id: this.next++, kind: d.kind, label: d.label ?? '', box: { ...d.box }, show: { ...d.box }, p: d.p, hits: 1, agree: d.agree ? 1 : 0, miss: 0, born: now, last: now, poly: d.poly, polyBox: d.poly ? { ...d.box } : undefined, n: d.n ?? 1, fade: 0 });
    // the same bench found twice is still one bench: the longer-known one stays
    const twin = new Set<Track>(); for (const a of this.all) for (const b of this.all) if (a !== b && a.kind === b.kind && !twin.has(a) && !twin.has(b) && inside(a.box, b.box) > .55) twin.add(a.hits > b.hits || a.hits === b.hits && a.id < b.id ? b : a);
    this.all = this.all.filter(t => !twin.has(t) && t.miss < (t.hits > 5 ? 7 : t.hits > 2 ? 4 : 2) && t.show.x > -.5 && t.show.x < 1.5 && t.show.y < 1.8);
  }
  /** called every drawn frame: glide to where the last look put things */
  glide(dt: number) { const k = 1 - Math.exp(-dt * 14); for (const t of this.all) { for (const q of ['x', 'y', 'w', 'h'] as const) t.show[q] += (t.box[q] - t.show[q]) * k; t.fade += ((trustOf(t) && t.miss < 2 ? 1 : 0) - t.fade) * (1 - Math.exp(-dt * 8)); } }
}
/** outline points moved to where the object is now; points come as [x,y,...] in picture fractions */
export function placed(t: Track): number[] | null { if (!t.poly?.length || !t.polyBox) return null; const a = t.polyBox, b = t.show, o = new Array<number>(t.poly.length); for (let i = 0; i < o.length; i += 2) { o[i] = b.x + (t.poly[i] - a.x) * b.w / a.w; o[i + 1] = b.y + (t.poly[i + 1] - a.y) * b.h / a.h; } return o; }

/** how far the picture moved between two small grey frames, as fractions of the picture */
export function shiftOf(a: Uint8Array, b: Uint8Array, W: number, H: number, R = 5): [number, number, number] {
  let bx = 0, by = 0, top = 1e12; const at = (dx: number, dy: number) => { let s = 0, n = 0; for (let y = R + 1; y < H - R - 1; y += 1) for (let x = R + 1 + (y & 1); x < W - R - 1; x += 2) { s += Math.abs(a[y * W + x] - b[(y + dy) * W + x + dx]); n++; } return s / n; };
  const C = new Map<string, number>(), c = (x: number, y: number) => { const k = x + ',' + y; let v = C.get(k); if (v === undefined) { v = Math.abs(x) > R || Math.abs(y) > R ? 1e9 : at(x, y); C.set(k, v); } return v; };
  for (const [x, y] of [[0, 0], [-3, 0], [3, 0], [0, -3], [0, 3]]) { const v = c(x, y); if (v < top) { top = v; bx = x; by = y; } }
  for (let go = 0; go < 12; go++) { let mx = bx, my = by; for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const v = c(bx + x, by + y); if (v < top) { top = v; mx = bx + x; my = by + y; } } if (mx === bx && my === by) break; bx = mx; by = my; }
  const sub = (l: number, m: number, r: number) => { const d = l - 2 * m + r; return l > 1e8 || r > 1e8 || d <= 0 ? 0 : Math.max(-.5, Math.min(.5, (l - r) / (2 * d))); }; if (top > 34) return [0, 0, top];
  return [(bx + sub(c(bx - 1, by), top, c(bx + 1, by))) / W, (by + sub(c(bx, by - 1), top, c(bx, by + 1))) / H, top];
}
