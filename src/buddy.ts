// Clew. A small wool creature that carries a spool of yarn and leaves a thread to follow home.
// Every movement is caused by something: what the camera found, how sure it is, how far the walk has gone, what was just answered.
const T = Math.atan(2.4 / 20), CT = Math.cos(T), ST = Math.sin(T), R = Math.PI / 180, NECK = 1.62, HC = .8, RX = 1.02, RY = .94, RZ = .86;
export const base = import.meta.env.BASE_URL + 'art/'; const pics: Record<string, HTMLImageElement> = {};
export const picture = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => i.decode().then(() => ok(i), () => ok(i)); i.onerror = () => no(new Error('missing ' + src)); i.src = src; });
const NAMES = ['body', 'scarf', 'tail', 'armL', 'armR', 'eye', 'joy', 'rest', 'smile', 'soft', 'worry', 'open', 'oh', 'lid', 'brow', 'head0', 'head1', 'head2', 'earL', 'earR'];
export const loadBuddy = () => Promise.all(NAMES.map(async n => { pics[n] = await picture(base + 'c-' + n + '.webp'); }));

/** a value that swings to where it is told, the way soft things do */
class Spring { v: number; s = 0; constructor(public to: number, public k = 90, public c = 13) { this.v = to; } step(dt: number) { this.s += ((this.to - this.v) * this.k - this.s * this.c) * dt; this.v += this.s * dt; } }
type Eyes = 'open' | 'joy' | 'rest'; type Mouth = 'smile' | 'soft' | 'worry' | 'open' | 'oh';
export type Mood = 'calm' | 'curious' | 'glad' | 'ask' | 'careful' | 'cosy' | 'shy' | 'sleepy' | 'proud';
const MOOD: Record<Mood, { eyes: Eyes; mouth: Mouth; ear: number; brow: number; wide: number }> = {
  calm: { eyes: 'open', mouth: 'soft', ear: 0, brow: 0, wide: 1 }, curious: { eyes: 'open', mouth: 'oh', ear: 13, brow: .6, wide: 1.07 }, glad: { eyes: 'joy', mouth: 'open', ear: 9, brow: .5, wide: 1 }, ask: { eyes: 'open', mouth: 'soft', ear: 7, brow: .8, wide: 1.05 }, careful: { eyes: 'open', mouth: 'worry', ear: -34, brow: -.9, wide: 1 }, cosy: { eyes: 'rest', mouth: 'smile', ear: -14, brow: 0, wide: 1 }, shy: { eyes: 'open', mouth: 'worry', ear: -44, brow: -.5, wide: .94 }, sleepy: { eyes: 'rest', mouth: 'soft', ear: -30, brow: 0, wide: 1 }, proud: { eyes: 'open', mouth: 'smile', ear: 8, brow: .4, wide: 1.02 },
};
type V = [number, number, number];
const ell = (x: number, z: number, out = 0): V => [x, -RY * Math.sqrt(Math.max(0, 1 - (x / RX) ** 2 - ((z - HC) / RZ) ** 2)) - out, z];
const flat = (p: V): [number, number] => [p[0], p[2] * CT + p[1] * ST];

