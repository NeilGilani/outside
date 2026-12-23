// Turns a soft mask into one smooth closed outline.
export const OUT_N = 180;
export function outline(mask: Float32Array, w: number, h: number, keep: { x0: number; y0: number; x1: number; y1: number }): number[] {
  // work on a small blurred grid around the person: quick, and it removes the ragged mask edge
  const px = Math.max(1, Math.round(Math.max(keep.x1 - keep.x0, keep.y1 - keep.y0) / 170));
  const X0 = Math.max(0, Math.floor(keep.x0 / px) - 3), Y0 = Math.max(0, Math.floor(keep.y0 / px) - 3);
  const X1 = Math.min(Math.floor(w / px), Math.ceil(keep.x1 / px) + 3), Y1 = Math.min(Math.floor(h / px), Math.ceil(keep.y1 / px) + 3);
  const W = X1 - X0 + 2, H = Y1 - Y0 + 2; if (W < 8 || H < 8) return [];
  let g: Float32Array = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    let s = 0, n = 0; const bx = (X0 + x - 1) * px, by = (Y0 + y - 1) * px;
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) { const k = (by + j) * w + bx + i; if (k < mask.length) { s += mask[k]; n++; } }
    g[y * W + x] = n ? s / n : 0;
  }
  for (let pass = 0; pass < 2; pass++) g = blur(g, W, H);
  for (let x = 0; x < W; x++) g[x] = g[(H - 1) * W + x] = 0; for (let y = 0; y < H; y++) g[y * W] = g[y * W + W - 1] = 0;
  const loop = longest(march(g, W, H, .5)); if (loop.length < 20) return [];
  const pts = resample(loop, OUT_N), out: number[] = [];
  for (const [x, y] of pts) out.push((X0 + x - 1 + .5) * px / h, (Y0 + y - 1 + .5) * px / h);
  return out;
}
function blur(a: Float32Array, W: number, H: number) {
  const b = new Float32Array(W * H), c = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 1; x < W - 1; x++) b[y * W + x] = (a[y * W + x - 1] + 2 * a[y * W + x] + a[y * W + x + 1]) / 4;
  for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) c[y * W + x] = (b[(y - 1) * W + x] + 2 * b[y * W + x] + b[(y + 1) * W + x]) / 4;
  return c;
}
type P = [number, number];
function march(g: Float32Array, W: number, H: number, iso: number): P[][] {
  // each cell edge is visited once per direction, so following "next" walks a closed loop
  const next = new Map<number, number>(), at = new Map<number, P>();
  const eh = (x: number, y: number) => 2 * (y * W + x), ev = (x: number, y: number) => 2 * (y * W + x) + 1;
  const put = (k: number, x0: number, y0: number, a: number, x1: number, y1: number, b: number) => { const t = (iso - a) / (b - a); at.set(k, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]); };
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const a = g[y * W + x], b = g[y * W + x + 1], c = g[(y + 1) * W + x + 1], d = g[(y + 1) * W + x];
    const m = +(a > iso) | (+(b > iso) << 1) | (+(c > iso) << 2) | (+(d > iso) << 3); if (!m || m === 15) continue;
    const T = eh(x, y), R = ev(x + 1, y), B = eh(x, y + 1), L = ev(x, y);
    if ((a > iso) !== (b > iso)) put(T, x, y, a, x + 1, y, b); if ((b > iso) !== (c > iso)) put(R, x + 1, y, b, x + 1, y + 1, c);
    if ((d > iso) !== (c > iso)) put(B, x, y + 1, d, x + 1, y + 1, c); if ((a > iso) !== (d > iso)) put(L, x, y, a, x, y + 1, d);
    const link: Record<number, [number, number][]> = { 1: [[L, T]], 2: [[T, R]], 3: [[L, R]], 4: [[R, B]], 5: [[L, T], [R, B]], 6: [[T, B]], 7: [[L, B]], 8: [[B, L]], 9: [[B, T]], 10: [[T, R], [B, L]], 11: [[B, R]], 12: [[R, L]], 13: [[R, T]], 14: [[T, L]] };
    for (const [f, t] of link[m]) next.set(f, t);
  }
  const loops: P[][] = [];
  while (next.size) { const s = next.keys().next().value as number; let k: number | undefined = s; const l: P[] = []; while (k !== undefined && next.has(k)) { l.push(at.get(k)!); const n: number = next.get(k)!; next.delete(k); k = n; } loops.push(l); }
  return loops;
}
const area = (l: P[]) => Math.abs(l.reduce((s, [x, y], i) => { const [a, b] = l[(i + 1) % l.length]; return s + x * b - a * y; }, 0)) / 2;
const longest = (L: P[][]) => L.reduce((m, l) => area(l) > area(m) ? l : m, [] as P[]);
function resample(l: P[], n: number): P[] {
  // start at the highest point, so outlines from neighbouring frames line up point for point
  let s = 0; l.forEach((p, i) => { if (p[1] < l[s][1]) s = i; }); const q = [...l.slice(s), ...l.slice(0, s), l[s]];
  const d = [0]; for (let i = 1; i < q.length; i++) d.push(d[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
  const out: P[] = []; let j = 0; for (let i = 0; i < n; i++) { const t = d[d.length - 1] * i / n; while (d[j + 1] < t) j++; const f = (t - d[j]) / Math.max(1e-9, d[j + 1] - d[j]); out.push([q[j][0] + (q[j + 1][0] - q[j][0]) * f, q[j][1] + (q[j + 1][1] - q[j][1]) * f]); }
  return out;
}
