// Trabajo sin señal. Con señal se usa el servidor, como siempre. Sin señal, se usa una copia de los datos en este
// dispositivo, con las mismas reglas, y lo que se carga queda en una cola que se sube sola cuando vuelve la señal.
// Todo se guarda en IndexedDB: sobrevive a cerrar el navegador y a apagar el teléfono.
import { crearRodeo, hoy } from './rodeo.js';
import { aplicarOperacion, buscarRuta, NO_PERMITIDO, permitido, quienDe } from './rutas.js';

const CADA = 20_000; // cada cuánto se prueba si volvió la señal
const REFRESCO = 5 * 60_000; // cada cuánto se renueva la copia, con señal
const MAX_LOTE = 50, MAX_TEXTO = 150_000;
const ES_LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

export class SinSenal extends Error {
  constructor(mensaje = 'Sin señal, y este dispositivo todavía no tiene los datos. Abrí el sistema una vez con señal.') { super(mensaje); }
}
class SesionVencida extends Error {}

let empresa = null;
let base = null; // última copia bajada: { version, tablas, precios, cuando }
let rodeo = null; // la copia más lo cargado acá, lista para usar
let cargas = new Map(); // id → carga; estado: pendiente, rechazada o subida (todavía no está en la copia)
let conSenal = true, vencida = false, subiendo = false;
let listo = Promise.resolve();
let alCambiar = () => {};

const enEstado = (estado) => [...cargas.values()].filter((c) => c.empresa === empresa?.id && c.estado === estado).sort((x, y) => x.id - y.id);
const hayPendientes = () => enEstado('pendiente').length > 0;

export const situacion = () => ({ conSenal, vencida, subiendo, cuando: base?.cuando ?? null, pendientes: enEstado('pendiente'), rechazadas: enEstado('rechazada') });
export const escuchar = (f) => { alCambiar = f; };

/* ---------- Depósito del dispositivo ---------- */

let deposito;
const abrirDeposito = () => new Promise((ok, mal) => {
  const p = indexedDB.open('rodeo', 1);
  p.onupgradeneeded = () => {
    p.result.createObjectStore('bases');
    p.result.createObjectStore('datos');
    p.result.createObjectStore('cargas', { keyPath: 'id' });
  };
  p.onsuccess = () => ok(p.result);
  p.onerror = () => mal(p.error);
});
// Termina recién cuando quedó escrito de verdad.
async function usarDeposito(almacen, modo, accion) {
  const db = await (deposito ??= abrirDeposito());
  return new Promise((ok, mal) => {
    const tx = db.transaction(almacen, modo, { durability: 'strict' });
    const r = accion(tx.objectStore(almacen));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = tx.onabort = () => mal(tx.error);
  });
}
const escribir = (almacen, accion) => usarDeposito(almacen, 'readwrite', accion);
const leer = (almacen, accion) => usarDeposito(almacen, 'readonly', accion);

// Las otras pestañas abiertas comparten la cola.
const canal = new BroadcastChannel('rodeo');
canal.onmessage = () => { listo = listo.then(leerTodo).catch(console.error); };

async function leerCargas() {
  cargas = new Map((await leer('cargas', (a) => a.getAll())).map((c) => [c.id, c]));
}
async function leerTodo() {
  await leerCargas();
  const guardada = await leer('bases', (a) => a.get(empresa.id));
  if (guardada) {
    SQL = await cargarMotor();
    base = guardada;
    reconstruir();
  }
  alCambiar();
}

async function guardarCargas(lista) {
  await escribir('cargas', (a) => { for (const c of lista) a.put(c); });
  for (const c of lista) cargas.set(c.id, c);
  canal.postMessage('cambio');
  alCambiar();
}

/* ---------- Copia de los datos, con las reglas del servidor ---------- */

