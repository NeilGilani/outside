// The seeing part. Three open models run on this device, off the main thread, so nothing the camera sees is ever sent anywhere.
//   things: finds benches, chairs, awnings, cones and people     (D-FINE S, Objects365)
//   scene:  labels every part of the picture, which is how stairs, doors, sky and ceilings are found   (EfficientViT B2, ADE20K)
//   cut:    traces one object exactly     (SlimSAM)
import * as ort from 'onnxruntime-web/webgpu';
import { outline } from './outline.ts';
import type { Det, Kind, Scene } from './types.ts';

type In = { do: 'load'; base: string; cut: boolean; cpu: boolean } | { do: 'things' | 'scene'; id: number; pic: ImageBitmap } | { do: 'cut'; id: number; pic: ImageBitmap; pts: number[]; lab: number[]; box: number[] };
const post = (m: object, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
let things: ort.InferenceSession, scene: ort.InferenceSession, enc: ort.InferenceSession | null = null, dec: ort.InferenceSession | null = null, gpu = false, busy = 0;

/** models are kept on the device after the first visit, so the app also works with no signal */
async function bytes(url: string, tell: (n: number) => void) {
  const box = 'caches' in self ? await caches.open('outside-models-1').catch(() => null) : null, had = await box?.match(url);
  if (had) { const b = await had.arrayBuffer(); tell(b.byteLength); return b; }
  const r = await fetch(url); if (!r.ok || !r.body) throw new Error('Could not load ' + url); const rd = r.body.getReader(), parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; tell(n); }
  const all = new Uint8Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  box?.put(url, new Response(all.slice(0), { headers: { 'content-type': 'application/octet-stream' } })).catch(() => { }); return all.buffer as ArrayBuffer;
}
async function load(base: string, wantCut: boolean, noGPU: boolean) {
  // the runtime itself, then the models. All of it is kept, so the second visit needs no signal at all
  ort.env.wasm.wasmBinary = await bytes(new URL('ort/ort-wasm-simd-threaded.asyncify.wasm', base).href, n => post({ is: 'loading', done: .25 * Math.min(1, n / 28747730) })); ort.env.logLevel = 'error'; 
  const ad = await (navigator as Navigator & { gpu?: GPU }).gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null); gpu = !noGPU && !!ad && ad.features.has('shader-f16'); ort.env.wasm.numThreads = !gpu && self.crossOriginIsolated ? Math.min(4, Math.ceil((navigator.hardwareConcurrency || 2) / 2)) : 1;
  const open = async (f: string, share: number, from: number, size: number) => {
    const b = await bytes(new URL(`models/${f}.onnx`, base).href, n => post({ is: 'loading', done: from + share * .8 * Math.min(1, n / size) }));
    const s = await ort.InferenceSession.create(b, { executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all' }); post({ is: 'loading', done: from + share }); return s;
  };
  things = await open('things', .33, .25, 21427122); await run(things, 'pixel_values', new Float32Array(3 * 640 * 640), 640);
  scene = await open('scene', .4, .58, 30693248); await run(scene, 'x', new Float32Array(3 * 512 * 512), 512);
  busy = performance.now(); post({ is: 'ready', gpu });
  if (gpu && wantCut) void extra(base);
}
/** Exact outlines are an extra, and getting them ready takes a few seconds. The download never waits in line with the camera's looks, and the slow start waits until nobody is scanning, so the camera is never left blind. They need a graphics chip; without one the app uses the scene labels for shape */
async function extra(base: string) {
  try {
    const [a, b] = [await bytes(new URL('models/cut-enc.onnx', base).href, () => { }), await bytes(new URL('models/cut-dec.onnx', base).href, () => { })]; while (performance.now() - busy < 4000) await new Promise(r => setTimeout(r, 500));
    await (line = line.then(async () => {
      try { post({ is: 'cut-starting' }); const o: ort.InferenceSession.SessionOptions = { executionProviders: ['webgpu', 'wasm'], graphOptimizationLevel: 'all' }; enc = await ort.InferenceSession.create(a, o); dec = await ort.InferenceSession.create(b, o); await cut(blank(), [.5, .5], [1], [.5, .5, .5, .5]); /* the first run is slow while the chip prepares, so it happens here and not on the walk */ }
      catch (e) { console.warn('Exact outlines are off:', e); enc = dec = null; } post({ is: 'cut-ready' });
    }));
  } catch (e) { console.warn('Exact outlines are off:', e); }
}
const run = (s: ort.InferenceSession, name: string, d: Float32Array, n: number) => s.run({ [name]: new ort.Tensor('float32', d, [1, 3, n, n]) });

const blank = () => { const c = new OffscreenCanvas(8, 8); c.getContext('2d')!.fillRect(0, 0, 8, 8); return c.transferToImageBitmap(); };
const pads = new Map<number, OffscreenCanvasRenderingContext2D>();
function pixels(pic: ImageBitmap, n: number, mean = [0, 0, 0], std = [1, 1, 1], lift = true) {
  let g = pads.get(n); if (!g) { g = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!; pads.set(n, g); }
  g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, n, n); pic.close(); const d = g.getImageData(0, 0, n, n).data, N = n * n, a = new Float32Array(N * 3);
  // at night the picture is gently brightened before anything looks at it
  let sum = 0, c0 = 0; for (let y = 0; y < n; y += 5) for (let x = n >> 2; x < n * .75; x += 5) { const i = (y * n + x) * 4; sum += d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; c0++; } const m = sum / c0, k = lift && m < 62 ? Math.min(.75, .45 + m / 200) : 1;
  const T = new Float32Array(256); for (let i = 0; i < 256; i++) T[i] = k === 1 ? i / 255 : Math.pow(i / 255, k);
  for (let c = 0; c < 3; c++) { const M = mean[c], S = 1 / std[c]; for (let i = 0, j = c * N; i < N; i++, j++) a[j] = (T[d[i * 4 + c]] - M) * S; } return a;
}

