// Service worker: notificações + funcionar sem internet.
// Ao mudar algo neste arquivo, aumente a versão para o celular atualizar.
const VERSAO = 'escala-v2';
const ESSENCIAIS = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/badge-96.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSAO);
    await cache.addAll(ESSENCIAIS);
    // guarda também os arquivos principais do app citados no index.html
    try {
      const html = await (await fetch('/index.html', { cache: 'no-store' })).text();
      const arquivos = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => '/' + m[1].replace(/^\//, ''));
      await cache.addAll(arquivos);
    } catch { /* tenta de novo na próxima visita */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const nome of await caches.keys()) if (nome !== VERSAO) await caches.delete(nome);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Dados do Supabase: sempre pela internet (o app guarda a última versão sozinho)
  if (url.hostname.endsWith('supabase.co')) return;

  // Páginas: tenta a internet; sem conexão, abre o app salvo
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const resp = await fetch(req);
        const cache = await caches.open(VERSAO);
        cache.put('/index.html', resp.clone());
        return resp;
      } catch {
        return (await caches.match('/index.html')) || (await caches.match('/'));
      }
    })());
    return;
  }

  // Arquivos do app, fontes e a logo: usa o salvo e atualiza por trás
  const mesmoSite = url.origin === self.location.origin;
  const externoUtil = /fonts\.(googleapis|gstatic)\.com$|gstatic\.com$/.test(url.hostname);
  if (!mesmoSite && !externoUtil) return;

  event.respondWith((async () => {
    const cache = await caches.open(VERSAO);
    const salvo = await cache.match(req);
    const daRede = fetch(req).then((resp) => {
      if (resp && (resp.ok || resp.type === 'opaque')) cache.put(req, resp.clone());
      return resp;
    }).catch(() => null);
    return salvo || (await daRede) || new Response('', { status: 504 });
  })());
});

// ---------- Notificações ----------
self.addEventListener('push', (event) => {
  let dados = {};
  try { dados = event.data ? event.data.json() : {}; } catch { dados = { body: event.data && event.data.text() }; }
  const titulo = dados.title || 'Escala · Verbo da Vida';
  event.waitUntil(
    self.registration.showNotification(titulo, {
      body: dados.body || '',
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { url: dados.url || '/inicio' },
      vibrate: [120, 60, 120],
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/inicio';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((abas) => {
      for (const aba of abas) {
        if ('focus' in aba) { aba.navigate(url); return aba.focus(); }
      }
      return self.clients.openWindow(url);
    }),
  );
});
