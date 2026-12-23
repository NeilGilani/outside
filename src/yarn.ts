// Draws real-looking yarn along any line: two plies twisted together, a few loose fibres, and a shadow.
export const AMBER = '#eaa02f', PALE = '#b9c9ea', INK = '#1b2a50';
const shade = (hex: string, f: number) => { const n = parseInt(hex.slice(1), 16), c = (s: number) => { const v = (n >> s) & 255; return Math.round(f < 1 ? v * f : v + (255 - v) * (f - 1)); }; return `rgb(${c(16)},${c(8)},${c(0)})`; };
const cache = new Map<string, HTMLCanvasElement[]>();
/** one short piece of ply, painted once and then stamped along the line */
function ply(color: string, w: number) {
  const k = color + w, hit = cache.get(k); if (hit) return hit; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, out: HTMLCanvasElement[] = [];
  for (let i = 0; i < 4; i++) { const S = Math.ceil(w * 3), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!; g.translate(S / 2, S / 2); g.lineCap = 'round';
    g.strokeStyle = shade(color, 1.15); g.globalAlpha = .3; g.lineWidth = Math.max(.5, w * .035); for (let h = 0; h < 3; h++) { const a = (rnd() - .5) * 2.6 + (rnd() < .5 ? Math.PI / 2 : -Math.PI / 2), r = w * (.55 + rnd() * .5); g.beginPath(); g.moveTo(Math.cos(a) * w * .3, Math.sin(a) * w * .3); g.quadraticCurveTo(Math.cos(a + .3) * r * .8, Math.sin(a + .3) * r * .8, Math.cos(a + .1 + rnd() * .5) * r, Math.sin(a + .1) * r); g.stroke(); } g.globalAlpha = 1;
    g.rotate(.62); const L = g.createLinearGradient(0, -w * .3, 0, w * .3); L.addColorStop(0, shade(color, 1.42)); L.addColorStop(.38, color); L.addColorStop(1, shade(color, .52)); g.fillStyle = L; g.beginPath(); g.ellipse(0, 0, w * .62, w * .27, 0, 0, 7); g.fill();
    g.lineWidth = Math.max(.4, w * .04); for (let f = -2; f <= 2; f++) { g.strokeStyle = f % 2 ? shade(color, .72) : shade(color, 1.3); g.globalAlpha = .38; g.beginPath(); g.ellipse(0, f * w * .075, w * .54, w * .05, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke(); } out.push(c); }
  cache.set(k, out); return out;
}
export interface Yarn { color?: string; w: number; from?: number; to?: number; loose?: boolean; shadow?: number; closed?: boolean; squash?: number }
/** pts is [x,y,x,y,...] in the context's own pixels. Returns the length and where the drawn end is */
export function strand(g: CanvasRenderingContext2D, pts: ArrayLike<number>, o: Yarn): { len: number; end: [number, number, number] } {
  const { w, color = AMBER, from = 0, to = 1, loose = false, shadow = .3 } = o, n = pts.length >> 1, m = o.closed ? n + 1 : n, D = new Float32Array(m); if (n < 2) return { len: 0, end: [pts[0] ?? 0, pts[1] ?? 0, 0] };
  const X = (i: number) => pts[(i % n) * 2], Y = (i: number) => pts[(i % n) * 2 + 1]; for (let i = 1; i < m; i++) D[i] = D[i - 1] + Math.hypot(X(i) - X(i - 1), Y(i) - Y(i - 1)); const L = D[m - 1], a = L * from, b = L * to, on = w * 3.4, off = w * 2.4;
  if (shadow > 0) { g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; if (loose) g.setLineDash([on, off + w * .2]); for (const [f, k, up] of [[1.5, .35, .42], [1.05, .75, .3]]) { g.strokeStyle = `rgba(14,22,54,${shadow * k})`; g.lineWidth = w * f; g.beginPath(); let begun = false; for (let i = 0; i < m; i++) { if (D[i] < a || D[i] > b) continue; begun ? g.lineTo(X(i), Y(i) + w * up) : g.moveTo(X(i), Y(i) + w * up); begun = true; } g.stroke(); } g.restore(); }
  const P = ply(color, Math.max(3, Math.round(w * 2) / 2)), S = P[0].width, step = w * .40, T = g.getTransform(); let j = 1, x = X(0), y = Y(0), th = 0, c = 0;
  for (let s = a; s <= b; s += step, c++) { while (j < m - 1 && D[j] < s) j++; const f = (s - D[j - 1]) / Math.max(1e-6, D[j] - D[j - 1]); x = X(j - 1) + (X(j) - X(j - 1)) * f; y = Y(j - 1) + (Y(j) - Y(j - 1)) * f; if (loose && (s - a) % (on + off) > on) continue; th = Math.atan2(Y(j) - Y(j - 1), X(j) - X(j - 1)); const C = Math.cos(th), Q = Math.sin(th); g.transform(C, Q, -Q, C, x, y); g.drawImage(P[c & 3], -S / 2, -S / 2); g.setTransform(T); }
  return { len: L, end: [x, y, th] };
}
/** a rounded, softly uneven loop around a box, sampled the same way as a traced outline so one can become the other */
export function lasso(x: number, y: number, w: number, h: number, n: number, seed = 0): number[] {
  const o: number[] = []; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), p = .62, k = 1 + .02 * Math.sin(a * 3 + seed) + .015 * Math.sin(a * 5 + seed * 2); o.push(x + Math.sign(c) * Math.abs(c) ** p * w * .54 * k, y + Math.sign(s) * Math.abs(s) ** p * h * .54 * k); } return o;
}
/** makes a traced outline run clockwise from the top, like the loop */
export function clockwise(p: number[]) { let A = 0; const n = p.length; for (let i = 0; i < n; i += 2) A += p[i] * p[(i + 3) % n] - p[(i + 2) % n] * p[i + 1]; if (A > 0) return p; const o = [p[0], p[1]]; for (let i = n - 2; i > 0; i -= 2) o.push(p[i], p[i + 1]); return o; }
