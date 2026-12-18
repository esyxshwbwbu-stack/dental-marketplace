// Service Worker بسيط: وجوده مع fetch handler يتيح تثبيت الموقع كتطبيق (PWA)
// الطلبات تذهب إلى الشبكة مباشرة، فالإعلانات تبقى دائماً محدّثة.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
