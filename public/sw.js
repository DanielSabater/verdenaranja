// Service Worker ultra liviano para instalación PWA sin interferir con la red ni con Supabase

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Solo manejar peticiones GET del mismo origen (no tocar Supabase ni APIs externas)
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Revalidar el HTML de arranque también en la aplicación instalada.
  const options = event.request.mode === "navigate" ? { cache: "no-cache" } : undefined
  event.respondWith(
    fetch(event.request, options).catch(() => caches.match(event.request))
  );
});
