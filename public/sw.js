// Guarda las pantallas en el dispositivo, para que el sistema abra sin señal. Los datos los maneja sincronia.js.
const ARCHIVOS = ['/', '/app.js', '/sincronia.js', '/rodeo.js', '/rutas.js', '/calculo.js', '/calculadora.js', '/entender.js', '/camara.js', '/voz.js', '/ayuda.js', '/ia/ia.js', '/estilo.css',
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
  for (const n of await caches.keys()) if (n.startsWith(PREFIJO) && n !== nombre) await caches.delete(n);
})().finally(() => { enCurso = null; }));

self.addEventListener('install', (ev) => { ev.waitUntil(actualizar().then(() => self.skipWaiting())); });
self.addEventListener('activate', (ev) => { ev.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== location.origin) return;
  // La cámara y la voz se bajan aparte, cuando se las pide (ver ia/ia.js).
  if (url.pathname.startsWith('/ia/') && !ARCHIVOS.includes(url.pathname)) {
    ev.respondWith(caches.match(url.pathname).then((r) => r ?? fetch(ev.request)));
    return;
  }
  const camino = ev.request.mode === 'navigate' ? '/' : url.pathname;
  if (!ARCHIVOS.includes(camino) || url.pathname.startsWith('/api')) return;
  ev.respondWith((async () => {
    const nombre = await actual();
    return (nombre && await (await caches.open(nombre)).match(camino)) || fetch(ev.request);
  })());
  // La versión nueva se busca al abrir y se usa la próxima vez: abrir nunca espera a la señal.
  if (ev.request.mode === 'navigate') ev.waitUntil(actualizar().catch(() => {}));
});

/* ---------- Subir con Rodeo cerrado ----------
   Lo cargado sin señal queda en la cola del dispositivo (ver sincronia.js). Donde el navegador lo permite
   (Android y computadoras con Chrome o Edge), pide que lo despierten al volver la señal y lo sube solo,
   aunque nadie abra Rodeo. En iPhone no existe: se sube al abrirlo. */
const LOTE = 50, MAX_TEXTO = 150_000;

const abrirCola = () => new Promise((ok, mal) => {
  const p = indexedDB.open('rodeo', 1);
  p.onupgradeneeded = () => p.transaction.abort(); // sin cola todavía: nada que subir
  p.onsuccess = () => ok(p.result);
  p.onerror = () => mal(p.error);
});
const usarCola = (db, modo, accion) => new Promise((ok, mal) => {
  const tx = db.transaction('cargas', modo, { durability: 'strict' });
  const r = accion(tx.objectStore('cargas'));
  tx.oncomplete = () => ok(r?.result);
  tx.onerror = tx.onabort = () => mal(tx.error);
});

async function subirCola() {
  let db;
  try { db = await abrirCola(); } catch { return; }
  try {
    const pendientes = (await usarCola(db, 'readonly', (a) => a.getAll()))
      .filter((c) => c.estado === 'pendiente').sort((x, y) => x.id - y.id);
    for (const empresa of new Set(pendientes.map((c) => c.empresa))) {
      const lista = pendientes.filter((c) => c.empresa === empresa);
      while (lista.length) {
        const lote = [];
        let largo = 0;
        while (lista.length && lote.length < LOTE) {
          largo += JSON.stringify(lista[0]).length;
          if (lote.length && largo > MAX_TEXTO) break;
          lote.push(lista.shift());
        }
        const r = await fetch('/api/operaciones', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Empresa': String(empresa) },
          body: JSON.stringify({ operaciones: lote.map(({ id, dia, metodo, camino, dato, quien }) => ({ id, dia, metodo, camino, dato, quien })) }),
          signal: AbortSignal.timeout(60_000),
        });
        // Sesión vencida o se entró con otra empresa: quedan para cuando se abra Rodeo.
        if (r.status === 401) break;
        const respuesta = r.ok && (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null;
        // Sin respuesta del sistema (señal mala, wifi con página de ingreso): el navegador vuelve a intentar.
        if (respuesta?.resultados?.length !== lote.length) throw new Error('No se pudo subir: se reintenta más tarde.');
        const ahora = Date.now();
        await usarCola(db, 'readwrite', (a) => {
          for (const [i, c] of lote.entries()) {
            const { ok, error } = respuesta.resultados[i];
            a.put(ok ? { ...c, estado: 'subida', subida: ahora } : { ...c, estado: 'rechazada', error });
          }
        });
        new BroadcastChannel('rodeo').postMessage('cambio'); // si Rodeo está abierto, se entera
      }
    }
  } finally { db.close(); }
}

// El mismo candado que usa la página: nunca suben los dos a la vez. Igual el sistema no duplica una carga.
self.addEventListener('sync', (ev) => {
  if (ev.tag === 'rodeo-subir') ev.waitUntil(navigator.locks.request('rodeo-subir', subirCola));
});
