// Runs the camera: hands frames to the worker, keeps outlines on their objects while the phone moves, and says what was found.
import type { Box, Det, Scene } from './types.ts';
import { Tracker, gather, shiftOf, trustOf } from './track.ts';
type Msg = { is: string; id: number; done: number; dets: Det[]; people: number; who: number[][]; scene: Scene; map: Int8Array; poly: number[]; ms: number; gpu: boolean; of: string; why: string };
export type LoadState = { done: number; ready: boolean; error?: string };
const FLAG = 'outside-cut', EYES = 'outside-eyes';

let worker: Worker | null = null, state: LoadState = { done: 0, ready: false }, cutReady = false, onGPU = false; const watchers = new Set<(s: LoadState) => void>(), waiting = new Map<number, (m: Msg) => void>(); let nextId = 1;
/** starts fetching the models; safe to call early and often */
export function warm() {
  if (worker) return; worker = new Worker(new URL('./see.worker.ts', import.meta.url), { type: 'module' });
  // if tracing exact shapes ever crashed this phone's browser, it stays off from then on
  let safe = true; try { safe = localStorage.getItem(FLAG) !== 'trying'; } catch { /* private mode */ }
  // if starting the graphics chip closed this page three times in the last hour, use the processor instead: slower, but it works
  let tried = { n: 0, at: 0 }; try { tried = JSON.parse(localStorage.getItem(EYES) ?? 'null') ?? tried; if (Date.now() - tried.at > 36e5) tried.n = 0; localStorage.setItem(EYES, JSON.stringify({ n: tried.n + 1, at: Date.now() })); } catch { /* private mode */ }
  const tell = (p: Partial<LoadState>) => { state = { ...state, ...p }; watchers.forEach(f => f(state)); };
  worker.onmessage = (e: MessageEvent<Msg>) => { const m = e.data; if (m.is === 'loading') { if (!state.ready) tell({ done: Math.min(1, m.done) }); } else if (m.is === 'ready') { onGPU = m.gpu; tell({ done: 1, ready: true }); if (m.gpu) try { localStorage.removeItem(EYES); } catch { /* */ } if (import.meta.env.PROD && !m.gpu && !crossOriginIsolated) caches?.open('outside-cores').catch(() => { }); } else if (m.is === 'cut-starting') { try { localStorage.setItem(FLAG, 'trying'); } catch { /* */ } } else if (m.is === 'cut-ready') { cutReady = true; } else if (m.is === 'error' && m.of === 'load') tell({ error: m.why }); else { waiting.get(m.id)?.(m); waiting.delete(m.id); } };
  worker.onerror = e => tell({ error: e.message || 'The camera helper could not start.' }); worker.postMessage({ do: 'load', base: new URL(import.meta.env.BASE_URL, location.href).href, cut: safe, cpu: tried.n >= 3 || new URLSearchParams(location.search).has('cpu') });
}
export function retry() { worker?.terminate(); worker = null; state = { done: 0, ready: false }; waiting.clear(); warm(); }
export const watchLoad = (f: (s: LoadState) => void) => { watchers.add(f); f(state); return () => { watchers.delete(f); }; };
export const usesGPU = () => onGPU;
const ask = (m: object, t: Transferable[] = []) => new Promise<Msg>(ok => { const id = nextId++; waiting.set(id, ok); worker!.postMessage({ ...m, id }, t); });

