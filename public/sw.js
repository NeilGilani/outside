// Lets OUTSIDE open with no signal after one visit. The list of files is filled in when the app is built.
// Models and their runtime are kept separately, by src/see.worker.ts.
const BOX = 'outside-shell-dev', FILES = [/* files */];
// Devices without a usable graphics chip can still use several processor cores, which is three times faster.
// Browsers allow that only when a page arrives with these two headers, so the page asks for them (src/see.ts) and gets them on its next visit.
const cores = () => caches.has('outside-cores');
const wrap = async r => { if (!r || !r.status || r.type === 'opaque' || !(await cores())) return r; const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin'); return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h }); };
self.addEventListener('install', e => { e.waitUntil(caches.open(BOX).then(c => c.addAll(['./', ...FILES])).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('outside-shell') && n !== BOX).map(n => caches.delete(n)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || /\/(models|ort)\//.test(u.pathname)) return;
  // the page itself: the newest one if it can be reached quickly, otherwise the kept one
  if (e.request.mode === 'navigate') { e.respondWith((async () => { const kept = await caches.match('./', { ignoreSearch: true, ignoreVary: true }); try { return await wrap(await Promise.race([fetch(e.request), new Promise((_, no) => setTimeout(no, kept ? 3000 : 60000))])); } catch { return (await wrap(kept)) ?? Response.error(); } })()); return; }
  e.respondWith(caches.match(e.request, { ignoreSearch: true, ignoreVary: true }).then(async hit => wrap(hit || await fetch(e.request))));
});
