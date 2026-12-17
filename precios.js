// Precios de referencia para la calculadora de engorde. Se consultan una vez por día, desde las 8, en fuentes públicas.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hoy } from './datos.js';

const DIA = 86400000;
const REINTENTO = 3 * 60 * 60 * 1000;

const aNumero = (t) => Number(t.replace(/\./g, '').replace(',', '.'));
const aFecha = (t) => t.split('/').reverse().join('-');
const aTexto = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const haceDias = (n) => new Date(Date.now() - n * DIA).toISOString().slice(0, 10);
// El archivo oficial escribe las provincias sin tildes.
const CON_TILDE = { Cordoba: 'Córdoba', 'Entre Rios': 'Entre Ríos', Neuquen: 'Neuquén', 'Rio Negro': 'Río Negro', Tucuman: 'Tucumán' };
const mediana = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
function buscar(texto, patron) {
  const m = texto.match(patron);
  if (!m) throw new Error('La página cambió o no publicó el precio.');
  return m;
}

// Cada lector devuelve { valor, dato }: el precio y la fecha a la que corresponde.
const LECTORES = {
  async maiz(traer) {
    const t = aTexto(await traer('https://www.cac.bcr.com.ar/es/precios-de-pizarra'));
    return {
      valor: aNumero(buscar(t, /Ma[ií]z (?:S\/C )?(?:\(E\) )?\$ ?([\d.]+,\d\d)/)[1]),
      dato: aFecha(buscar(t, /Pizarra del d[ií]a (\d\d\/\d\d\/\d{4})/)[1]),
    };
  },

  // Promedio de la última semana: no hay remate todos los días.
  async gorda(traer) {
    const dia = (f) => f.split('-').reverse().join('/');
    const t = aTexto(await traer('https://www.mercadoagroganadero.com.ar/dll/hacienda1.dll/haciinfo000002', {
      method: 'POST',
      body: new URLSearchParams({ ID: '', CP: '', FLASH: '', USUARIO: 'SIN IDENTIFICAR', txtFechaIni: dia(haceDias(7)), txtFechaFin: dia(hoy()) }),
    }));
    const valor = [];
    for (const [nombre, marca, desde, hasta] of [
      ['Novillitos 300 a 390 kg', 'NOVILLITOS EyB M\\. 300\\/390', 299, 390],
      ['Novillitos 391 a 430 kg', 'NOVILLITOS EyB P\\. 391\\/430', 390, 430],
      ['Novillos 431 a 460 kg', 'NOVILLOS Mest\\.EyB 431\\/460', 430, 460],
      ['Novillos 461 a 490 kg', 'NOVILLOS Mest\\.EyB 461\\/490', 460, 490],
      ['Novillos 491 a 520 kg', 'NOVILLOS Mest\\.EyB 491\\/520', 490, 520],
      ['Novillos de más de 520 kg', 'NOVILLOS Mest\\.EyB \\+ 520', 520, null],
    ]) {
      // Columnas: mínimo, máximo, promedio.
      const m = t.match(new RegExp(`${marca} [\\d.]+,\\d+ [\\d.]+,\\d+ ([\\d.]+,\\d+)`));
      if (m) valor.push({ nombre, desde, hasta, precio: Math.round(aNumero(m[1])) });
    }
    if (valor[0]?.desde !== 299) throw new Error('La página cambió o no hubo remates esta semana.');
    return { valor, dato: aFecha(buscar(t, / AL \D{3,20}(\d\d\/\d\d\/\d{4})/)[1]) };
  },

  async invernada(traer) {
    const t = aTexto(await traer('https://www.monasterio-tattersall.com/precios-hacienda'));
    const valor = [...t.matchAll(/(Terneros|Novillitos) ([-+]?)(\d+)(?:-(\d+))? KG \$ (\d+)/g)].map(([, tipo, signo, a, b, precio]) => ({
      nombre: `${tipo} ${signo === '-' ? `de menos de ${a}` : signo === '+' ? `de más de ${a}` : `${a} a ${b}`} kg`,
      desde: signo === '-' ? 0 : Number(a),
      hasta: signo === '-' ? Number(a) : signo === '+' ? null : Number(b),
      precio: Number(precio),
    }));
    if (valor.length < 8) throw new Error('La página cambió o no publicó el precio.');
    return { valor, dato: aFecha(buscar(t, /Semana: \S+ al (\d\d\/\d\d\/\d{4})/)[1]) };
  },

  async rollo(traer) {
    const t = aTexto(await traer('https://www.todoalfalfa.com.ar/'));
    return {
      valor: aNumero(buscar(t, /Rollo de 2da calidad \$ ([\d.,]+) por kg/)[1]),
      dato: aFecha(buscar(t, /Fecha de actualizaci[oó]n: (\d\d\/\d\d\/\d{4})/)[1]),
    };
  },

  async sueldo(traer) {
    const t = aTexto(await traer('https://www.contala.com.ar/escalas/agrario'));
    const [, basico, segundo] = buscar(t, /Pe[oó]n general \$ ([\d.]+,\d\d)(?: \$ ([\d.]+,\d\d))?/);
    const suma = /\(hoy\).{0,80}?B[aá]sico No rem/.test(t) && segundo ? aNumero(segundo) : 0;
    return { valor: Math.round(aNumero(basico) + suma), dato: aFecha(buscar(t, /[uú]ltima escala del (\d\d\/\d\d\/\d{4})/)[1]) };
  },

  // El archivo oficial conserva precios de estaciones que no informan hace años: solo sirven los recientes.
  async gasoil(traer) {
    const pagina = await traer('https://datos.energia.gob.ar/dataset/precios-en-surtidor');
    const [direccion] = buscar(pagina, /https:\/\/datos\.energia\.gob\.ar\/dataset\/[^"]*precios_en_surtidor[^"]*\.csv/);
    const csv = await traer(direccion, { pausa: 10000 }); // el sitio pide 10 segundos entre consultas
    const limite = haceDias(60);
    const todos = [];
    const porLugar = {};
    let dato = '';
    for (const linea of csv.split('\n')) {
      if (!linea.includes('Gas Oil Grado 2')) continue;
      const c = [...linea.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1]);
      const precio = Number(c[12]), fecha = c[13]?.slice(0, 10);
      if (c[10] !== '2' || !(precio > 0) || !(fecha >= limite) || fecha > hoy()) continue;
      const lugar = c[6].toLowerCase().replace(/(^|\s)(?!del?\s)\p{L}/gu, (l) => l.toUpperCase());
      (porLugar[CON_TILDE[lugar] ?? lugar] ??= []).push(precio);
      todos.push(precio);
      if (fecha > dato) dato = fecha;
    }
    if (todos.length < 30) throw new Error('La fuente tiene muy pocos precios recientes.');
    // Con menos de cinco precios, el dato de una provincia no es representativo.
    const lugares = Object.entries(porLugar).filter(([, v]) => v.length >= 5).sort(([a], [b]) => a.localeCompare(b, 'es'));
    return { valor: Object.fromEntries([['Todo el país', todos], ...lugares].map(([l, v]) => [l, Math.round(mediana(v))])), dato };
  },
};