let motor, SQL;
const cargarMotor = () => (motor ??= new Promise((ok, mal) => {
  const s = document.createElement('script');
  s.src = '/sqlite/sql-wasm-browser.js';
  s.onload = ok;
  s.onerror = () => mal(new Error('No se pudo preparar el trabajo sin señal.'));
  document.head.append(s);
}).then(() => window.initSqlJs({ locateFile: () => '/sqlite/sql-wasm-browser.wasm' }))
  .catch((e) => { motor = null; throw e; }));

// Le da a la base del navegador la forma de la de Node, que es la que esperan las reglas.
function comoNode(db) {
  const con = (sql, datos, accion) => {
    const s = db.prepare(sql);
    try {
      s.bind(datos);
      return accion(s);
    } finally { s.free(); }
  };
  return {
    exec: (sql) => { db.exec(sql); },
    close: () => db.close(),
    prepare: (sql) => ({
      all: (...d) => con(sql, d, (s) => {
        const filas = [];
        while (s.step()) filas.push(s.getAsObject());
        return filas;
      }),
      get: (...d) => con(sql, d, (s) => (s.step() ? s.getAsObject() : undefined)),
      run: (...d) => con(sql, d, (s) => {
        s.step();
        return { changes: db.getRowsModified(), lastInsertRowid: db.exec('SELECT last_insert_rowid()')[0].values[0][0] };
      }),
    }),
  };
}

function reconstruir() {
  const nuevo = crearRodeo(comoNode(new SQL.Database()));
  nuevo.cargarTablas(Object.fromEntries(base.tablas.map(([t, columnas, filas]) =>
    [t, filas.map((f) => Object.fromEntries(columnas.map((c, i) => [c, f[i]])))])));
  const vigentes = [...enEstado('subida'), ...enEstado('pendiente')].sort((x, y) => x.id - y.id);
  for (const c of vigentes) {
    // Si ya no corresponde con los datos nuevos, lo va a informar el servidor al subirla.
    try { aplicarOperacion(nuevo, c); } catch { /* sigue con las demás */ }
  }
  rodeo?.cerrar();
  rodeo = nuevo;
}

async function bajarBase() {
  const inicio = Date.now();
  const r = await pedir(`base?version=${base?.version ?? ''}`, 'GET', undefined, { espera: 60_000 });
  SQL = await cargarMotor();
  base = r.igual ? { ...base, cuando: inicio } : { version: r.version, tablas: r.tablas, precios: r.precios, cuando: inicio };
  const incluidas = enEstado('subida').filter((c) => c.subida <= inicio);
  for (const c of incluidas) cargas.delete(c.id);
  if (!r.igual || incluidas.length || !rodeo) reconstruir();
  await escribir('bases', (a) => a.put(base, empresa.id));
  if (incluidas.length) await escribir('cargas', (a) => { for (const c of incluidas) a.delete(c.id); });
  canal.postMessage('cambio');
}

/* ---------- Red ---------- */

async function pedir(camino, metodo = 'GET', dato, { espera = 10_000, encabezados = {} } = {}) {
  let r, respuesta;
  try {
    if (!navigator.onLine && !ES_LOCAL) throw new Error('sin red');
    r = await fetch(`/api/${camino}`, {
      method: metodo,
      headers: {
        ...(dato && { 'Content-Type': 'application/json' }),
        ...(empresa && { 'X-Empresa': empresa.id }),
        ...encabezados,
      },
      body: dato && JSON.stringify(dato),
      signal: AbortSignal.timeout(espera),
    });
    // La página de ingreso de una red wifi no es una respuesta del sistema.
    respuesta = await r.json();
  } catch { throw new SinSenal(); }
  if (r.status === 401) throw new SesionVencida(respuesta?.error);
  if (r.status >= 500) throw new SinSenal(respuesta?.error);
  if (!r.ok) throw new Error(respuesta?.error ?? 'El sistema rechazó el pedido.');
  return respuesta;
}

// Creciente y único: hace de número de carga y de id de lo que se crea.
let ultimo = 0;
const nuevoNumero = () => (ultimo = Math.max(Date.now() * 1000 + Math.floor(Math.random() * 1000), ultimo + 100_000));

const DIRECTOS = /^(sesion|empresas|respaldo|clientes.*)$/; // no tienen sentido sin el servidor

