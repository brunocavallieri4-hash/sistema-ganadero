// Qué hace cada dirección de la API con el rodeo. La usan el servidor y, sin señal, el navegador.
import { ErrorDeDatos, LISTAS } from './rodeo.js';

// Cada acción recibe (rodeo, id, dato) y no espera nada: en la nube se puede repetir entera si otro dispositivo guardó primero.
const CON_DATOS = true;
const RUTAS = [
  ['GET', /^\/api\/listas$/, (rodeo) => ({ ...LISTAS, ubicaciones: rodeo.ubicaciones(), metas: rodeo.metas(), productos: rodeo.productos() })],
  ['POST', /^\/api\/sanidad$/, (rodeo, _, dato) => rodeo.registrarSanidad(dato), CON_DATOS],
  ['DELETE', /^\/api\/sanidad\/(\d+)$/, (rodeo, id) => rodeo.quitarSanidad(id)],
  ['PUT', /^\/api\/calculadora$/, (rodeo, _, dato) => rodeo.ajustar(dato), CON_DATOS],
  ['PUT', /^\/api\/metas$/, (rodeo, _, dato) => rodeo.fijarMeta(dato), CON_DATOS],
  ['POST', /^\/api\/eventos$/, (rodeo, _, dato) => rodeo.registrarEvento(dato), CON_DATOS],
  ['DELETE', /^\/api\/eventos\/(\d+)$/, (rodeo, id) => rodeo.quitarEvento(id)],
  ['POST', /^\/api\/pases$/, (rodeo, _, dato) => rodeo.pasar(dato), CON_DATOS],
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
export function aplicarOperacion(rodeo, { id, dia, metodo, camino, dato }) {
  const ruta = metodo !== 'GET' && buscarRuta(metodo, `/api/${camino}`);
  if (!ruta) throw new ErrorDeDatos('Esta versión del sistema no reconoce la carga.', 404);
  if (ruta.conDatos && (!dato || typeof dato !== 'object' || Array.isArray(dato))) throw new ErrorDeDatos('La carga está incompleta.');
  return rodeo.aplicar({ id, dia }, () => ruta.hacer(rodeo, dato));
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
export const NO_PERMITIDO = 'Tu usuario es de empleado: no puede hacer esto. Pedíselo al dueño del campo.';
export function permitido(rol, metodo, camino) {
  if (rol !== 'simple' || metodo === 'GET') return true;
  const c = camino.replace(/^\/?(api\/)?/, '');
  return DEL_EMPLEADO.some(([m, patron]) => m === metodo && patron.test(c));
}