export class Buddy {
  el = document.createElement('canvas'); mood: Mood = 'calm'; still = matchMedia('(prefers-reduced-motion: reduce)').matches; say = '';
  private g = this.el.getContext('2d')!; private yaw = new Spring(0, 60, 12); private pitch = new Spring(0, 60, 12); private roll = new Spring(0, 55, 9); private ear = [new Spring(0, 130, 10), new Spring(0, 130, 10)]; private arm = [new Spring(0, 80, 10), new Spring(0, 80, 10)]; private hop = new Spring(0, 150, 14); private squash = new Spring(0, 220, 13); private tail = new Spring(0, 40, 4); private lean = new Spring(0, 50, 9); private wide = new Spring(1, 120, 14); private brow = new Spring(0, 90, 13); private gx = 0; private gy = 0; private look: [number, number] | null = null; private t = Math.random() * 9; private blinkAt = 2; private blink = 0; private hold = 0; private back: Mood = 'calm'; private idle = 0; private wander: [number, number] = [0, 0]; private raise: [number, number, number] = [0, 0, 0]; private stride = 0; private steps = 0; private lastYaw = 0;
  private px = new Spring(0, 70, 15); private py = new Spring(0, 70, 15); private ps = new Spring(0, 70, 15); private alpha = 1; private seen = 1; private size = 0; private placedOnce = false;
  constructor() { this.el.className = 'buddy'; this.el.setAttribute('aria-hidden', 'true'); }
  /** feet at (x, y) on the screen, standing h pixels tall */
  place(x: number, y: number, h: number, now = false) { this.px.to = x; this.py.to = y; this.ps.to = h; if (now || !this.placedOnce || this.still) { this.px.v = x; this.py.v = y; this.ps.v = h; this.placedOnce = true; } this.fit(h); }
  private fit(h: number) { const d = Math.min(2, devicePixelRatio || 1), w = Math.min(1000, Math.round(Math.max(h, 40) * d)); if (Math.abs(w - this.size) < this.size * .06) return; this.size = w; this.el.height = w; this.el.width = Math.round(w * 3.9 / 4.3); }
  show(on: boolean) { this.alpha = on ? 1 : 0; }
  /** where the face is on screen, so eyes can turn toward things */
  get face(): [number, number] { return [this.px.v, this.py.v - this.ps.v * .58]; }
  /** look at a point on the screen; null means look around */
  watch(p: [number, number] | null) { this.look = p; if (p) this.idle = 0; }
  feel(m: Mood) { this.back = m; if (this.hold <= 0) this.mood = m; }
  /** a feeling that passes */
  moment(m: Mood, s = 1.5) { this.mood = m; this.hold = s; this.idle = 0; }
  jump(p = 1) { if (this.still) return; this.hop.s = 5.2 * p; this.squash.s = -3 * p; this.tail.s += 260; }
  nod() { this.pitch.s += 210; this.squash.s += .8; this.idle = 0; }
  /** raise a hand: 0 left, 1 right */
  reach(side: 0 | 1, deg: number, s: number) { this.raise = [side, deg, s]; }
  cheer() { this.moment('glad', 2.6); this.jump(1.25); this.raise = [2, 128, 2.2]; }
  /** one real footstep was felt */
  step() { this.steps++; this.stride = 1; }
  private shot(k: string, cx: number, cz: number, w: number, h: number, i = 0, n = 1) { const p = pics[k]; if (!p) return; const u = this.u, W = p.naturalWidth / n; this.g.drawImage(p, i * W, 0, W, p.naturalHeight, (cx - w / 2) * u, (-cz * CT - h / 2) * u, w * u, h * u); }
  private u = 100;
  frame(dt: number) {
    dt = Math.min(dt, .05); this.t += dt; const { g, el } = this, calm = this.still;
    this.px.step(dt); this.py.step(dt); this.ps.step(dt); this.seen += (this.alpha - this.seen) * (1 - Math.exp(-dt * 9)); const s = Math.max(1, this.ps.v), k = s / (el.height || 1);
    el.style.transform = `translate3d(${this.px.v - el.width * k / 2}px,${this.py.v - s * .93}px,0) scale(${k})`; el.style.opacity = this.seen.toFixed(3); el.style.visibility = this.seen < .01 ? 'hidden' : 'visible'; if (this.seen < .01) return;
    if (this.hold > 0) { this.hold -= dt; if (this.hold <= 0) this.mood = this.back; } const M = MOOD[this.mood];
    // attention
    let ty = 0, tp = 0; if (this.look) { const [fx, fy] = this.face, dx = this.look[0] - fx, dy = this.look[1] - fy, far = Math.max(140, s * 1.1); ty = Math.max(-34, Math.min(34, Math.atan2(dx, far) / R * .8)); tp = Math.max(-14, Math.min(13, Math.atan2(dy, far) / R * .5)); }
    else { this.idle += dt; if (this.idle > 2.6 + (this.t % 1) * 2 && !calm) { this.idle = 0; this.wander = [(Math.random() - .5) * 38, (Math.random() - .5) * 12]; } ty = this.wander[0]; tp = this.wander[1]; }
    if (this.mood === 'shy') tp += 6; this.yaw.to = ty; this.pitch.to = tp; this.roll.to = this.mood === 'ask' ? 11 : this.mood === 'curious' ? 5 * Math.sign(ty || 1) : this.mood === 'sleepy' ? 7 : 0;
    this.gx += (Math.max(-1, Math.min(1, ty / 30)) - this.gx) * (1 - Math.exp(-dt * 16)); this.gy += (Math.max(-1, Math.min(1, tp / 13)) - this.gy) * (1 - Math.exp(-dt * 16));
    const turn = this.yaw.v - this.lastYaw; this.lastYaw = this.yaw.v; for (const i of [0, 1]) { const q = i ? 1 : -1; this.ear[i].to = M.ear + (calm ? 0 : Math.sin(this.t * 1.7 + i * 2) * 1.2); this.ear[i].s += -turn * 5 * q - this.hop.s * 1.6; }
    this.stride *= Math.exp(-dt * 2.4); const sway = calm ? 0 : Math.sin(this.steps * Math.PI) * 0 + Math.sin(this.t * 7.2) * this.stride; this.lean.to = this.yaw.v * .06 + sway * 2.4;
    if (this.raise[2] > 0) { this.raise[2] -= dt; const wave = calm ? 0 : Math.sin(this.t * 11) * 8; for (const i of [0, 1]) this.arm[i].to = this.raise[0] === 2 || this.raise[0] === i ? this.raise[1] + wave : 0; } else for (const i of [0, 1]) this.arm[i].to = this.mood === 'careful' ? 16 : this.mood === 'shy' ? -8 : 3 + (calm ? 0 : Math.sin(this.t * 1.9 + i) * 1.6);
    this.wide.to = M.wide; this.brow.to = M.brow; this.tail.to = -this.yaw.v * .12 + (calm ? 0 : Math.sin(this.t * 1.3) * 2) + sway * 5; this.squash.to = 0; this.hop.to = 0; for (const q of [this.yaw, this.pitch, this.roll, ...this.ear, ...this.arm, this.hop, this.squash, this.tail, this.lean, this.wide, this.brow]) q.step(dt); if (this.hop.v < 0) { this.squash.s += -this.hop.s * .12; this.hop.v = 0; this.hop.s = Math.abs(this.hop.s) * .12; }
    this.blinkAt -= dt; if (this.blinkAt < 0) { this.blink = 1; this.blinkAt = 2 + Math.random() * 3.6; if (Math.random() < .18) this.blinkAt = .24; } this.blink = Math.max(0, this.blink - dt * 6.5);
    // ---- draw ----
    const W = el.width, H = el.height, u = this.u = H / 4.3, breathe = calm ? 0 : Math.sin(this.t * 1.9) * .006; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    // the shadow stays on the ground when Clew leaves it
    g.save(); g.translate(W / 2, H * .93); const air = Math.min(1, this.hop.v * 1.6); g.scale(1, .2); const sh = g.createRadialGradient(0, 0, 0, 0, 0, u * 1.25); sh.addColorStop(0, `rgba(12,20,48,${.42 * (1 - air * .6)})`); sh.addColorStop(.55, `rgba(12,20,48,${.2 * (1 - air * .6)})`); sh.addColorStop(1, 'rgba(12,20,48,0)'); g.fillStyle = sh; g.beginPath(); g.arc(0, 0, u * 1.25, 0, 7); g.fill(); g.restore();
    const q = this.squash.v * .5 + breathe; g.translate(W / 2, H * .93 - this.hop.v * u); g.rotate(this.lean.v * R); g.scale(1 - q * .5, 1 + q);
    const limb = (deg: number, x: number, z: number, y: number, f: () => void) => { const [a, b] = flat([x, y, z]); g.save(); g.translate(a * u, -b * u); g.rotate(deg * R); g.translate(-a * u, b * u); f(); g.restore(); };
    this.shot('body', 0, .92, 3.2, 2.1); this.soften(.27, .98, .36, .56, .34);
    for (const i of [0, 1]) if (this.arm[i].v < 60) this.drawArm(i, limb);
    this.shot('scarf', 0, 1.56, 1.9, .9);
    limb(this.tail.v, .27, 1.46, -.74, () => this.shot('tail', .31, 1.06, .62, 1.2));
    // the head and everything on it turns about the neck
    const [nx, ny] = flat([0, 0, NECK]); g.save(); g.translate(nx * u, -ny * u); g.rotate(this.roll.v * R); g.translate(-nx * u, ny * u); this.head(M); g.restore();
    for (const i of [0, 1]) if (this.arm[i].v >= 60) this.drawArm(i, limb);
  }
  private soften(x: number, z: number, w: number, h: number, a: number) { const { g, u } = this; g.save(); g.globalCompositeOperation = 'source-atop'; g.translate(x * u, -z * u); g.scale(w, h); const s = g.createRadialGradient(0, 0, 0, 0, 0, u); s.addColorStop(0, `rgba(40,30,50,${a})`); s.addColorStop(1, 'rgba(40,30,50,0)'); g.fillStyle = s; g.fillRect(-u, -u, 2 * u, 2 * u); g.restore(); }
  private drawArm(i: number, limb: (d: number, x: number, z: number, y: number, f: () => void) => void) { const q = i ? 1 : -1; limb(-this.arm[i].v * q, .70 * q, 1.3, -.24, () => this.shot(i ? 'armR' : 'armL', .8 * q, .98, .8, 1.1)); }
  /** a point on the head, turned with it */
  private on(p: V): V { const a = this.pitch.v * R, b = this.yaw.v * R, y1 = p[1] * Math.cos(a) - p[2] * Math.sin(a), z1 = p[1] * Math.sin(a) + p[2] * Math.cos(a); return [p[0] * Math.cos(b) - y1 * Math.sin(b), p[0] * Math.sin(b) + y1 * Math.cos(b), z1 + NECK]; }
  private head(M: (typeof MOOD)[Mood]) {
    const { g, u } = this, yaw = Math.max(-36, Math.min(36, this.yaw.v)), pit = Math.max(-14, Math.min(14, this.pitch.v));
    for (const i of [0, 1]) { const q = i ? 1 : -1, root = this.on([.56 * q, .1, HC + .66]), [ex, ey] = flat(root), f = Math.round((yaw + 36) / 9), p = pics[i ? 'earR' : 'earL']; if (!p) continue; const W = p.naturalWidth / 9; g.save(); g.translate(ex * u, -ey * u); g.rotate(-this.ear[i].v * q * R); const cy = .4 * CT - .1 * ST; g.drawImage(p, f * W, 0, W, p.naturalHeight, -.5 * u, (-cy - .7) * u, u, 1.4 * u); g.restore(); }
    // the head is a set of real renders; neighbouring angles are blended
    const cx = (yaw + 36) / 6, c0 = Math.min(11, Math.floor(cx)), cf = cx - c0, ry = (pit + 14) / 14, r0 = Math.min(1, Math.floor(ry)), rf = ry - r0, cz = NECK + HC + .04, soft = (v: number) => v < .5 ? 2 * v * v : 1 - 2 * (1 - v) ** 2;
    const put = (r: number, a: number) => { if (a <= .01) return; g.globalAlpha = a; this.shot('head' + r, 0, cz, 2.45, 2.15, c0, 13); const f = soft(cf); if (f > .01) { g.globalAlpha = a * f; this.shot('head' + r, 0, cz, 2.45, 2.15, c0 + 1, 13); } g.globalAlpha = 1; }; put(r0, 1); put(r0 + 1, soft(rf));
    const at = (p: V, n: V, f: (sx: number) => void) => { const w = this.on(p), [x, y] = flat(w), b = this.yaw.v * R, len = Math.hypot(...n), nx = n[0] / len, ny = n[1] / len, side = nx * Math.sin(b) + ny * Math.cos(b); g.save(); g.translate(x * u, -y * u); f(Math.max(.3, Math.min(1, -side * 1.06))); g.restore(); };
    const norm = (p: V): V => [p[0] / RX ** 2, p[1] / RY ** 2, (p[2] - HC) / RZ ** 2], face = (k: string, w: number, h: number, sx = 1, sy = 1) => { const p = pics[k]; if (p) g.drawImage(p, -w / 2 * u * sx, -h / 2 * u * sy, w * u * sx, h * u * sy); };
    for (const q of [-1, 1]) {
      const p = ell(.4 * q, HC + .045, .012); at(p, norm(p), sx => {
        if (M.eyes !== 'open') { face(M.eyes, .34, .4, sx * 1.08, 1.08); return; } const wd = this.wide.v, shut = this.blink > 0 ? Math.sin(Math.min(1, this.blink) * Math.PI) : 0; if (shut > .82) { face('rest', .34, .4, sx, 1); return; }
        g.save(); g.translate(this.gx * .024 * u, this.gy * .02 * u); face('eye', .34, .4, sx * wd, wd * (1 - shut * .86)); g.restore();
      });
      const b = ell(.4 * q, HC + .3, .03); if (Math.abs(this.brow.v) > .12) at(b, norm(b), sx => { g.globalAlpha = Math.min(1, Math.abs(this.brow.v) * 1.8 - .2); g.translate(0, -Math.max(0, this.brow.v) * .06 * u); g.rotate(this.brow.v < 0 ? 17 * q * R * -this.brow.v * 1 : -5 * q * R); face('brow', .3, .16, sx * .82, .82); g.globalAlpha = 1; });
    }
    const m: V = [0, ell(0, HC - .27)[1] - .155, HC - .36]; at(m, [0, -1, 0], sx => face(M.mouth, .5, .4, sx, M.mouth === 'open' ? .92 : 1));
  }
}

