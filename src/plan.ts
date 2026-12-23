// Turns a walk and a person into an outing. No guessing by a language model: every line can be traced to something seen, measured or answered.
import { SEATS, WARM, type Kind, type Moves, type Outing, type Person, type Place } from './types.ts';
import type { Hour, Sky } from './weather.ts';

/** comfortable walking speed in metres a second. Ordinary for the way someone gets around, and slower on a low day */
export const PACE: Record<Moves, number> = { own: .8, aid: .5, chair: .75 };
export interface Stop { place: Place; at: number; walk: number; walkMin: number; rest: number; back: boolean; why: 'rest' | 'goal' | 'home' | 'stairs' | 'warm' | 'pass'; over: boolean }
export interface Flag { kind: 'gap' | 'stairs' | 'block' | 'long' | 'noseat' | 'unsure' | 'crowd'; at?: number; m?: number; place?: Place }
export interface Plan { stops: Stop[]; flags: Flag[]; walk: number; minutes: number; walkMin: number; restMin: number; far: number; turn: number; reach: number; shorter: boolean; under: number; seats: number; longest: number; between: number; roundTrip: boolean }

export const comfort = (p: Person, energy: number) => p.rest * (energy < 0 ? .7 : energy > 0 ? 1.2 : 1) * (p.cold === 2 ? .85 : 1);
/** how long out feels right: less on a tired day, a little more on a good one */
export const spell = (p: Person, energy: number) => p.out * (energy < 0 ? .65 : energy > 0 ? 1.2 : 1);
export const pace = (p: Person, energy: number) => PACE[p.moves] * (energy < 0 ? .85 : 1);
const usable = (q: Place, p: Person) => q.kind !== 'escalator' && !(q.kind === 'stairs' && (p.moves === 'chair' || !p.stairs));

