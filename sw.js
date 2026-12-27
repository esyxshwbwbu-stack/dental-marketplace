// Service Worker (الحد الأدنى للعمل بدون نت)
// - ملفات الموقع (HTML و JS و CSS): تُجلب من الشبكة إذا متوفرة وتُحفظ، وإذا انقطع النت تُفتح النسخة المحفوظة.
// - بيانات الإعلانات والتدريبات من Supabase (طلبات GET فقط): نفس الطريقة، آخر نسخة محمّلة تظهر بدون نت.
// - أي تغيير مستقبلي في الموقع: غيّر رقم النسخة أدناه (v2 ← v3) حتى تنحذف الكاش القديم.

const SHELL = 'dm-shell-v2';
const DATA = 'dm-data-v2';
const SHELL_FILES = ['./', 'index.html', 'app.js', 'style.css'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.all(SHELL_FILES.map((u) => cache.add(u).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isData = url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/rest/v1/');
  const isShell = url.origin === self.location.origin;
  if (!isData && !isShell) return;
  event.respondWith(networkFirst(req, isData ? DATA : SHELL, isData));
});

async function networkFirst(req, cacheName, isData) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req)
      || (isData ? undefined : await cache.match(req, { ignoreSearch: true }))
      || (req.mode === 'navigate' ? await cache.match('index.html') : undefined);
    if (hit) return hit;
    throw err;
  }
}
