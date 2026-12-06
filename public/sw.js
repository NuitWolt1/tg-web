self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Новое сообщение', {
    body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: d.chat, renotify: true, data: { chat: d.chat },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => (l[0] ? l[0].focus() : clients.openWindow('/'))));
});
