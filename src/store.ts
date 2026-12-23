// Everything is kept on this device: outings in IndexedDB, the person in localStorage.
import type { Outing, Person, Place, Step } from './types.ts';
let db: Promise<IDBDatabase> | null = null; const mem = new Map<string, Outing>();
const open = () => db ??= new Promise((ok, no) => { const r = indexedDB.open('outside', 1); r.onupgradeneeded = () => r.result.createObjectStore('outings', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => { const d = await open(); return new Promise<T>((ok, no) => { const t = d.transaction('outings', mode), q = f(t.objectStore('outings')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
export const save = async (o: Outing) => { o.edited = Date.now(); mem.set(o.id, o); try { await run('readwrite', s => s.put(o)); } catch { /* private mode: it lasts as long as the page */ } };
/** keeps the time stamp, for something that came from someone else */
export const keep = async (o: Outing) => { mem.set(o.id, o); try { await run('readwrite', s => s.put(o)); } catch { /* */ } };
export const all = async (): Promise<Outing[]> => { let L: Outing[] = []; try { L = await run('readonly', s => s.getAll()); } catch { /* */ } const m = new Map([...mem, ...L.map(o => [o.id, o] as const)]); m.delete('draft'); return [...m.values()].sort((a, b) => b.edited - a.edited); };
export const one = async (id: string) => { try { return await run<Outing | undefined>('readonly', s => s.get(id)) ?? mem.get(id); } catch { return mem.get(id); } };
export const drop = async (id: string) => { mem.delete(id); try { await run('readwrite', s => s.delete(id) as IDBRequest<undefined>); } catch { /* */ } };
/** the walk being scanned right now, kept as it grows. If the phone closes the page, the walk is still there when it opens again */
export interface Draft { id: 'draft'; edited: number; places: Place[]; walk: { path: Step[]; d: number; t: number; moved: boolean; gps: number; fix: { lat: number; lon: number; acc: number } | null } }
export const setDraft = (d: Omit<Draft, 'id' | 'edited'>) => run('readwrite', s => s.put({ ...d, id: 'draft', edited: Date.now() })).then(() => { }, () => { }), dropDraft = () => drop('draft');
export const draft = async (): Promise<Draft | null> => { try { const d = await run<Draft | undefined>('readonly', s => s.get('draft')); if (d && Date.now() - d.edited < 36e5 && (d.places.length || d.walk.d > 8)) return d; if (d) void dropDraft(); } catch { /* */ } return null; };
/** the plan that is open in this tab, so a reload comes back to it */
export const openNow = (id: string | null) => { try { if (id) sessionStorage.setItem('outside-at', id); else sessionStorage.removeItem('outside-at'); } catch { /* */ } }, wasOpen = () => { try { return sessionStorage.getItem('outside-at'); } catch { return null; } };
const get = <T>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem('outside-' + k) ?? 'null') ?? d; } catch { return d; } }, set = (k: string, v: unknown) => { try { localStorage.setItem('outside-' + k, JSON.stringify(v)); } catch { /* */ } };
export const person = () => get<Person | null>('person', null), setPerson = (p: Person) => set('person', p), me = () => get<string>('me', ''), setMe = (n: string) => set('me', n);