export interface Region { x: number; y: number; w: number; h: number }
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export class Seer {
  tracks = new Tracker(); scene: Scene | null = null; people: number[][] = []; crowd = 0; region: Region = { x: 0, y: 0, w: 1, h: 1 }; map: Int8Array | null = null; light = 128; speed = { things: 0, scene: 0, cut: 0, look: 0 };
  onScene: (s: Scene) => void = () => { }; onLook: () => void = () => { }; onDrop: (why: string) => void = () => { };
  private pan = [0, 0]; private seatPan = [0, 0]; private grey: [Uint8Array, Uint8Array] | null = null; private gw = 48; private gh = 64; private small = canvas(48, 64).getContext('2d', { willReadFrequently: true })!; private covers: Det[] = []; private live = false; private cutting = false; private swing = 0; private lastCut = 0; private tries = new Map<number, number>(); private seenTime = -1; private pads = new Map<number, OffscreenCanvasRenderingContext2D>(); private seq = 0;
  constructor(public video: HTMLVideoElement) { }
  /** tall pictures are padded to a square so nothing is squashed: on a real walk that found half as many benches again */
  private frame() { const W = this.video.videoWidth, H = this.video.videoHeight; if (!W) return false; this.region = H > W ? { x: (W - H) / 2, y: 0, w: H, h: H } : { x: Math.max(0, (W - H * 1.42) / 2), y: 0, w: Math.min(W, H * 1.42), h: H }; const gh = H >= W ? 64 : 48, gw = H >= W ? 48 : 64; if (gw !== this.gw) { this.gw = gw; this.gh = gh; this.small.canvas.width = gw; this.small.canvas.height = gh; this.grey = null; } return true; }
  private draw(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number, r = this.region) { const W = this.video.videoWidth, H = this.video.videoHeight; g.fillStyle = '#727272'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(this.video, -r.x * w / r.w, -r.y * h / r.h, W * w / r.w, H * h / r.h); }
  private grab(n: number) { let g = this.pads.get(n); if (!g) { g = new OffscreenCanvas(n, n).getContext('2d')!; this.pads.set(n, g); } this.draw(g, n, n); return g.canvas.transferToImageBitmap(); }
  start() { if (this.live) return; this.live = true; void this.looking(); }
  stop() { this.live = false; }
  get running() { return this.live; }
  /** every drawn frame: how far did the picture move? Outlines move with it right away, long before the next look */
  follow(dt: number) {
    if (this.live && this.video.readyState >= 2 && this.video.currentTime !== this.seenTime && this.frame()) {
      this.seenTime = this.video.currentTime; const { gw, gh, small } = this; small.drawImage(this.video, 0, 0, gw, gh); const d = small.getImageData(0, 0, gw, gh).data, b = this.grey ? this.grey[1] : new Uint8Array(gw * gh); for (let i = 0; i < gw * gh; i++) b[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 151 + d[i * 4 + 2] * 28) >> 8; let sum = 0; for (let i = 0; i < b.length; i += 7) sum += b[i]; this.light += (sum / (b.length / 7) - this.light) * .1;
      if (this.grey) { const [sx, sy] = shiftOf(this.grey[0], b, gw, gh), dx = sx * this.video.videoWidth / this.region.w, dy = sy * this.video.videoHeight / this.region.h; this.swing += (Math.hypot(dx, dy) - this.swing) * .2; if (dx || dy) { this.pan[0] += dx; this.pan[1] += dy; this.tracks.shift(dx, dy); } this.grey = [b, this.grey[0]]; } else this.grey = [b, new Uint8Array(gw * gh)];
    }
    this.tracks.glide(dt);
  }
  private async looking() {
    while (this.live) {
      if (this.video.readyState < 2 || this.video.paused || !this.frame() || document.hidden) { await rest(120); continue; }
      const t0 = performance.now(), what = this.seq++ % 3 === 2 ? 'scene' : 'things', at = [...this.pan], pic = this.grab(what === 'scene' ? 512 : 640), m = await ask({ do: what, pic }, [pic]); if (!this.live) return;
      if (m.is === 'error') { this.onDrop(m.why); await rest(600); continue; }
      const mx = this.pan[0] - at[0], my = this.pan[1] - at[1], now = performance.now(); for (const d of m.dets) { d.box.x += mx; d.box.y += my; if (d.poly) for (let i = 0; i < d.poly.length; i += 2) { d.poly[i] += mx; d.poly[i + 1] += my; } }
      if (what === 'things') {
        this.speed.things = m.ms; this.people = m.who.map(w => [w[0] + mx, w[1] + my, w[2], w[3]]); this.crowd += (m.people - this.crowd) * .2; const D = gather(m.dets);
        for (const d of D) if (d.kind === 'bench' || d.kind === 'chair') { d.agree = this.seatAt(d.box) > .3; if (d.p < .6 && this.share(d.box, 1) > .4) d.p = 0; } for (const c of this.covers) { const same = D.find(d => d.kind === 'cover' && Math.abs(d.box.x - c.box.x) < (d.box.w + c.box.w) * .4 && Math.abs(d.box.y - c.box.y) < (d.box.h + c.box.h) * .6); if (same) same.agree = true; else D.push(c); }
        this.tracks.look(D.filter(d => d.p > 0), ['bench', 'chair', 'cover', 'block'], now);
      } else { this.speed.scene = m.ms; this.scene = m.scene; this.map = m.map; this.seatPan = [...this.pan]; this.covers = m.dets.filter(d => d.kind === 'cover').map(d => ({ ...d, label: 'Shelter' })); this.tracks.look(m.dets.filter(d => d.kind !== 'cover'), ['stairs', 'escalator', 'door'], now); this.onScene(m.scene); }
      this.onLook(); void this.trace();
      const spent = performance.now() - t0; this.speed.look = spent; await rest(Math.max(onGPU ? 12 : 60, Math.min(160, 95 - spent)));      // leaves the phone room to breathe, and stay cool
    }
  }
  /** is all of it in the picture? */
  private whole(b: Box) { const r = this.region, W = this.video.videoWidth, H = this.video.videoHeight; return r.x + (b.x - b.w / 2) * r.w > -.02 * W && r.x + (b.x + b.w / 2) * r.w < 1.02 * W && r.y + (b.y + b.h / 2) * r.h < 1.02 * H; }
  /** how much of a box the scene model gives to one kind of thing. Used to doubt a "bench" that is really a flight of steps */
  private share(b: Box, kind: number) { const m = this.map; if (!m) return 0; const dx = this.pan[0] - this.seatPan[0], dy = this.pan[1] - this.seatPan[1]; let v = 0, n = 0; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const x = Math.floor((b.x - dx + b.w * (i / 7 - .5)) * 64), y = Math.floor((b.y - dy + b.h * (j / 7 - .5)) * 64); if (x >= 0 && y >= 0 && x < 64 && y < 64) { n++; if (m[y * 64 + x] === kind) v++; } } return n ? v / n : 0; }
  /** how strongly the scene model also calls this spot a seat */
  private seatAt(b: Box) { const s = this.scene?.seat; if (!s) return 0; const dx = this.pan[0] - this.seatPan[0], dy = this.pan[1] - this.seatPan[1]; let v = 0, n = 0; for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) { const x = Math.floor((b.x - dx + b.w * (i / 7 - .43) * .85) * 64), y = Math.floor((b.y - dy + b.h * (j / 7 - .43) * .85) * 64); if (x >= 0 && y >= 0 && x < 64 && y < 64) { v += s[y * 64 + x]; n++; } } return n ? v / n : 0; }
  /** traces one found thing exactly, one at a time */
  private async trace() {
    if (this.cutting || !cutReady || this.swing > .012 || performance.now() - this.lastCut < 900) return; const t = this.tracks.all.find(q => !q.exact && !q.asked && trustOf(q) && q.miss === 0 && ['bench', 'chair', 'cover', 'block'].includes(q.kind) && Math.max(q.box.w, q.box.h) > .09 && this.whole(q.box)); if (!t) return;
    t.asked = true; this.cutting = true; const r = this.region, b = { ...t.box }, S = Math.max(b.w * r.w, b.h * r.h) * 1.42, c: Region = { x: r.x + b.x * r.w - S / 2, y: r.y + b.y * r.h - S / 2, w: S, h: S }, src = canvas(640, 640); this.draw(src.getContext('2d')!, 640, 640, c); const at = [...this.pan], pic = await createImageBitmap(src);
    const bw = b.w * r.w / S, bh = b.h * r.h / S, pts: number[] = [], lab: number[] = [], add = (x: number, y: number, l: number) => { pts.push(x, y); lab.push(l); };
    const s = this.scene?.seat, sit = t.kind === 'bench' || t.kind === 'chair', cand: [number, number, number][] = [];
    if (s && sit) for (let j = 1; j < 8; j++) for (let i = 1; i < 8; i++) { const fx = i / 8 - .5, fy = j / 8 - .5, x = Math.floor((b.x + b.w * fx) * 64), y = Math.floor((b.y + b.h * fy) * 64); if (x >= 0 && y >= 0 && x < 64 && y < 64 && s[y * 64 + x] > .5) cand.push([s[y * 64 + x], fx, fy]); }
    cand.sort((p, q) => q[0] - p[0]); const far: number[][] = []; for (const [, x, y] of cand) if (far.length < 4 && far.every(f => Math.hypot(f[0] - x, f[1] - y) > .24)) far.push([x, y]); if (far.length < 2) far.push([0, .08], [-.28, .06], [.28, .06]); for (const [x, y] of far) add(.5 + x * bw, .5 + y * bh, 1);
    for (const [x, y] of [[-.62, -.62], [.62, -.62], [0, .66], [0, -.68]]) add(Math.max(.01, Math.min(.99, .5 + x * bw)), Math.max(.01, Math.min(.99, .5 + y * bh)), 0);
    const m = await ask({ do: 'cut', pic, pts, lab, box: [.5, .5, bw, bh] }, [pic]); this.cutting = false; this.lastCut = performance.now(); if (m.is === 'cut') { this.speed.cut = m.ms; try { localStorage.setItem(FLAG, 'fine'); } catch { /* */ } } if (!m.poly?.length) { const n = (this.tries.get(t.id) ?? 0) + 1; this.tries.set(t.id, n); if (n < 4) setTimeout(() => { t.asked = false; }, 1400); return; }
    const mx = this.pan[0] - at[0], my = this.pan[1] - at[1], poly = m.poly.map((v, i) => i % 2 ? b.y + my + (v - .5) * S / r.h : b.x + mx + (v - .5) * S / r.w); t.exact = true; t.poly = poly; t.polyBox = { ...b, x: b.x + mx, y: b.y + my };
  }
  /** a square picture of one found thing, with a little of what is around it */
  crop(b: Box, size = 240) {
    if (!this.frame()) return ''; const r = this.region, W = this.video.videoWidth, H = this.video.videoHeight, full = this.view(Math.max(W, H)), S = Math.min(Math.min(W, H), Math.max(90, Math.max(b.w * r.w, b.h * r.h) * 1.22)), x = Math.max(0, Math.min(W - S, r.x + b.x * r.w - S / 2)), y = Math.max(0, Math.min(H - S, r.y + b.y * r.h - S / 2)), c = canvas(size, size), g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(full, x, y, S, S, 0, 0, size, size);
    // evening pictures are lifted a little, so a small round picture can still be read
    const d = g.getImageData(0, 0, size, size), p = d.data; let m = 0; for (let i = 0; i < p.length; i += 64) m += p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11; m /= p.length / 64; if (m < 95) { const k = Math.max(.5, m / 95), T = Uint8ClampedArray.from({ length: 256 }, (_, v) => 255 * (v / 255) ** (.45 + .55 * k)); for (let i = 0; i < p.length; i += 4) { p[i] = T[p[i]]; p[i + 1] = T[p[i + 1]]; p[i + 2] = T[p[i + 2]]; } g.putImageData(d, 0, 0); } return photo(c);
  }
  /** a small picture of what the camera sees now */
  still(size = 640) { return this.frame() ? photo(this.view(size)) : ''; }
  /** the camera picture with anyone in it blurred out */
  private view(size: number) {
    const r = this.region, W = this.video.videoWidth, H = this.video.videoHeight, k = size / Math.max(W, H), c = canvas(Math.round(W * k), Math.round(H * k)), g = c.getContext('2d')!; g.drawImage(this.video, 0, 0, c.width, c.height);
    for (const [x, y, w, h] of this.people) { const X = (r.x + (x - w * .58) * r.w) * k, Y = (r.y + (y - h * .55) * r.h) * k, w2 = w * 1.16 * r.w * k, h2 = h * 1.1 * r.h * k; if (w2 < 2 || h2 < 2) continue; const t = canvas(Math.max(1, Math.min(5, Math.round(w2 / 14))), Math.max(1, Math.min(8, Math.round(h2 / 14)))); t.getContext('2d')!.drawImage(c, X, Y, w2, h2, 0, 0, t.width, t.height); g.save(); g.beginPath(); g.ellipse(X + w2 / 2, Y + h2 / 2, w2 / 2, h2 / 2, 0, 0, 7); g.clip(); g.imageSmoothingQuality = 'high'; g.drawImage(t, X, Y, w2, h2); g.restore(); }
    return c;
  }
}
const rest = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const photo = (c: HTMLCanvasElement) => { const w = c.toDataURL('image/webp', .82); return w.startsWith('data:image/webp') ? w : c.toDataURL('image/jpeg', .82); };
