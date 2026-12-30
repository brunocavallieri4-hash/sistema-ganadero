// Qué hace cada dirección de la API con el rodeo. La usan el servidor y, sin señal, el navegador.
import { ErrorDeDatos, LISTAS } from './rodeo.js';

// Cada acción recibe (rodeo, id, dato) y no espera nada: en la nube se puede repetir entera si otro dispositivo guardó primero.
const CON_DATOS = true;
const RUTAS = [
  ['GET', /^\/api\/historial$/, (rodeo) => rodeo.historial()],
  ['GET', /^\/api\/listas$/, (rodeo) => ({ ...LISTAS, ubicaciones: rodeo.ubicaciones(), metas: rodeo.metas(), productos: rodeo.productos() })],
  ['POST', /^\/api\/sanidad$/, (rodeo, _, dato) => rodeo.registrarSanidad(dato), CON_DATOS],
  ['DELETE', /^\/api\/sanidad\/(\d+)$/, (rodeo, id) => rodeo.quitarSanidad(id)],
  ['PUT', /^\/api\/calculadora$/, (rodeo, _, dato) => rodeo.ajustar(dato), CON_DATOS],
  ['PUT', /^\/api\/metas$/, (rodeo, _, dato) => rodeo.fijarMeta(dato), CON_DATOS],
  ['POST', /^\/api\/eventos$/, (rodeo, _, dato) => rodeo.registrarEvento(dato), CON_DATOS],
  ['DELETE', /^\/api\/eventos\/(\d+)$/, (rodeo, id) => rodeo.quitarEvento(id)],
  ['POST', /^\/api\/pases$/, (rodeo, _, dato) => rodeo.pasar(dato), CON_DATOS],
  ['POST', /^\/api\/grupo$/, (rodeo, _, dato) => rodeo.editarGrupo(dato), CON_DATOS],
  ['POST', /^\/api\/animales\/(\d+)\/pesajes$/, (rodeo, id, dato) => rodeo.pesar(id, dato), CON_DATOS],
  ['DELETE', /^\/api\/pesajes\/(\d+)$/, (rodeo, id) => rodeo.quitarPesaje(id)],
  ['POST', /^\/api\/potreros$/, (rodeo, _, dato) => rodeo.agregarPotrero(dato), CON_DATOS],
  ['DELETE', /^\/api\/potreros$/, (rodeo, _, dato) => rodeo.quitarPotrero(dato), CON_DATOS],
  ['GET', /^\/api\/animales$/, (rodeo) => rodeo.listar()],
  ['POST', /^\/api\/animales$/, (rodeo, _, dato) => rodeo.crear(dato), CON_DATOS],
  ['GET', /^\/api\/animales\/(\d+)$/, (rodeo, id) => rodeo.ficha(id)],
  ['PUT', /^\/api\/animales\/(\d+)$/, (rodeo, id, dato) => rodeo.editar(id, dato), CON_DATOS],
  ['DELETE', /^\/api\/animales\/(\d+)$/, (rodeo, id) => rodeo.eliminar(id)],
  ['GET', /^\/api\/bajas$/, (rodeo) => rodeo.listar({ deBaja: true })],
  ['POST', /^\/api\/animales\/(\d+)\/baja$/, (rodeo, id, dato) => rodeo.darDeBaja(id, dato), CON_DATOS],
  ['DELETE', /^\/api\/animales\/(\d+)\/baja$/, (rodeo, id) => rodeo.deshacerBaja(id)],
  ['POST', /^\/api\/animales\/(\d+)\/problemas$/, (rodeo, id, dato) => rodeo.registrarProblema(id, dato), CON_DATOS],
  ['PUT', /^\/api\/problemas\/(\d+)\/resolver$/, (rodeo, id) => rodeo.resolverProblema(id)],
  ['DELETE', /^\/api\/problemas\/(\d+)$/, (rodeo, id) => rodeo.quitarProblema(id)],
];

