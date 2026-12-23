import { Buddy } from './buddy.ts';
/** one screen at a time. Clew is shared by all of them and walks from one to the next */
export interface Screen { el: HTMLElement; tone: 'night' | 'camera' | 'snow'; frame?(dt: number): void; layout?(): void; leave?(): void; enter?(): void }
export const buddy = new Buddy(); let now: Screen | null = null; const root = () => document.getElementById('app')!;
export function go(s: Screen) {
  const old = now; now = s; old?.leave?.(); document.documentElement.dataset.tone = s.tone; const bar = document.querySelector('meta[name=theme-color]'); bar?.setAttribute('content', s.tone === 'snow' ? '#eef1f6' : '#0d1630'); s.el.classList.add('screen', 'coming'); root().append(s.el); document.querySelectorAll('dialog').forEach(d => d.remove());
  if (old) { old.el.classList.add('going'); old.el.inert = true; setTimeout(() => old.el.remove(), 700); } s.layout?.(); requestAnimationFrame(() => requestAnimationFrame(() => s.el.classList.remove('coming'))); s.enter?.(); const f = s.el.querySelector<HTMLElement>('h1,h2'); if (f && old) { f.tabIndex = -1; f.focus({ preventScroll: true }); } window.scrollTo(0, 0);
}
export const current = () => now;
export function start() { document.body.append(buddy.el); let last = performance.now(); const tick = (t: number) => { requestAnimationFrame(tick); const dt = Math.min(.1, Math.max(.001, (t - last) / 1000)); last = t; if (document.hidden) return; now?.frame?.(dt); buddy.frame(dt); }; requestAnimationFrame(tick); addEventListener('resize', () => now?.layout?.()); }
export const bigScreen = () => innerWidth >= 900;
