// Measures the walk: steps from the motion sensor, direction from the way the phone points, corrected by GPS when GPS is good.
import type { Measured, Over, Step } from './types.ts';
const R = Math.PI / 180;
/** counts footsteps in the up-and-down of the phone. Fed one reading at a time so it can be tested without a phone. */
export class Steps {
  n = 0; private fast = 9.81; private slow = 9.81; private up = false; private last = -1e9; private run = 0; private peak = 0;
  feed(ax: number, ay: number, az: number, t: number) {
    const a = Math.hypot(ax, ay, az); if (!isFinite(a)) return false; this.fast += (a - this.fast) * .28; this.slow += (a - this.slow) * .02; const d = this.fast - this.slow; let hit = false;
    if (d > .32) { this.up = true; this.peak = Math.max(this.peak, d); } else if (this.up && d < -.08) { this.up = false; const gap = t - this.last; if (this.peak < 9 && gap > 280) { this.run = gap < 1700 ? this.run + 1 : 1; if (this.run === 4) this.n += 4; else if (this.run > 4) this.n++; hit = this.run >= 4; this.last = t; } this.peak = 0; } return hit;
  }
}
/** which way the back camera points: direction round the compass, and how far up or down, in radians */
export function aim(alpha: number, beta: number, gamma: number) { const a = alpha * R, b = beta * R, g = gamma * R, x = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g)), y = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g)), z = -(Math.cos(b) * Math.cos(g)); return { head: Math.atan2(x, y), pitch: Math.asin(Math.max(-1, Math.min(1, z))) }; }
export const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => { const x = (b.lon - a.lon) * R * Math.cos((a.lat + b.lat) / 2 * R), y = (b.lat - a.lat) * R; return Math.hypot(x, y) * 6371000; };
/** a rough distance to where something touches the ground, from how far below the horizon it sits in the picture */
export function reach(foot: number, pitch: number, tall: number) { const down = Math.atan((foot - .5) * 2 * Math.tan(tall / 2)) - pitch; return down < .045 ? 25 : Math.min(25, Math.max(.8, 1.45 / Math.tan(down))); }

export class Walk {
  path: Step[] = [{ x: 0, y: 0, d: 0, t: 0, o: 0 }]; d = 0; over: Over = 0; head = 0; pitch = 0; turned = false; moved = false; fix: { lat: number; lon: number; acc: number } | null = null;
  private steps = new Steps(); private counted = 0; private stride = .62; private good: { lat: number; lon: number } | null = null; private gps = 0; private atGps = 0; private t0 = performance.now(); private watch = 0; private sm: [number, number] | null = null; private off: (() => void)[] = [];
  get now() { return (performance.now() - this.t0) / 1000; }
  get measured(): Measured { return this.moved ? 'steps' : this.gps > 12 ? 'gps' : 'you'; }
  /** must be called from a tap: phones ask before sharing motion */
  static async allow() {
    const ask = async (E: unknown) => { const f = (E as { requestPermission?: () => Promise<string> })?.requestPermission; if (f) try { return await f.call(E) === 'granted'; } catch { return false; } return true; };
    const [a, b] = await Promise.all([ask(globalThis.DeviceMotionEvent), ask(globalThis.DeviceOrientationEvent)]); return a && b;
  }
  private had = 0;
  /** the walk so far, and picking it up again after the page was closed */
  keep() { return { path: this.path, d: this.d, t: this.now, moved: this.moved, gps: this.gps, fix: this.fix }; }
  resume(w: ReturnType<Walk['keep']>) { this.path = w.path; this.d = w.d; this.moved = w.moved; this.gps = w.gps; this.fix = w.fix; this.had = w.t; this.over = w.path.at(-1)?.o ?? 0; this.t0 = performance.now() - w.t * 1000; }
  start() {
    this.t0 = performance.now() - this.had * 1000; const mo = (e: DeviceMotionEvent) => { const a = e.accelerationIncludingGravity; if (!a || a.x === null) return; this.steps.feed(a.x ?? 0, a.y ?? 0, a.z ?? 0, performance.now()); if (this.steps.n > this.counted) { const k = this.steps.n - this.counted; this.counted = this.steps.n; this.moved = true; this.go(k * this.stride); } };
    const or = (e: DeviceOrientationEvent) => { if (e.alpha === null || e.beta === null || e.gamma === null) return; const q = aim(e.alpha, e.beta, e.gamma), k = this.sm ? .15 : 1, s = this.sm ?? [0, 0]; this.sm = [s[0] + (Math.sin(q.head) - s[0]) * k, s[1] + (Math.cos(q.head) - s[1]) * k]; this.head = Math.atan2(this.sm[0], this.sm[1]); this.pitch += (q.pitch - this.pitch) * (this.turned ? .3 : 1); this.turned = true; };
    addEventListener('devicemotion', mo); addEventListener('deviceorientation', or); this.off.push(() => removeEventListener('devicemotion', mo), () => removeEventListener('deviceorientation', or));
  }
  /** location is only asked for once the walk has started */
  locate() { if (!navigator.geolocation || this.watch) return; this.watch = navigator.geolocation.watchPosition(p => this.at(p.coords.latitude, p.coords.longitude, p.coords.accuracy), () => { }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }); this.off.push(() => { navigator.geolocation.clearWatch(this.watch); this.watch = 0; }); }
  at(lat: number, lon: number, acc: number) {
    if (!this.fix || acc <= this.fix.acc * 1.5) this.fix = { lat, lon, acc }; if (acc > 16) return; const here = { lat, lon }; if (!this.good) { this.good = here; this.atGps = this.d; return; } const m = metres(this.good, here); if (m < Math.max(9, acc * .9)) return;
    this.gps += m; if (this.moved) { const s = this.d - this.atGps; if (s > 8 && m / s > .5 && m / s < 1.7) this.stride = Math.max(.35, Math.min(.85, this.stride * (1 + (m / s - 1) * .35))); } else this.go(m, Math.atan2((lon - this.good.lon) * Math.cos(lat * R), lat - this.good.lat)); this.good = here; this.atGps = this.d;
  }
  private go(m: number, head = this.head) { const p = this.path[this.path.length - 1]; this.d += m; this.path.push({ x: p.x + Math.sin(head) * m, y: p.y + Math.cos(head) * m, d: this.d, t: this.now, o: this.over }); }
  cover(o: Over) { if (o === this.over) return; this.over = o; const p = this.path[this.path.length - 1]; this.path.push({ ...p, t: this.now, o }); }
  stop() { this.off.forEach(f => f()); this.off = []; const p = this.path[this.path.length - 1]; this.path.push({ ...p, t: this.now }); }
}