export async function api(camino, metodo = 'GET', dato) {
  if (DIRECTOS.test(camino)) return pedir(camino, metodo, dato, { espera: 20_000 });
  const porRed = () => conSenal && !vencida && !hayPendientes();

  if (metodo === 'GET') {
    if (porRed()) {
      try {
        return await pedir(camino);
      } catch (e) {
        if (e instanceof SesionVencida) {
          location.reload();
          return new Promise(() => {});
        }
        if (!(e instanceof SinSenal)) throw e;
        perderSenal();
        await listo.catch(() => {});
        if (!rodeo) throw e;
      }
    }
    await listo.catch(() => {});
    if (!rodeo) throw new SinSenal();
    if (camino === 'calculadora') return { precios: structuredClone(base.precios), propios: rodeo.ajustes() };
    const ruta = buscarRuta('GET', `/api/${camino}`);
    if (!ruta) throw new Error('Para esto hace falta señal.');
    return ruta.hacer(rodeo);
  }

  // Un empleado no puede dejar en la cola algo que el sistema después le va a rechazar.
  if (!permitido(empresa?.rol, metodo, camino)) throw new Error(NO_PERMITIDO);
  // Quién la hizo queda con la carga: si se sube más tarde, figura igual.
  const carga = { id: nuevoNumero(), empresa: empresa.id, nombreEmpresa: empresa.nombre, dia: hoy(), metodo, camino, dato, quien: quienDe(empresa) };
  if (porRed()) {
    try {
      const r = await pedir(camino, metodo, dato, { espera: 20_000, encabezados: { 'X-Operacion': carga.id, 'X-Dia': carga.dia } });
      // La copia del dispositivo la tiene que incluir, por si la señal se corta enseguida.
      guardarCargas([{ ...carga, estado: 'subida', subida: Date.now() }]).catch(console.error);
      try { if (rodeo) aplicarOperacion(rodeo, carga); } catch { /* se corrige con la próxima copia */ }
      programarBase();
      return r;
    } catch (e) {
      if (e instanceof SesionVencida) vencida = true;
      else if (e instanceof SinSenal) perderSenal();
      else throw e;
      await listo.catch(() => {});
      if (!rodeo) throw e;
      // Puede haber llegado aunque se cortara la respuesta: se guarda con el mismo número y no se duplica.
    }
  }
  await listo.catch(() => {});
  if (!rodeo) throw new SinSenal();
  const texto = describir(carga);
  const resultado = aplicarOperacion(rodeo, carga);
  try {
    await guardarCargas([{ ...carga, texto, estado: 'pendiente' }]);
    subirEnSegundoPlano();
  } catch {
    reconstruir();
    throw new Error('No se pudo guardar en este dispositivo. Puede que no tenga espacio: liberá un poco y probá de nuevo.');
  }
  return resultado;
}

// iPhone y iPad no dejan que una página suba nada estando cerrada: ahí la cola sube al abrir Rodeo con señal.
export const subeCerrada = 'sync' in (globalThis.ServiceWorkerRegistration?.prototype ?? {});

// Pide al navegador que suba la cola apenas haya señal, aunque Rodeo esté cerrado (ver sw.js).
function subirEnSegundoPlano() {
  navigator.serviceWorker?.ready.then((r) => r.sync?.register('rodeo-subir')).catch(() => {});
}

function perderSenal() {
  conSenal = false;
  alCambiar();
}

/* ---------- Subir ---------- */

let enCurso = null;
// Solo una pestaña sube a la vez.
export const sincronizar = () => (enCurso ??= navigator.locks.request('rodeo-subir', subir)
  .catch((e) => {
    if (e instanceof SesionVencida) vencida = true;
    else {
      conSenal = false;
      if (!(e instanceof SinSenal)) console.error(e);
    }
    return 0;
  }).finally(() => {
    enCurso = null;
    subiendo = false;
    alCambiar();
    if (conSenal && !vencida && hayPendientes()) setTimeout(sincronizar, 1000);
  }));