// the few Objects365 labels that matter on a walk, and how sure the model has to be before it is even mentioned
const WANT: Record<number, [Kind | 'person', number, string]> = { 1: ['person', .45, ''], 3: ['chair', .45, 'Chair'], 48: ['chair', .5, 'Stool'], 51: ['bench', .5, 'Sofa'], 25: ['bench', .32, 'Bench'], 75: ['cover', .42, 'Awning'], 78: ['cover', .5, 'Canopy'], 67: ['block', .45, 'Cone'], 253: ['block', .5, 'Barrier'] };
const KEYS = Object.keys(WANT).map(Number), logit = (p: number) => Math.log(p / (1 - p)), LOW = KEYS.map(k => logit(WANT[k][1]));
async function seeThings(pic: ImageBitmap) {
  const r = await run(things, 'pixel_values', pixels(pic, 640), 640), L = r.logits.data as Float32Array, B = r.pred_boxes.data as Float32Array, out: Det[] = []; let people = 0; const who: number[][] = [];
  for (let q = 0; q < 300; q++) {
    let best = -1, top = -9; for (let i = 0; i < KEYS.length; i++) { const v = L[q * 366 + KEYS[i]]; if (v > LOW[i] && v > top) { top = v; best = i; } } if (best < 0) continue;
    let any = -9; for (let c = 1; c < 366; c++) if (L[q * 366 + c] > any) any = L[q * 366 + c]; if (any > top + .4) continue;      // it looks more like something else
    const [kind, , label] = WANT[KEYS[best]], p = 1 / (1 + Math.exp(-top)), box = { x: B[q * 4], y: B[q * 4 + 1], w: B[q * 4 + 2], h: B[q * 4 + 3] };
    if (kind === 'person') { people++; who.push([box.x, box.y, box.w, box.h]); } else out.push({ kind, box, p, label });
  }
  // the same thing found twice
  out.sort((a, b) => b.p - a.p); const keep: Det[] = []; for (const d of out) if (!keep.some(k => iou(k.box, d.box) > .55)) keep.push(d); return { dets: keep, people, who };
}
const iou = (a: Det['box'], b: Det['box']) => { const w = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2), h = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2); if (w <= 0 || h <= 0) return 0; return w * h / (a.w * a.h + b.w * b.h - w * h); };