// vence: días a partir de los cuales el dato se marca como viejo. horario: horas UTC en que el sitio acepta consultas automáticas.
const FUENTES = {
  invernada: {
    nombre: 'Hacienda de invernada', origen: 'Entre Surcos y Corrales, publicado por Monasterio Tattersall',
    url: 'https://www.monasterio-tattersall.com/precios-hacienda', frecuencia: 'Publica una vez por semana', vence: 21, limites: [500, 100000],
  },
  gorda: {
    nombre: 'Hacienda gorda', origen: 'Mercado Agroganadero de Cañuelas, promedio de 7 días',
    url: 'https://www.mercadoagroganadero.com.ar/dll/hacienda1.dll/haciinfo000002', frecuencia: 'Publica cada día de remate', vence: 10, limites: [500, 100000],
  },
  maiz: {
    nombre: 'Maíz', origen: 'Cámara Arbitral de Cereales de Rosario',
    url: 'https://www.cac.bcr.com.ar/es/precios-de-pizarra', frecuencia: 'Publica cada día hábil', vence: 7, limites: [20000, 5000000],
  },
  rollo: {
    nombre: 'Rollo de alfalfa', origen: 'SomosAlfalfa',
    url: 'https://www.todoalfalfa.com.ar/', frecuencia: 'Actualiza cada tanto, y pide que se la consulte de 0 a 9 h', vence: 60, horario: [3, 12], limites: [5, 5000],
  },
  gasoil: {
    nombre: 'Gasoil en surtidor', origen: 'Secretaría de Energía, precio del medio de los últimos 60 días',
    url: 'https://datos.energia.gob.ar/dataset/precios-en-surtidor', frecuencia: 'Publica todos los días', vence: 30, limites: [200, 50000],
  },
  sueldo: {
    nombre: 'Sueldo del peón general', origen: 'Escala del trabajo agrario (CNTA), publicada por Contala',
    url: 'https://www.contala.com.ar/escalas/agrario', frecuencia: 'Cambia con cada acuerdo salarial', vence: 150, limites: [100000, 50000000],
  },
  flete: {
    nombre: 'Flete de hacienda', origen: 'Asociación Argentina de Transportadores de Hacienda (AATHA)',
    url: 'https://aireagro.com.ar/actualidad/transporte-de-hacienda-el-nuevo-cuadro-tarifario-pierde-por-varios-cuerpos-frente-a-la-inflacion/',
    frecuencia: 'La revisa la tarea diaria: AATHA no la publica en una página fija', vence: 180, limites: [500, 10000000], manual: true,
  },
};

