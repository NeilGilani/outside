// Who is coming, and what makes a day comfortable for them. One question at a time.
import { bigScreen, buddy, go, type Screen } from './app.ts';
import { choices, h, icon, speak } from './ui.ts';
import { Snow, depth, night } from './open.ts';
import * as store from './store.ts';
import { PACE, dist } from './plan.ts';
import { AMBER, strand } from './yarn.ts';
import type { Cold, Moves, Person } from './types.ts';
import { scan } from './scan.ts';

const LADDER = [15, 25, 40, 60, 80, 110, 150, 200, 280, 400];
/** a thread you pull to the length that feels right */
/** a slider you pull like a thread off a spool */
export function pull<T>(list: T[], start: number, label: string, words: (v: T) => [string, string], change: (v: T) => void) {
  const c = h('canvas', { class: 'thread', 'aria-hidden': 'true' }), g = c.getContext('2d')!, say = h('output', { class: 'big' }), sub = h('p', { class: 'soft' }); let i = start, shown = 0, raf = 0;
  const r = h('input', { type: 'range', min: '0', max: String(list.length - 1), step: '1', value: String(i), 'aria-label': label });
  const tell = () => { const [a, b] = words(list[i]); say.textContent = a; sub.textContent = b; sub.hidden = !b; r.setAttribute('aria-valuetext', b ? a + '. ' + b : a); };
  const draw = () => { raf = 0; const d = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight; if (!W) { raf = requestAnimationFrame(draw); return; } if (c.width !== Math.round(W * d)) { c.width = W * d; c.height = H * d; } const to = i / (list.length - 1); shown += (to - shown) * .2; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); const pad = 26, x1 = pad + (W - pad * 2) * shown, y = H * .5;
    // the part not pulled yet, as stitches waiting
    g.setLineDash([9, 9]); g.lineCap = 'round'; g.lineWidth = 3; g.strokeStyle = 'rgba(140,156,200,.5)'; g.beginPath(); g.moveTo(x1 + 32, y); g.lineTo(W - pad, y); if (W - pad > x1 + 34) g.stroke(); g.setLineDash([]);
    const p: number[] = []; for (let k = 0; k <= 60; k++) { const f = k / 60; p.push(pad + (x1 - pad) * f, y + Math.sin(f * Math.PI * 2) * 7 * (1 - shown) * Math.min(1, (x1 - pad) / 60)); } if (x1 > pad + 4) strand(g, p, { w: 11, color: AMBER, shadow: .3 });
    const b = g.createRadialGradient(x1 - 5, y - 6, 2, x1, y, 24); b.addColorStop(0, '#ffd58a'); b.addColorStop(.5, '#eaa02f'); b.addColorStop(1, '#a96413'); g.fillStyle = 'rgba(8,14,36,.3)'; g.beginPath(); g.ellipse(x1, y + 13, 21, 14, 0, 0, 7); g.fill(); g.fillStyle = b; g.beginPath(); g.arc(x1, y, 21, 0, 7); g.fill(); g.strokeStyle = 'rgba(120,64,8,.5)'; g.lineWidth = 1.6; for (const a of [-.9, -.3, .3, .9]) { g.beginPath(); g.ellipse(x1, y, 21 * Math.cos(a * .5), 20 * Math.abs(Math.sin(a)) + 3, a, 0, 7); g.stroke(); } if (Math.abs(to - shown) > .001) raf = requestAnimationFrame(draw); };
  r.addEventListener('input', () => { i = +r.value; tell(); change(list[i]); if (!raf) raf = requestAnimationFrame(draw); }); tell(); raf = requestAnimationFrame(draw); return h('div', { class: 'pull' }, say, h('div', { class: 'rail' }, c, r), sub);
}
export const thread = (metres: number, moves: Moves, change: (m: number) => void) => pull(LADDER, LADDER.reduce((b, v, k) => Math.abs(v - metres) < Math.abs(LADDER[b] - metres) ? k : b, 0), 'How far before a rest', m => { const t = m / PACE[moves] / 60; return [dist(m), t < 1.25 ? 'About a minute at an easy pace.' : `About ${Math.round(t)} minutes at an easy pace.`]; }, change);
export function ask(old: Person | null = store.person(), done: (p: Person) => void = () => go(scan())): Screen {
  const p: Person = old ? { ...old } : { name: '', moves: 'own', stairs: true, rest: 80, cold: 1, out: 45 }, snow = new Snow(50), scene = night(), move = depth(scene), stage = h('div', { class: 'stage' }), knots = h('div', { class: 'knots', role: 'img' }), them = () => p.name || 'you'; let at = 0;
  const next = () => { buddy.nod(); at++; while (at < steps.length && steps[at].skip?.()) at++; if (at >= steps.length) { store.setPerson(p); buddy.cheer(); done(p); } else show(1); }, soon = () => setTimeout(next, 260);
  const steps: { title: () => string; body: () => (Node | null)[]; skip?: () => boolean }[] = [
    { title: () => 'Who would you like to take outside?', body: () => { const i = h('input', { class: 'line', value: p.name, placeholder: 'Their name', 'aria-label': 'Their name', autocomplete: 'off', maxLength: 30, enterKeyHint: 'next' }), b = h('button', { class: 'main', type: 'submit' }, 'Next'); const f = h('form', { onsubmit: (e: Event) => { e.preventDefault(); p.name = i.value.trim(); if (!p.name) { i.focus(); return; } next(); } }, i, b, h('button', { class: 'plain', type: 'button', onclick: () => { p.name = ''; next(); } }, 'It’s for me')); if (bigScreen()) setTimeout(() => i.focus(), 500); return [f]; } },
    { title: () => p.name ? `How does ${p.name} get around?` : 'How do you get around?', body: () => [choices<Moves>('Getting around', [['own', 'Walking'], ['aid', 'With a cane or walker'], ['chair', 'In a wheelchair']], old?.moves, v => { p.moves = v; if (v === 'chair') p.stairs = false; soon(); })] },
    { title: () => 'And stairs?', skip: () => p.moves === 'chair', body: () => [choices('Stairs', [['y', 'A few are fine'], ['n', 'Better without']], old ? (p.stairs ? 'y' : 'n') : undefined, v => { p.stairs = v === 'y'; soon(); })] },
    { title: () => 'How far before sitting down feels good?', body: () => [thread(p.rest, p.moves, m => { p.rest = m; buddy.watch([innerWidth * (.1 + .8 * LADDER.indexOf(m) / 9), innerHeight * .4]); }), h('button', { class: 'main', onclick: next }, 'Next')] },
    { title: () => p.name ? `How does ${p.name} feel about the cold?` : 'How do you feel about the cold?', body: () => [choices<Cold>('The cold', p.name ? [[0, 'Likes it'], [1, 'Fine, wrapped up'], [2, 'Feels it quickly']] : [[0, 'I like it'], [1, 'Fine, wrapped up'], [2, 'I feel it quickly']], old?.cold, v => { p.cold = v; soon(); })] },
  ];
  const back = () => { do at--; while (at > 0 && steps[at].skip?.()); if (at < 0) void import('./open.ts').then(async m => go(await m.opening())); else show(-1); };
  const show = (dir: number) => { const s = steps[at], card = h('section', { class: 'q', style: `--d:${dir}` }, h('h2', { tabIndex: -1 }, s.title()), ...s.body().filter(Boolean) as Node[]); const o = stage.firstElementChild as HTMLElement | null; if (o) { o.style.setProperty('--d', String(dir)); o.classList.add('out'); o.inert = true; setTimeout(() => o.remove(), 320); } stage.append(card); buddy.watch(null); buddy.moment('ask', 2.2); const live = steps.filter(x => !x.skip?.()); knots.replaceChildren(...live.map(x => h('b', { class: steps.indexOf(x) <= at ? 'on' : '' }))); knots.setAttribute('aria-label', `Question ${live.indexOf(s) + 1} of ${live.length}`); if (dir) { speak(s.title()); if (at) card.querySelector('h2')!.focus({ preventScroll: true }); } }; show(0); void them;
  return { el: h('main', { class: 'who' }, scene, snow.el, h('header', { class: 'top' }, h('button', { class: 'round', 'aria-label': 'Back', onclick: back }, icon('back')), knots), stage), tone: 'night', frame(dt) { snow.frame(dt); move.frame(dt); }, layout() { snow.size(); const big = bigScreen(); buddy.place(innerWidth * .5, innerHeight * (big ? .97 : .985), big ? Math.min(330, innerHeight * .36) : Math.min(230, innerHeight * .27)); }, enter() { buddy.show(true); buddy.feel('calm'); }, leave: move.off };
}