async function subir() {
  if (!empresa || vencida) return 0;
  await listo.catch(() => {});
  await leerCargas(); // otra pestaña pudo haber subido
  let subidas = 0;
  while (hayPendientes()) {
    subiendo = true;
    alCambiar();
    const lote = [];
    let largo = 0;
    for (const c of enEstado('pendiente').slice(0, MAX_LOTE)) {
      largo += JSON.stringify(c).length;
      if (lote.length && largo > MAX_TEXTO) break;
      lote.push(c);
    }
    const { resultados } = await pedir('operaciones', 'POST',
      { operaciones: lote.map(({ id, dia, metodo, camino, dato, quien }) => ({ id, dia, metodo, camino, dato, quien })) }, { espera: 60_000 });
    if (resultados?.length !== lote.length) throw new SinSenal();
    await guardarCargas(lote.map((c, i) => (resultados[i].ok
      ? { ...c, estado: 'subida', subida: Date.now() } : { ...c, estado: 'rechazada', error: resultados[i].error })));
    subidas += resultados.filter((r) => r.ok).length;
  }
  await bajarBase();
  conSenal = true;
  return subidas;
}

let relojBase;
function programarBase() {
  clearTimeout(relojBase);
  relojBase = setTimeout(sincronizar, CADA);
}

/* ---------- Cargas que el sistema no aceptó ---------- */

export async function reintentar(ids) {
  await guardarCargas(ids.map((id) => ({ ...cargas.get(id), estado: 'pendiente', error: undefined })));
  if (rodeo) reconstruir();
  subirEnSegundoPlano();
  return sincronizar();
}
export async function descartar(id) {
  await escribir('cargas', (a) => a.delete(id));
  cargas.delete(id);
  if (rodeo) reconstruir();
  canal.postMessage('cambio');
  alCambiar();
}

// Para que se entienda qué es cada carga sin tener que abrir nada.
function describir({ metodo, camino, dato }) {
  const [que, id, accion] = camino.split('/');
  const nombrar = (n) => {
    try {
      const a = rodeo.ficha(n);
      return a.caravana + (a.color_caravana ? ` (${a.color_caravana})` : '');
    } catch { return 'un animal'; }
  };
  const fecha = (f) => (f ? ` el ${f.split('-').reverse().join('/')}` : '');
  const varios = (ids) => ids.slice(0, 3).map(nombrar).join(', ') + (ids.length > 3 ? ` y ${ids.length - 3} más` : '');
  const borrar = metodo === 'DELETE';
  if (que === 'animales' && !id) return `Cargar ${dato.caravana} (${dato.color_caravana}): ${dato.tipo}, en ${dato.campo} / ${dato.potrero}`;
  if (que === 'animales' && !accion) {
    if (borrar) return `Borrar la ficha ${nombrar(id)}`;
    return `Cambiar ${nombrar(id)}: ${Object.entries(dato).map(([c, v]) => `${c.replaceAll('_', ' ')} ${v || 'en blanco'}`).join(', ')}`;
  }
  if (accion === 'pesajes') return `Pesar ${nombrar(id)}: ${dato.kilos} kg${fecha(dato.fecha)}`;
  if (accion === 'baja') return borrar ? `Volver al stock ${nombrar(id)}` : `Baja de ${nombrar(id)} por ${dato.motivo.toLowerCase()}${dato.kilos ? `, ${dato.kilos} kg` : ''}${fecha(dato.fecha)}`;
  if (accion === 'problemas') return `Problema en ${nombrar(id)}: ${[dato.problema, dato.detalle].filter(Boolean).join(', ')}${fecha(dato.fecha)}`;
  if (que === 'eventos' && !borrar) return `${[dato.tipo === 'Aborto' ? 'Pérdida de preñez' : dato.tipo, dato.resultado, dato.meses && `${dato.meses} meses`].filter(Boolean).join(', ')}: ${varios(dato.ids)}${fecha(dato.fecha)}`;
  if (que === 'sanidad' && !borrar) return `${[dato.tratamiento, dato.producto, dato.dosis].filter(Boolean).join(', ')}: ${varios(dato.ids)}${fecha(dato.fecha)}`;
  if (que === 'pases') return `Pasar a ${dato.etapa}: ${varios(dato.ids)}`;
  if (que === 'grupo') {
    const { campo, potrero, ...datos } = dato.cambios;
    return campo ? `Mover a ${campo} / ${potrero}: ${varios(dato.ids)}`
      : `Modificar ${varios(dato.ids)}: ${Object.entries(datos).map(([c, v]) => `${c.replaceAll('_', ' ')} ${v}`).join(', ')}`;
  }
  if (que === 'potreros') return `${borrar ? 'Quitar' : 'Agregar'} el potrero ${dato.campo} / ${dato.potrero}`;
  if (que === 'metas') return `Meta de ${dato.etapa}: ${dato.kilos || 'ninguna'}${dato.kilos ? ' kg' : ''}`;
  if (que === 'calculadora') return 'Cambiar un dato de la calculadora';
  if (que === 'problemas' && !borrar) return 'Marcar un problema como resuelto';
  return `Borrar un registro de ${{ pesajes: 'pesaje', eventos: 'reproducción', sanidad: 'sanidad', problemas: 'problema' }[que] ?? que}`;
}

