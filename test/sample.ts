import { newOuting } from '../src/plan.ts'; import type { Outing, Place, Kind, Trust } from '../src/types.ts';
/** made-up outing, only for tests */
export function sample(): Outing {
  const o = newOuting('test1', { name: 'Grandma', moves: 'aid', stairs: false, rest: 60, cold: 2, out: 60 }); o.title = 'Riverside walk'; o.length = 210; o.measured = 'steps'; let x = 0, y = 0, h = .5; for (let d = 0; d <= 210; d += .7) { h += Math.sin(d / 28) * .012 + (d > 90 && d < 120 ? .03 : 0) - (d > 150 ? .015 : 0); x += Math.sin(h) * .7; y += Math.cos(h) * .7; o.path.push({ x, y, d, t: d, o: d > 60 && d < 95 ? 1 : 0 }); }
  const P = (id: string, kind: Kind, d: number, side: number, trust: Trust, name?: string): Place => ({ id, kind, d, side, trust, t: 0, name }); o.places = [P('a', 'bench', 48, 2, 'mine'), P('b', 'cover', 78, -3, 'seen'), P('c', 'chair', 98, 3, 'seen'), P('d', 'stairs', 118, -4, 'seen'), P('e', 'ramp', 122, 4, 'mine'), P('f', 'bench', 150, 2, 'unsure'), P('g', 'view', 205, 2, 'mine', 'The river'), P('h', 'bench', 200, -2, 'mine')]; o.places[3].rail = true; o.goal = 'g'; return o;
}