// Devuelve { conDatos, hacer(rodeo, dato) }, o null si la dirección no existe.
export function buscarRuta(metodo, camino) {
  for (const [m, patron, accion, conDatos = false] of RUTAS) {
    const partes = m === metodo && camino.match(patron);
    if (partes) return { conDatos, hacer: (rodeo, dato) => accion(rodeo, partes[1], dato) };
  }
  return null;
}

// Una carga hecha en un dispositivo: { id, dia, metodo, camino, dato }.
// quien: { nombre, perfil }. Queda anotado en el historial junto con qué se hizo y cuándo.
export function aplicarOperacion(rodeo, { id, dia, metodo, camino, dato, quien }) {
  const ruta = metodo !== 'GET' && buscarRuta(metodo, `/api/${camino}`);
  if (!ruta) throw new ErrorDeDatos('Esta versión del sistema no reconoce la carga.', 404);
  if (ruta.conDatos && (!dato || typeof dato !== 'object' || Array.isArray(dato))) throw new ErrorDeDatos('La carga está incompleta.');
  // Se describe antes de hacerlo: después, lo borrado ya no se encuentra.
  const nota = quien && describir(rodeo, metodo, camino, dato ?? {});
  return rodeo.aplicar({ id, dia }, () => ruta.hacer(rodeo, dato), nota && ((hecho) => ({
    quien: quien.nombre, perfil: quien.perfil, que: nota.que,
    animal_id: nota.animal ?? (camino === 'animales' ? hecho?.id ?? null : null),
    caravanas: nota.caravanas ?? (camino === 'animales' ? String(hecho?.caravana ?? dato?.caravana ?? '') : ''),
  })));
}

// Cómo figura cada perfil en el historial.
export const quienDe = (empresa) => (empresa?.admin ? { nombre: 'Administrador', perfil: 'admin' }
  : empresa?.rol === 'simple' ? { nombre: empresa.usuario?.nombre ?? 'Simplificado', perfil: 'simple' } : { nombre: 'General', perfil: 'general' });

