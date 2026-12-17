// Guarda las pantallas en el dispositivo, para que el sistema abra sin señal. Los datos los maneja sincronia.js.
const ARCHIVOS = ['/', '/app.js', '/sincronia.js', '/rodeo.js', '/rutas.js', '/calculo.js', '/calculadora.js', '/estilo.css',
  '/sqlite/sql-wasm-browser.js', '/sqlite/sql-wasm-browser.wasm', '/manifest.webmanifest', '/icono-180.png', '/icono-192.png', '/icono-512.png'];
const PREFIJO = 'rodeo-';

// '/' se guarda al final: si está, esa versión quedó completa.
async function actual() {
  for (const n of await caches.keys()) if (n.startsWith(PREFIJO) && await (await caches.open(n)).match('/')) return n;
  return null;
}

// Baja todos los archivos juntos y cambia de versión de una vez: nunca quedan mezclados los nuevos con los viejos.
let enCurso = null;
const actualizar = () => (enCurso ??= (async () => {
  const bajados = await Promise.all(ARCHIVOS.map(async (a) => {
    const r = await fetch(a, { cache: 'no-cache', redirect: 'error' });
    const esperado = a === '/' ? 'text/html' : a.endsWith('.js') ? 'javascript' : '';
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes(esperado)) throw new Error(`No se pudo bajar ${a}`);
    return [a, r, await r.clone().arrayBuffer()];
  }));
  // La página de ingreso de una red wifi también es HTML: no es el sistema.
  if (!new TextDecoder().decode(bajados[0][2]).includes('src="app.js"')) throw new Error('La página no es la del sistema');
  const huellas = await Promise.all(bajados.map(([, , b]) => crypto.subtle.digest('SHA-256', b)));
  const total = await crypto.subtle.digest('SHA-256', await new Blob(huellas).arrayBuffer());
  const nombre = PREFIJO + [...new Uint8Array(total)].slice(0, 10).map((x) => x.toString(16).padStart(2, '0')).join('');
  const previo = await actual();
  if (previo === nombre) return;
  const nuevo = await caches.open(nombre);
  for (const [a, r] of bajados.toReversed()) await nuevo.put(a, r);
  for (const n of await caches.keys()) if (n !== nombre) await caches.delete(n);
})().finally(() => { enCurso = null; }));

self.addEventListener('install', (ev) => { ev.waitUntil(actualizar().then(() => self.skipWaiting())); });
self.addEventListener('activate', (ev) => { ev.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== location.origin) return;
  const camino = ev.request.mode === 'navigate' ? '/' : url.pathname;
  if (!ARCHIVOS.includes(camino) || url.pathname.startsWith('/api')) return;
  ev.respondWith((async () => {
    const nombre = await actual();
    return (nombre && await (await caches.open(nombre)).match(camino)) || fetch(ev.request);
  })());
  // La versión nueva se busca al abrir y se usa la próxima vez: abrir nunca espera a la señal.
  if (ev.request.mode === 'navigate') ev.waitUntil(actualizar().catch(() => {}));
});
