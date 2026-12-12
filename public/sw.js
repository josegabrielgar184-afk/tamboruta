/* TamboRuta · Service Worker
 *
 * Objetivo: que NUNCA quede atrapada una versión vieja después de desplegar en Vercel.
 *  - Páginas (HTML / navegación): red primero. Si no hay señal, se usa la última copia guardada.
 *  - /_expo/static/* (JS/CSS con hash en el nombre, nunca cambian): caché primero.
 *    Cada despliegue genera nombres nuevos, así que no hay riesgo de servir código viejo.
 *  - Otros archivos propios (íconos, imágenes de /assets): red primero, caché como respaldo.
 *  - Firebase, Cloudinary, mapas y demás dominios externos: no se tocan.
 *  - /offline.html (teléfonos de emergencia) se guarda al instalar: si no hay señal y
 *    tampoco hay copia de la app, se muestra esa página en vez de un error.
 *
 * Al cambiar este archivo, el navegador instala la versión nueva, que toma control al
 * instante (skipWaiting + clients.claim) y borra las cachés de versiones anteriores.
 */
const VERSION = 'v5-2026-12-12';
const CACHE_PAGINAS = `tamboruta-paginas-${VERSION}`;
const CACHE_ESTATICOS = `tamboruta-estaticos-${VERSION}`;
const MAX_ESTATICOS = 60;

const PRECARGA = ['/offline.html', '/icons/icon-192.png'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_PAGINAS)
      .then((cache) => cache.addAll(PRECARGA))
      .catch(() => {}) // si falla (sin señal al instalar), se reintenta en la próxima versión
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_PAGINAS && key !== CACHE_ESTATICOS)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Permite que la app pida activar una versión nueva al momento
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function limitarCache(nombre, maximo) {
  const cache = await caches.open(nombre);
  const keys = await cache.keys();
  if (keys.length > maximo) {
    await Promise.all(keys.slice(0, keys.length - maximo).map((k) => cache.delete(k)));
  }
}

async function redPrimeroPagina(req) {
  const cache = await caches.open(CACHE_PAGINAS);
  const url = new URL(req.url);
  try {
    // Sin opciones extra: el navegador no permite RequestInit en peticiones de navegación
    const res = await fetch(req);
    if (res && res.ok && url.pathname !== '/offline.html') cache.put('/index.html', res.clone());
    return res;
  } catch {
    if (url.pathname === '/offline.html') {
      const pagina = await cache.match('/offline.html');
      if (pagina) return pagina;
    }
    const copia = (await cache.match('/index.html')) || (await cache.match(req));
    if (copia) return copia;
    // Sin copia de la app: página de emergencia con los teléfonos (guardada al instalar)
    const emergencia = await cache.match('/offline.html');
    if (emergencia) return emergencia;
    return new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<body style="font-family:sans-serif;text-align:center;padding:40px">' +
        '<h2>Sin conexión</h2><p>Revisa tu señal y vuelve a intentar.</p></body>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' }, status: 503 }
    );
  }
}

async function cachePrimeroEstatico(req) {
  const cache = await caches.open(CACHE_ESTATICOS);
  const copia = await cache.match(req);
  if (copia) return copia;
  const res = await fetch(req);
  if (res && res.ok) {
    cache.put(req, res.clone());
    limitarCache(CACHE_ESTATICOS, MAX_ESTATICOS);
  }
  return res;
}

async function redPrimeroArchivo(req) {
  const cache = await caches.open(CACHE_ESTATICOS);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const copia = await cache.match(req);
    if (copia) return copia;
    throw new Error('sin conexión');
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase, Cloudinary, mapas: sin tocar
  if (url.pathname === '/sw.js') return;

  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(redPrimeroPagina(req));
    return;
  }

  if (url.pathname.startsWith('/_expo/static/')) {
    event.respondWith(cachePrimeroEstatico(req));
    return;
  }

  if (
    url.pathname.startsWith('/assets/') ||
    /\.(png|jpg|jpeg|webp|svg|ico|ttf|woff2?)$/i.test(url.pathname)
  ) {
    event.respondWith(redPrimeroArchivo(req));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
    })
  );
});
