// Shows notifications from the workshop. It keeps no copies of pages or records.
self.addEventListener('install',() => self.skipWaiting());
self.addEventListener('activate',event => event.waitUntil(self.clients.claim()));

self.addEventListener('push',event => {
  let news = {};
  try { news = event.data.json(); } catch { /* Browsers require something to be shown, so the plain text below stands in. */ }
  event.waitUntil(self.registration.showNotification(news.title || 'MakerHub',{
    body:news.body || 'There is news in your workshop.',icon:'/icon-192.png',data:{ url:news.url },
    // Stays until it is dealt with, where the browser allows that. A second reply on one request is announced like the first.
    requireInteraction:true,...(news.tag && { tag:news.tag,renotify:true }),
  }));
});

self.addEventListener('notificationclick',event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/',self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type:'window' });
    // Reuses a window that is already on the same side. A half-filled form is never taken over.
    const away = url.pathname === '/request' ? /^#(request|reset-email)(\?|$)/ : /^#(request|track|mine|reset-email)(\?|$)/;
    const open = windows.find(client => {
      const at = new URL(client.url);
      return at.pathname + at.search === url.pathname + url.search && !away.test(at.hash);
    });
    if (!open) return self.clients.openWindow(url.href);
    open.postMessage({ open:url.hash });
    await open.focus();
  })());
});