export function plan(o: Outing): Plan {
  const p = o.person, near = comfort(p, o.energy), v = pace(p, o.energy), L = Math.max(1, o.length), goal = o.places.find(q => q.id === o.goal), end = goal ? Math.min(L, Math.max(1, goal.d)) : L;
  const all = [...o.places].sort((a, b) => a.d - b.d), seats = all.filter(q => SEATS.includes(q.kind)), flags: Flag[] = [];
  // something that stops the walk: the outing turns round before it
  let far = end; const stop = all.find(q => q.d <= end && ((q.kind === 'stairs' || q.kind === 'escalator') && !usable(q, p) && !all.some(l => (l.kind === 'lift' || l.kind === 'ramp') && Math.abs(l.d - q.d) < 30)));
  if (stop) flags.push({ kind: stop.trust === 'unsure' ? 'unsure' : 'stairs', at: stop.d, place: stop }); for (const q of all) if (q.kind === 'block' && q.d <= end) flags.push({ kind: 'block', at: q.d, place: q }); for (const q of all) if (q.kind === 'people' && q.d <= end) flags.push({ kind: 'crowd', at: q.d, place: q });
  const blocked = stop && stop.trust !== 'unsure' ? Math.max(0, stop.d - 1) : Infinity; far = Math.min(far, blocked); if (o.turn) far = Math.min(far, o.turn);
  const both = !o.oneway, make = (to: number) => {
    // going out: walk as far as is comfortable, sit at the last seat before that, repeat. Coming home is the same walk the other way
    const S: Stop[] = []; let since = 0, longest = 0; const leg = (from: number, dest: number, back: boolean, last: Place | null) => {
      const dir = dest >= from ? 1 : -1, line = seats.filter(q => dir > 0 ? q.d > from + 2 && q.d < dest - 2 : q.d < from - 2 && q.d > dest + 2).sort((a, b) => dir * (a.d - b.d)); let at = from;
      for (;;) {
        const left = Math.abs(dest - at); if (since + left <= near * 1.05) { since += left; break; }
        const ahead = line.filter(q => dir * (q.d - at) > 2), ok = ahead.filter(q => since + Math.abs(q.d - at) <= near * 1.05), pick = ok.length ? best(ok, at, near - since) : ahead[0]; if (!pick) { since += left; break; }
        const m = since + Math.abs(pick.d - at); longest = Math.max(longest, m); S.push({ place: pick, at: pick.d, walk: m, walkMin: m / v / 60, rest: restFor(p, o.energy), back, why: 'rest', over: m > near * 1.15 }); at = pick.d; since = 0;
      }
      longest = Math.max(longest, since); const m = since; if (last) { const sit = SEATS.includes(last.kind) || seats.some(q => Math.abs(q.d - last.d) < 14); S.push({ place: last, at: dest, walk: m, walkMin: m / v / 60, rest: sit ? 10 : 5, back, why: back ? 'home' : 'goal', over: m > near * 1.15 }); if (sit) since = 0; }
      return longest;
    };
    const tip: Place = goal && Math.abs(goal.d - to) < 3 ? goal : seats.find(q => Math.abs(q.d - to) < 6) ?? { id: 'turn', kind: 'view', name: '', trust: 'mine', d: to, side: 0, t: 0 }, home: Place = { id: 'home', kind: 'door', name: '', trust: 'mine', d: 0, side: 0, t: 0 };
    leg(0, to, false, tip); if (both) { leg(to, 0, true, home); S[S.length - 1].rest = 0; } const walk = to * (both ? 2 : 1), restMin = S.reduce((s, q) => s + q.rest, 0), walkMin = walk / v / 60; return { S, longest, walk, restMin, walkMin, minutes: walkMin + restMin };
  };
  let m = make(far), turn = far, shorter = false;
  // more than they want to be out for: come back sooner, at a seat if there is one
  if (!o.turn && m.minutes > spell(p, o.energy) * 1.12) { const tries = [...seats.map(q => q.d), ...[.8, .65, .5, .35, .25].map(k => far * k)].filter(d => d < far * .92 && d > 8).sort((a, b) => b - a); const t = tries.find(d => make(d).minutes <= spell(p, o.energy) * 1.05); if (t) { turn = t; m = make(t); shorter = true; } else flags.push({ kind: 'long' }); }
  if (blocked < end && !o.turn) shorter = true;
  if (!seats.some(q => q.d <= turn + 6)) flags.push({ kind: 'noseat' }); else for (const s of m.S) if (s.over) { flags.push({ kind: 'gap', at: s.at, m: s.walk }); break; }
  return { stops: m.S, flags, walk: m.walk, minutes: m.minutes, walkMin: m.walkMin, restMin: m.restMin, far: end, turn, reach: near, shorter, under: covered(o, turn), seats: seats.filter(q => q.d <= turn + 6).length, longest: m.longest, between: between(seats.map(q => q.d).filter(d => d <= turn + 6), turn, both), roundTrip: both };
}
/** the longest stretch with nowhere at all to sit, counting every seat that is passed */
export function between(at: number[], to: number, both: boolean) { const line = at.map(d => Math.min(d, to)); if (both) line.push(...line.map(d => to * 2 - d)); line.sort((a, b) => a - b); const all = [0, ...line, to * (both ? 2 : 1)]; return Math.max(...all.slice(1).map((d, i) => d - all[i])); }
/** seats that are passed but not planned as a stop */
export const spare = (o: Outing, P: Plan) => o.places.filter(q => SEATS.includes(q.kind) && q.trust !== 'unsure' && q.d <= P.turn + 6 && !P.stops.some(s => s.why !== 'home' && (s.place === q || Math.abs(s.at - q.d) < 8 && s.rest >= 5))).sort((a, b) => a.d - b.d);
/** of the seats in reach, prefer a later one, one with a roof near it, and one a person has checked */
function best(ok: Place[], at: number, room: number) { return ok.map(q => [Math.abs(q.d - at) / Math.max(1, room) + (q.trust === 'mine' ? .12 : q.trust === 'unsure' ? -.35 : 0) + (q.kind === 'bench' ? .06 : 0), q] as const).sort((a, b) => b[0] - a[0])[0][1]; }
const restFor = (p: Person, e: number) => (p.moves === 'own' ? 4 : p.moves === 'chair' ? 3 : 6) + (e < 0 ? 3 : 0);
/** share of the way that has something overhead */
export function covered(o: Outing, to: number) { let c = 0, n = 0; for (let i = 1; i < o.path.length; i++) { const a = o.path[i - 1], b = o.path[i]; if (a.d >= to) break; const m = b.d - a.d; n += m; if (a.o > 0) c += m; } return n > 1 ? c / n : 0; }
export const shelters = (o: Outing) => o.places.filter(q => WARM.includes(q.kind));