// Qué se hizo, en palabras, y sobre qué animales.
function describir(rodeo, metodo, camino, d) {
  const n = (v) => Number(v);
  const deAnimales = (ids) => {
    const lista = (Array.isArray(ids) ? ids : []).map((i) => rodeo.caravanaDe(n(i))).filter(Boolean);
    const caravanas = lista.slice(0, 6).join(', ') + (lista.length > 6 ? ` y ${lista.length - 6} más` : '');
    return { animal: lista.length === 1 ? n(ids[0]) : null, caravanas, cuantos: lista.length };
  };
  const uno = (id) => ({ animal: n(id), caravanas: rodeo.caravanaDe(n(id)) ?? '' });
  const deFila = (tabla, id) => { const a = rodeo.animalDe(tabla, n(id)); return a ? uno(a) : {}; };
  const plural = (c) => (c === 1 ? '' : ` a ${c} animales`);
  let m;
  if (metodo === 'POST' && camino === 'animales') return { que: `Cargó ${d.tipo ? `un${/a$/.test(d.tipo) ? 'a' : ''} ${String(d.tipo).toLowerCase()}` : 'un animal'}` };
  if ((m = /^animales\/(\d+)$/.exec(camino))) {
    if (metodo === 'DELETE') return { que: 'Borró la ficha (cargada por error)', ...uno(m[1]) };
    const campos = Object.keys(d).filter((c) => !['campo', 'potrero'].includes(c));
    return { que: campos.length ? `Editó: ${campos.join(', ').replaceAll('_', ' ')}` : `Movió a ${d.campo} / ${d.potrero}`, ...uno(m[1]) };
  }
  if ((m = /^animales\/(\d+)\/baja$/.exec(camino))) return { que: metodo === 'DELETE' ? 'Lo volvió al stock' : `Dio de baja: ${d.motivo === 'error' ? 'cargado por error' : d.motivo}`, ...uno(m[1]) };
  if ((m = /^animales\/(\d+)\/pesajes$/.exec(camino))) return { que: `Pesó: ${d.kilos} kg`, ...uno(m[1]) };
  if ((m = /^animales\/(\d+)\/problemas$/.exec(camino))) return { que: `Anotó un problema: ${d.problema}`, ...uno(m[1]) };
  if ((m = /^pesajes\/(\d+)$/.exec(camino))) return { que: 'Borró un pesaje', ...deFila('pesajes', m[1]) };
  if ((m = /^sanidad\/(\d+)$/.exec(camino))) return { que: 'Borró un registro de sanidad', ...deFila('sanidad', m[1]) };
  if ((m = /^eventos\/(\d+)$/.exec(camino))) return { que: 'Borró un tacto o servicio', ...deFila('eventos', m[1]) };
  if ((m = /^problemas\/(\d+)\/resolver$/.exec(camino))) return { que: 'Marcó un problema como resuelto', ...deFila('problemas', m[1]) };
  if ((m = /^problemas\/(\d+)$/.exec(camino))) return { que: 'Borró un problema', ...deFila('problemas', m[1]) };
  if (camino === 'sanidad') { const a = deAnimales(d.ids); return { que: `Sanidad: ${[d.tratamiento, d.producto].filter(Boolean).join(' ')}${plural(a.cuantos)}`, ...a }; }
  if (camino === 'eventos') {
    const a = deAnimales(d.ids);
    return { que: d.tipo === 'Tacto' ? `Tacto: ${d.resultado}${d.resultado === 'Preñada' && d.meses ? ` de ${d.meses} meses` : ''}${plural(a.cuantos)}` : `${d.tipo}${d.metodo ? ` (${d.metodo})` : ''}${plural(a.cuantos)}`, ...a };
  }
  if (camino === 'pases') {
    const a = deAnimales(d.ids);
    const nuevas = Object.entries(d.caravanas ?? {}).filter(([, c]) => c?.caravana)
      .map(([id, c]) => `${rodeo.caravanaDe(n(id))} ahora es ${String(c.caravana).replace(/\s+/g, '').toUpperCase()} (${c.color_caravana})`);
    return { que: `Pasó a ${d.etapa}${plural(a.cuantos)}${nuevas.length ? `. Caravana nueva: ${nuevas.join(', ')}` : ''}`, ...a };
  }
  if (camino === 'grupo') {
    const a = deAnimales(d.ids), { campo, potrero, ...datos } = d.cambios ?? {};
    const que = [campo && `Movió${plural(a.cuantos)} a ${campo} / ${potrero}`,
      Object.keys(datos).length && `Modificó${plural(a.cuantos)}: ${Object.entries(datos).map(([c, v]) => `${c.replaceAll('_', ' ')} ${String(v).slice(0, 80)}`).join(', ')}`];
    return { que: que.filter(Boolean).join('. '), ...a };
  }
  if (camino === 'potreros') return { que: `${metodo === 'DELETE' ? 'Quitó' : 'Agregó'} el potrero ${d.campo} / ${d.potrero}` };
  if (camino === 'metas') return { que: `Cambió la meta de ${d.etapa}${d.kilos ? `: ${d.kilos} kg` : ' (la quitó)'}` };
  if (camino === 'calculadora') return { que: 'Cambió valores de la calculadora' };
  return { que: `${metodo} ${camino}` };
}

// Lo que puede hacer un empleado (usuario simple): ver y cargar, nunca cambiar ni borrar lo que ya está.
// La usan el sistema, al recibir cada pedido, y el dispositivo, para no ofrecer lo que después se rechazaría.
const DEL_EMPLEADO = [
  ['POST', /^animales$/], // cargar un animal
  ['POST', /^animales\/\d+\/pesajes$/], // pesar
  ['POST', /^eventos$/], // tacto y servicio
  ['POST', /^sanidad$/], // vacunas y tratamientos
  ['POST', /^animales\/\d+\/problemas$/], // anotar un problema
];
export const NO_PERMITIDO = 'Con el perfil simplificado no se puede hacer esto. Entrá con el perfil general.';
export function permitido(rol, metodo, camino) {
  const c = camino.replace(/^\/?(api\/)?/, '');
  if (rol !== 'simple') return true;
  if (metodo === 'GET') return !/^historial/.test(c); // el historial lo ve el dueño
  return DEL_EMPLEADO.some(([m, patron]) => m === metodo && patron.test(c));
}
