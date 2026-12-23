// Everything is kept on this device: outings in IndexedDB, the person in localStorage.
import type { Outing, Person } from './types.ts';
let db: Promise<IDBDatabase> | null = null; const mem = new Map<string, Outing>();
const open = () => db ??= new Promise((ok, no) => { const r = indexedDB.open('outside', 1); r.onupgradeneeded = () => r.result.createObjectStore('outings', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => { const d = await open(); return new Promise<T>((ok, no) => { const t = d.transaction('outings', mode), q = f(t.objectStore('outings')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
export const save = async (o: Outing) => { o.edited = Date.now(); mem.set(o.id, o); try { await run('readwrite', s => s.put(o)); } catch { /* private mode: it lasts as long as the page */ } };
/** keeps the time stamp, for something that came from someone else */
export const keep = async (o: Outing) => { mem.set(o.id, o); try { await run('readwrite', s => s.put(o)); } catch { /* */ } };
export const all = async (): Promise<Outing[]> => { let L: Outing[] = []; try { L = await run('readonly', s => s.getAll()); } catch { /* */ } const m = new Map([...mem, ...L.map(o => [o.id, o] as const)]); return [...m.values()].sort((a, b) => b.edited - a.edited); };
export const one = async (id: string) => { try { return await run<Outing | undefined>('readonly', s => s.get(id)) ?? mem.get(id); } catch { return mem.get(id); } };
export const drop = async (id: string) => { mem.delete(id); try { await run('readwrite', s => s.delete(id) as IDBRequest<undefined>); } catch { /* */ } };
const get = <T>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem('outside-' + k) ?? 'null') ?? d; } catch { return d; } }, set = (k: string, v: unknown) => { try { localStorage.setItem('outside-' + k, JSON.stringify(v)); } catch { /* */ } };
export const person = () => get<Person | null>('person', null), setPerson = (p: Person) => set('person', p), me = () => get<string>('me', ''), setMe = (n: string) => set('me', n);