const G = 64, GG = G * G, enum_ = { seat: 0, stairs: 1, escalator: 2, cover: 3, ceiling: 4, door: 5, rail: 6, path: 7, road: 8, sky: 9, person: 10, water: 11, fence: 12, ground: 13 } as const;
const PARTS: [keyof typeof enum_, Kind, number, number][] = [['stairs', 'stairs', .006, .36], ['escalator', 'escalator', .008, .4], ['cover', 'cover', .014, .42], ['door', 'door', .014, .46]];
async function seeScene(pic: ImageBitmap) {
  const r = await run(scene, 'x', pixels(pic, 512), 512), Y = r.y.data as Float32Array, win = new Int8Array(GG); const share = new Float32Array(14);
  for (let i = 0; i < GG; i++) { let b = -1, t = .34; for (let c = 0; c < 14; c++) { const v = Y[c * GG + i]; if (v > t) { t = v; b = c; } } win[i] = b; if (b >= 0) share[b] += 1 / GG; }
  const dets: Det[] = [];
  for (const [g, kind, min, sure] of PARTS) {
    const c = enum_[g], seen = new Uint8Array(GG);
    for (let s = 0; s < GG; s++) {
      if (win[s] !== c || seen[s]) continue; const q = [s]; seen[s] = 1; let p = 0, x0 = G, x1 = 0, y0 = G, y1 = 0;
      for (let k = 0; k < q.length; k++) { const i = q[k], x = i % G, y = i / G | 0; p += Y[c * GG + i]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const j of [x > 0 ? i - 1 : -1, x < G - 1 ? i + 1 : -1, i - G, i + G]) if (j >= 0 && j < GG && !seen[j] && win[j] === c) { seen[j] = 1; q.push(j); } }
      if (q.length / GG < min || p / q.length < sure) continue;
      dets.push({ kind, p: p / q.length, box: { x: (x0 + x1 + 1) / 2 / G, y: (y0 + y1 + 1) / 2 / G, w: (x1 - x0 + 1) / G, h: (y1 - y0 + 1) / G }, poly: trace(Y, c, q) });
    }
  }
  const s: Scene = { sky: share[9], ceiling: share[4], cover: share[3], path: share[7] + share[13], people: share[10], rail: share[6] > .004, seat: Y.slice(0, GG) }; return { dets, scene: s, map: win };
}
/** the outline of one labelled area, smoothed up from the model's coarse grid */
function trace(Y: Float32Array, c: number, cells: number[]) {
  const N = 192, k = N / G, a = new Float32Array(GG), m = new Float32Array(N * N); for (const i of cells) { a[i] = Math.max(.55, Y[c * GG + i]); for (const j of [i - 1, i + 1, i - G, i + G]) if (j >= 0 && j < GG && !a[j]) a[j] = Math.min(.45, Y[c * GG + j]); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = Math.max(0, Math.min(G - 1.001, (x + .5) / k - .5)), v = Math.max(0, Math.min(G - 1.001, (y + .5) / k - .5)), i = u | 0, j = v | 0, f = u - i, g = v - j; m[y * N + x] = (a[j * G + i] * (1 - f) + a[j * G + i + 1] * f) * (1 - g) + (a[(j + 1) * G + i] * (1 - f) + a[(j + 1) * G + i + 1] * f) * g; }
  return outline(m, N, N, { x0: 0, y0: 0, x1: N, y1: N });
}
/** a trace is only used when it fits its box and has a clean edge. Otherwise the loose loop stays */
const tidy = (p: number[], box: number[]) => { const [w, h, full, edge] = clean(p, box); return w > .78 && h > .78 && full > .8 && edge < 1.2; };
/** how well an outline fills its box, how solid it is, and how ragged its edge is */
function clean(p: number[], [, , bw, bh]: number[]) {
  const n = p.length / 2; if (n < 20) return [0, 0, 0, 9]; let a = 0, len = 0, x0 = 1, x1 = 0, y0 = 1, y1 = 0; const q: [number, number][] = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, x = p[i * 2], y = p[i * 2 + 1], X = p[j * 2], Y = p[j * 2 + 1]; a += x * Y - X * y; len += Math.hypot(X - x, Y - y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); q.push([x, y]); }
  q.sort((m, k) => m[0] - k[0] || m[1] - k[1]); const half = (L: [number, number][]) => { const H: [number, number][] = []; for (const c of L) { while (H.length > 1) { const [m, k] = H.slice(-2); if ((k[0] - m[0]) * (c[1] - m[1]) - (k[1] - m[1]) * (c[0] - m[0]) > 0) break; H.pop(); } H.push(c); } return H.slice(0, -1); }, hull = [...half(q), ...half([...q].reverse())]; let ha = 0, hl = 0; hull.forEach((m, i) => { const k = hull[(i + 1) % hull.length]; ha += m[0] * k[1] - k[0] * m[1]; hl += Math.hypot(k[0] - m[0], k[1] - m[1]); });
  return [(x1 - x0) / bw, (y1 - y0) / bh, Math.abs(a / ha), len / hl];
}
/** traces the one thing at these points; returns nothing rather than a bad outline */
async function cut(pic: ImageBitmap, pts: number[], lab: number[], box: number[]) {
  if (!enc || !dec) { pic.close(); return []; }
  const e = await run(enc, 'pixel_values', pixels(pic, 1024, [.485, .456, .406], [.229, .224, .225]), 1024);
  const r = await dec.run({ input_points: new ort.Tensor('float32', new Float32Array(pts.map(v => v * 1024)), [1, 1, lab.length, 2]), input_labels: new ort.Tensor('int64', BigInt64Array.from(lab.map(BigInt)), [1, 1, lab.length]), image_embeddings: e.image_embeddings, image_positional_embeddings: e.image_positional_embeddings });
  const M = r.pred_masks.data as Float32Array, Q = r.iou_scores.data as Float32Array, [bx, by, bw, bh] = box; let best = -1, top = .34, soft: Float32Array | null = null;
  for (let c = 0; c < Q.length; c++) {
    let x0 = 256, x1 = 0, y0 = 256, y1 = 0, n = 0, out = 0; for (let i = 0; i < 65536; i++) if (M[c * 65536 + i] > 0) { const x = i & 255, y = i >> 8; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (Math.abs(x / 256 - bx) > bw * .56 || Math.abs(y / 256 - by) > bh * .56) out++; }
    if (n < 90) continue; const s = iou({ x: (x0 + x1) / 512, y: (y0 + y1) / 512, w: (x1 - x0) / 256, h: (y1 - y0) / 256 }, { x: bx, y: by, w: bw, h: bh }) * .8 + Q[c] * .25 - out / n * .9; if (s > top) { top = s; best = c; }
  }
  if (best >= 0) { soft = new Float32Array(65536); for (let i = 0; i < 65536; i++) soft[i] = 1 / (1 + Math.exp(-M[best * 65536 + i])); } const line = soft ? outline(soft, 256, 256, { x0: 0, y0: 0, x1: 256, y1: 256 }) : []; return best >= 0 && Q[best] > .88 && tidy(line, box) ? line : [];
}

// one job at a time, in order
let line: Promise<unknown> = Promise.resolve();
// the runtime starts this same file again for each extra processor core; those copies must keep their own messages
if (self.name !== 'em-pthread') self.onmessage = (e: MessageEvent<In>) => {
  const m = e.data; busy = performance.now(); line = line.then(async () => {
    const t = performance.now();
    try {
      if (m.do === 'load') await load(m.base, m.cut, m.cpu);
      else if (m.do === 'things') post({ is: 'things', id: m.id, ...await seeThings(m.pic), ms: performance.now() - t });
      else if (m.do === 'scene') { const r = await seeScene(m.pic); post({ is: 'scene', id: m.id, ...r, ms: performance.now() - t }); }
      else if (m.do === 'cut') post({ is: 'cut', id: m.id, poly: await cut(m.pic, m.pts, m.lab, m.box), ms: performance.now() - t });
    } catch (x) { post({ is: 'error', of: m.do, id: 'id' in m ? m.id : 0, why: String((x as Error)?.message ?? x) }); }
  });
};