// Valores verificados el 16/12/2026: sirven hasta la primera consulta o si no hay internet.
const INICIALES = {
  invernada: {
    valor: [{ nombre: 'Terneros 160 a 180 kg', desde: 160, hasta: 180, precio: 6198 }, { nombre: 'Terneros 180 a 200 kg', desde: 180, hasta: 200, precio: 5963 }],
    dato: '2026-12-07',
  },
  gorda: {
    valor: [{ nombre: 'Novillitos 300 a 390 kg', desde: 299, hasta: 390, precio: 4535 }, { nombre: 'Novillitos 391 a 430 kg', desde: 390, hasta: 430, precio: 4297 }],
    dato: '2026-12-16',
  },
  maiz: { valor: 291700, dato: '2026-12-15' },
  rollo: { valor: 85, dato: '2026-11-17' },
  gasoil: { valor: { 'Todo el país': 2469 }, dato: '2026-12-01' },
  sueldo: { valor: 1289520, dato: '2026-12-01' },
  flete: { valor: { arranque: 263585, km: 5022 }, dato: '2026-10-01' },
};

const numeros = (v) => (typeof v === 'number' ? [v] : Array.isArray(v) ? v.map((t) => t.precio) : Object.values(v));

async function traerDeInternet(url, { pausa = 0, ...opciones } = {}) {
  if (pausa) await new Promise((r) => setTimeout(r, pausa));
  const r = await fetch(url, { ...opciones, signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error(`La fuente respondió con un error (${r.status}).`);
  return r.text();
}

// El sistema y la tarea diaria comparten el archivo: se lee cada vez para no pisar lo que guardó el otro.
function enArchivo(carpeta) {
  const archivo = join(carpeta, 'precios.json');
  const leer = () => { try { return JSON.parse(readFileSync(archivo, 'utf8')); } catch { return {}; /* primera vez */ } };
  return {
    leer,
    guardar(id, cambios) {
      const precios = leer();
      precios[id] = { ...precios[id], ...cambios };
      mkdirSync(carpeta, { recursive: true });
      writeFileSync(`${archivo}.tmp`, JSON.stringify(precios, null, 1));
      renameSync(`${archivo}.tmp`, archivo);
    },
  };
}

export function crearPrecios(carpeta, { traer = traerDeInternet, ahora = Date.now, almacen = enArchivo(carpeta) } = {}) {
  const { guardar } = almacen;
  function cargar() {
    const guardados = almacen.leer();
    return Object.fromEntries(Object.keys(FUENTES).map((id) =>
      [id, { ...INICIALES[id], consultado: null, intento: 0, error: null, ...guardados[id] }]));
  }
  // La jornada empieza a las 8: lo consultado antes cuenta para el día anterior.
  const jornada = (ms) => new Date(ms - 8 * 3600000).toLocaleDateString('sv-SE');

  // Un precio imposible casi siempre es un cambio en la página de origen: se conserva el anterior.
  function revisar(id, nuevo, antes) {
    const [minimo, maximo] = FUENTES[id].limites;
    const ns = numeros(nuevo.valor);
    if (!ns.length || ns.some((n) => !(n >= minimo && n <= maximo))) throw new Error('La fuente publicó un valor fuera de lo posible.');
    if (!/^\d{4}-\d\d-\d\d$/.test(nuevo.dato)) throw new Error('La fuente no indica la fecha.');
    const salto = mediana(ns) / mediana(numeros(antes.valor));
    const meses = (Date.parse(nuevo.dato) - Date.parse(antes.dato)) / DIA / 30;
    if (meses < 2 && (salto > 1.6 || salto < 0.6)) throw new Error('El precio cambió demasiado de golpe: se mantiene el anterior.');
  }

  async function recorrer(reintentar) {
    for (const [id, leer] of Object.entries(LECTORES)) {
      const p = cargar()[id];
      if (p.consultado && jornada(p.consultado) === jornada(ahora())) continue;
      if (!reintentar && ahora() - p.intento < REINTENTO) continue;
      const [abre, cierra] = FUENTES[id].horario ?? [0, 24];
      const hora = new Date(ahora()).getUTCHours();
      if (hora < abre || hora >= cierra) continue;
      guardar(id, { intento: ahora() });
      try {
        const nuevo = await leer(traer);
        revisar(id, nuevo, p);
        guardar(id, { ...nuevo, consultado: ahora(), error: null });
      } catch (e) {
        guardar(id, { error: e.name === 'TimeoutError' || e.message === 'fetch failed' ? 'No se pudo conectar con la fuente.' : e.message });
      }
    }
  }

  let enCurso = null;
  return {
    estado: () => Object.fromEntries(Object.entries(cargar()).map(([id, p]) => {
      const { nombre, origen, frecuencia, vence, manual = false } = FUENTES[id];
      const { valor, dato, consultado, error, url = FUENTES[id].url } = p;
      return [id, { nombre, origen, url, frecuencia, manual, valor, dato, consultado, error, viejo: ahora() - Date.parse(dato) > vence * DIA }];
    })),
    // Consulta lo que falte del día. Si una fuente falla, se reintenta a las tres horas.
    actualizar: ({ reintentar = false } = {}) => (enCurso ??= recorrer(reintentar).finally(() => { enCurso = null; })),
    fijarFlete({ arranque, km, dato, url }) {
      if (!/^https:\/\/[^\s"<>]+$/.test(url ?? '')) throw new Error('Falta la dirección https de la publicación.');
      if (!(arranque > km)) throw new Error('El arranque tiene que ser mayor que el precio por km.');
      const antes = cargar().flete;
      if (!(dato > antes.dato && dato <= hoy())) throw new Error('La fecha no es más nueva que la guardada.');
      revisar('flete', { valor: { arranque, km }, dato }, antes);
      guardar('flete', { valor: { arranque, km }, dato, url, consultado: ahora() });
    },
  };
}