// ---- weather ----
export interface HourView extends Hour { score: number; why: 'good' | 'cold' | 'wet' | 'wind' | 'dark' | 'ice' }
/** how kind each hour is to this person. Only for choosing between hours, never shown as a number */
export function hours(s: Sky, p: Person, now = Date.now()): HourView[] {
  const like = [2, 7, 12][p.cold]; return s.hours.filter(h => h.t > now - 3.6e6).slice(0, 30).map(h => {
    const cold = Math.max(0, like - h.feels) * [.9, 1.2, 1.6][p.cold], hot = Math.max(0, h.feels - 29) * 2, wet = h.wet * .5 + h.fall * 14, wind = Math.max(0, h.wind - 18) * .9, dark = h.light ? 0 : 16, ice = icy(s, h) ? 22 : 0, W: [HourView['why'], number][] = [['cold', cold], ['wet', wet], ['wind', wind], ['dark', dark], ['ice', ice]];
    W.sort((a, b) => b[1] - a[1]); const sum = cold + hot + wet + wind + dark + ice; return { ...h, score: -sum, why: W[0][1] < 7 ? 'good' : W[0][0] };
  });
}
export const icy = (s: Sky, h: Hour) => h.temp <= 1 && (h.fall > 0 || h.snow > 0 || s.hours.some(q => q.t <= h.t && q.t > h.t - 12 * 3.6e6 && q.fall > .1));
/** the best start in the next day and a bit, at a time people actually go out */
export function bestHour(H: HourView[]) { const ok = H.filter(h => { const x = new Date(h.t).getHours(); return x >= 8 && x <= 20; }); return ok.reduce<HourView | null>((b, h) => !b || h.score > b.score + 1.5 ? h : b, null); }
/** only what this person and this weather call for */
export function bring(o: Outing, h: Hour | null, ice: boolean): string[] {
  const p = o.person, out: string[] = [], pl = plan(o); if (h) { if (h.feels < [2, 7, 12][p.cold]) out.push(p.cold === 2 ? 'Gloves, a hat, and something to warm the hands' : 'Gloves and a hat'); if (h.wet > 35 || h.fall > .1) out.push('A hood or umbrella'); if (ice) out.push('Shoes with grip'); }
  if (pl.seats) out.push(h && h.feels < 12 ? 'Something warm to sit on' : 'A cushion for the bench'); if (p.moves !== 'chair' && pl.longest > pl.reach * 1.15) out.push(p.moves === 'aid' ? 'A wheelchair, for the long stretch' : 'A folding seat, for the long stretch'); out.push('A drink, and a phone with charge'); return out;
}

// ---- words ----
export const NAME: Record<Kind, string> = { bench: 'Bench', chair: 'Chairs', cover: 'Shelter', door: 'Entrance', stairs: 'Stairs', escalator: 'Escalator', block: 'Something in the way', people: 'Crowd', view: 'Something to see', lift: 'Elevator', ramp: 'Ramp', toilet: 'Restroom' };
export const nameOf = (q: Place) => q.name || (q.id === 'home' ? 'Back where you began' : q.id === 'turn' ? 'Turn back here' : NAME[q.kind]);
export const feet = () => /^en-(US|LR)|^my/.test(typeof navigator === 'undefined' ? 'en-US' : navigator.language);
const near = (v: number, s: number[]) => { for (const q of s) if (v < q * 12) return Math.max(q, Math.round(v / q) * q); const q = s[s.length - 1]; return Math.round(v / q) * q; };
/** distances are estimates, so they are rounded like estimates */
export function dist(m: number, us = feet()) { if (us) { const f = m * 3.281; return f > 2300 ? (f / 5280).toFixed(1) + ' mi' : near(f, [5, 10, 50, 100]) + ' ft'; } return m > 950 ? (m / 1000).toFixed(1) + ' km' : near(m, [1, 5, 10, 50]) + ' m'; }
export const mins = (m: number) => { const r = m < 1 ? 1 : m < 12 ? Math.round(m) : Math.round(m / 5) * 5; return r < 60 ? r + ' min' : (r / 60 | 0) + ' hr' + (r % 60 ? ' ' + r % 60 + ' min' : ''); };
export const deg = (c: number, us = feet()) => Math.round(us ? c * 9 / 5 + 32 : c) + '°';
export const newOuting = (id: string, person: Person): Outing => ({ id, title: '', made: Date.now(), edited: Date.now(), length: 0, measured: 'you', path: [], places: [], energy: 0, person, notes: [], coming: [] });