/* ---------- Entrar y salir ---------- */

// Devuelve lo mismo que GET /api/sesion. Sin señal, sigue con la última empresa que entró en este dispositivo.
export async function abrir() {
  let sesion;
  try {
    sesion = await pedir('sesion');
  } catch (e) {
    const guardada = await leer('datos', (a) => a.get('empresa')).catch(() => null);
    if (!(e instanceof SinSenal) || !guardada) throw e;
    conSenal = false;
    sesion = { empresa: guardada };
  }
  if (!sesion.empresa) return sesion;
  empresa = sesion.empresa;
  try {
    await escribir('datos', (a) => a.put(empresa, 'empresa'));
    await leerCargas();
    // De otra empresa quedan solo las cargas sin subir, nunca sus datos.
    await escribir('bases', (a) => {
      a.getAllKeys().onsuccess = (ev) => { for (const k of ev.target.result) if (k !== empresa.id) a.delete(k); };
    });
    listo = leerTodo();
    listo.catch(console.error).then(() => { if (hayPendientes()) subirEnSegundoPlano(); }).then(sincronizar);
    navigator.storage?.persist?.(); // pide que el navegador no borre los datos para hacer lugar
  } catch (e) {
    console.error('Este navegador no permite guardar datos: el sistema funciona solo con señal.', e);
    return sesion;
  }
  setInterval(() => {
    if (document.hidden) return;
    if (!conSenal || hayPendientes() || !base || Date.now() - base.cuando > REFRESCO) sincronizar();
  }, CADA);
  window.addEventListener('online', sincronizar);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!conSenal || hayPendientes())) sincronizar();
    if (document.hidden && hayPendientes()) {
      if (subeCerrada) subirEnSegundoPlano(); // por si la cierran antes de que vuelva la señal
      else sincronizar(); // último intento: el teléfono da unos segundos antes de dormirla
    }
  });
  return sesion;
}

export async function cargasDelDispositivo() {
  try {
    const lista = (await leer('cargas', (a) => a.getAll())).filter((c) => c.estado !== 'subida');
    return [...new Set(lista.map((c) => c.nombreEmpresa))].map((nombre) => ({ nombre, cuantas: lista.filter((c) => c.nombreEmpresa === nombre).length }));
  } catch { return []; }
}

export async function salir() {
  const faltan = enEstado('pendiente').length + enEstado('rechazada').length;
  if (faltan) throw new Error('Hay cargas que todavía no se subieron. Esperá a tener señal o revisalas en "Cargas por subir".');
  await pedir('sesion', 'DELETE');
  await escribir('bases', (a) => a.clear());
  await escribir('datos', (a) => a.clear());
  await escribir('cargas', (a) => { for (const c of enEstado('subida')) a.delete(c.id); });
}
