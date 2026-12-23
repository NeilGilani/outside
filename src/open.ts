// The first screen: a winter night, a small companion, and a way out.
import { bigScreen, buddy, go, type Screen } from './app.ts';
import { base } from './buddy.ts';
import { h, icon, sheet } from './ui.ts';
import * as store from './store.ts';
import type { Outing } from './types.ts';
import { showPlan } from './planview.ts';
import { ask } from './who.ts';
import { scan } from './scan.ts';
import { warm } from './see.ts';

/** snow that falls slowly past everything */
export class Snow { el = h('canvas', { class: 'snow', 'aria-hidden': 'true' }); private f: number[][] = []; private g = this.el.getContext('2d')!; private still = matchMedia('(prefers-reduced-motion: reduce)').matches; constructor(private many = 70) { } size() { const d = Math.min(2, devicePixelRatio || 1); this.el.width = innerWidth * d; this.el.height = innerHeight * d; } frame(dt: number) { const { g, el } = this, W = el.width, H = el.height, n = this.many * Math.min(1.8, W / H + .5); while (this.f.length < n) this.f.push([Math.random(), Math.random(), Math.random() ** 2, Math.random() * 7]); g.clearRect(0, 0, W, H); for (const f of this.f) { if (!this.still) { f[1] += dt * (.022 + f[2] * .06); f[3] += dt * .7; } if (f[1] > 1.03) { f[1] = -.03; f[0] = Math.random(); } const r = (1 + f[2] * 3.2) * H / 1500, x = (f[0] + Math.sin(f[3]) * .014) * W, y = f[1] * H; g.fillStyle = `rgba(240,245,255,${.35 + f[2] * .5})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } } }
export const night = () => h('div', { class: 'night', 'aria-hidden': 'true' }, h('img', { class: 'far', src: base + 'night-far.webp', alt: '' }), h('img', { class: 'near', src: base + 'night-near.webp', alt: '' }));
/** the hills shift a little as the phone or pointer moves, so the place has depth */
export function depth(el: HTMLElement) { let tx = 0, ty = 0, x = 0, y = 0; const mv = (e: PointerEvent) => { tx = (e.clientX / innerWidth - .5) * 2; ty = (e.clientY / innerHeight - .5) * 2; }, or = (e: DeviceOrientationEvent) => { if (e.gamma !== null) { tx = Math.max(-1, Math.min(1, e.gamma / 22)); } }; addEventListener('pointermove', mv); addEventListener('deviceorientation', or); return { frame(dt: number) { const k = 1 - Math.exp(-dt * 4); x += (tx - x) * k; y += (ty - y) * k; el.style.setProperty('--px', x.toFixed(4)); el.style.setProperty('--py', y.toFixed(4)); }, off() { removeEventListener('pointermove', mv); removeEventListener('deviceorientation', or); } }; }

export async function opening(): Promise<Screen> {
  const kept = await store.all(), snow = new Snow(), scene = night(), move = depth(scene), begin = () => { warm(); if (store.person()) go(scan()); else go(ask()); };
  const row = (o: Outing) => h('button', { class: 'past', onclick: () => { close?.(); go(showPlan(o)); } }, h('strong', {}, o.title || 'An outing'), h('span', {}, [o.person.name ? 'For ' + o.person.name : 'For you', o.went ? 'You went, ' + new Date(o.went).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }) : new Date(o.made).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })].join('. '))); let close: (() => void) | null = null;
  const el = h('main', { class: 'open' }, scene, snow.el, h('div', { class: 'brand' }, h('h1', {}, 'OUTSIDE', h('i', {}, '.')), h('p', {}, 'The world is still yours.')), h('div', { class: 'start' }, h('button', { class: 'main', onclick: begin }, 'Plan an outing'), kept.length ? h('button', { class: 'plain', onclick: () => { close = sheet('Your outings', [h('div', { class: 'pasts' }, kept.map(row))]); } }, kept.length === 1 ? 'Your last outing' : `Your ${kept.length} outings`, icon('next', 18)) : null));
  const wake = (e: PointerEvent) => { if (e.pointerType === 'mouse' || e.type === 'pointerdown') { buddy.watch([e.clientX, e.clientY]); const [x, y] = buddy.face; if (e.type === 'pointerdown' && Math.hypot(e.clientX - x, e.clientY - y) < 90) { buddy.moment('glad', 1.6); buddy.jump(.8); } } };
  return { el, tone: 'night', frame(dt) { snow.frame(dt); move.frame(dt); }, layout() { snow.size(); const big = bigScreen(), s = big ? Math.min(innerHeight * .38, 370) : Math.min(innerHeight * .29, 270); buddy.place(big ? innerWidth * .5 : innerWidth * .5, innerHeight * (big ? .865 : .815), s); }, enter() { store.openNow(null); buddy.show(true); buddy.feel('calm'); buddy.watch(null); addEventListener('pointermove', wake); addEventListener('pointerdown', wake); }, leave() { removeEventListener('pointermove', wake); removeEventListener('pointerdown', wake); move.off(); } };
}
