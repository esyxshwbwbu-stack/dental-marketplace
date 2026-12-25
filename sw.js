// Service Worker بسيط: وجوده مع fetch handler يتيح تثبيت الموقع كتطبيق (PWA)
// الطلبات تذهب إلى الشبكة مباشرة، فالإعلانات تبقى دائماً محدّثة.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

// إشعارات الإدارة
self.addEventListener('push', (event) => {
  let data = { title: 'DentMarket', body: '', url: '/' };
  try { data = { ...data, ...event.data.json() }; } catch (e) {}
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, data: { url: data.url } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data.url || '/'));
});
