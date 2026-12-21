// Datos de la versión publicada en Vercel, donde los archivos que escribe el programa no se conservan.
// La base es el repositorio privado de datos: un .md por tabla. Para usarla se arma una copia temporal y, si cambió,
// se guarda en un solo paso. Si otro dispositivo guardó antes en esa empresa, se trae lo nuevo y se repite la acción.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DURACION_EN_INTERNET } from './atencion.js';
import { abrirCuentas } from './cuentas.js';
import { abrirRodeo, ErrorDeDatos } from './datos.js';
import { huella } from './github.js';
import { archivosDeEmpresa, aTabla, deTabla, indiceDeEmpresas } from './markdown.js';
import { crearPrecios } from './precios.js';

const VUELTAS = 8;
const FRESCURA = 1000; // ms sin volver a preguntarle a GitHub si algo cambió
const CUENTAS = 'cuentas', PRECIOS = 'precios';
const INDICE = 'README.md', EMPRESAS = 'sistema/empresas.md', CODIGOS = 'sistema/codigos.md', USUARIOS = 'sistema/usuarios.md', ARCHIVO_PRECIOS = 'sistema/precios.json';
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

// Qué archivos forman cada base. El resumen de la empresa es solo para leer en GitHub.
const esDe = (nombre) => {
  if (nombre === CUENTAS) return (c) => c === EMPRESAS || c === CODIGOS || c === USUARIOS || c === INDICE;
  if (nombre === PRECIOS) return (c) => c === ARCHIVO_PRECIOS;
  return (c) => c.startsWith(`empresas/${nombre}/`) && c.endsWith('.md') && !c.endsWith('/README.md');
};

// repositorio: lo que devuelve abrirRepositorio. secreto: firma las sesiones.
export function crearNube(repositorio, { secreto, carpeta = join(tmpdir(), `rodeo-nube-${randomUUID()}`), traer } = {}) {
  const turnos = new Map();
  function enTurno(nombre, accion) {
    const turno = (turnos.get(nombre) ?? Promise.resolve()).then(accion);
    const fin = turno.catch(() => {}).then(() => { if (turnos.get(nombre) === fin) turnos.delete(nombre); });
    turnos.set(nombre, fin);
    return turno;
  }

  // --- Estado del repositorio ---
  let actual = null; // { sha, archivos: Map camino -> huella, cuando }
  let consultando = null;
  const superados = new Set(); // GitHub puede mostrar por un instante un guardado anterior al propio
  async function alDia() {
    if (actual && Date.now() - actual.cuando < FRESCURA) return actual;
    return (consultando ??= (async () => {
      const cuando = Date.now();
      const sha = await repositorio.cabeza();
      if (actual && (sha === actual.sha || superados.has(sha))) actual.cuando = cuando;
      else actual = { sha, archivos: await repositorio.archivos(sha), cuando };
      return actual;
    })().finally(() => { consultando = null; }));
  }
  const partes = (archivos, nombre) => [...archivos].filter(([c]) => esDe(nombre)(c)).sort(([a], [b]) => (a < b ? -1 : 1));
  const firmar = (archivos, nombre) => partes(archivos, nombre).map((p) => p.join(' ')).join('\n');

  // Devuelve la firma nueva, o null si esa base cambió desde que se leyó. Los cambios en otras empresas no molestan.
  const guardar = (nombre, firma, nuevos) => enTurno('guardar', async () => {
    for (let vuelta = 0; vuelta < VUELTAS; vuelta++) {
      const { sha, archivos } = await alDia();
      if (firmar(archivos, nombre) !== firma) return null;
      const cambian = Object.entries(nuevos).filter(([c, texto]) => archivos.get(c) !== huella(texto));
      if (!cambian.length) return firma;
      let guardado;
      try {
        guardado = await repositorio.guardar(sha, Object.fromEntries(cambian));
      } catch (e) {
        actual = null; // no se sabe si llegó a guardarse: la próxima vez se mira de nuevo
        throw e;
      }
      if (guardado) {
        superados.add(sha);
        const despues = new Map(archivos);
        for (const [c, texto] of cambian) despues.set(c, huella(texto));
        actual = { sha: guardado, archivos: despues, cuando: Date.now() };
        return firmar(despues, nombre);
      }
      superados.clear();
      if (actual) actual.cuando = 0;
      await pausa(Math.random() * 150 * (vuelta + 1));
    }
    return null;
  });

  // --- Bases ---
  const abiertas = new Map();
  const intentos = new Map(); // en memoria: anotar cada intento fallido en GitHub dejaría que cualquiera lo llene

  function soltar(nombre) {
    const a = abiertas.get(nombre);
    if (!a) return;
    abiertas.delete(nombre);
    a.base.cerrar();
    rmSync(a.carpeta, { recursive: true, force: true });
  }

  async function traerBase(nombre) {
    const { archivos } = await alDia();
    const firma = firmar(archivos, nombre);
    const tengo = abiertas.get(nombre);
    if (tengo?.firma === firma) return tengo;
    soltar(nombre);
    const textos = Object.fromEntries(await Promise.all(partes(archivos, nombre).map(async ([c, sha]) => [c, await repositorio.leer(sha)])));
    const tabla = (camino) => (textos[camino] ? deTabla(textos[camino]) : []);
    // Mostrarla vacía taparía una pérdida de datos.
    if (nombre !== CUENTAS && !textos[`empresas/${nombre}/animales.md`]) throw new Error(`Faltan los datos de la empresa ${nombre} en GitHub.`);
    if (nombre === CUENTAS && !textos[EMPRESAS] && textos[CODIGOS]) throw new Error('Falta el archivo de cuentas en GitHub.');
    const suya = join(carpeta, randomUUID());
    mkdirSync(suya, { recursive: true });
    const base = nombre === CUENTAS ? abrirCuentas(suya, { intentos }) : abrirRodeo(suya);
    try {
      if (nombre === CUENTAS) {
        // Las que subió el sistema de la computadora figuran solo en el índice: todavía no tienen contraseña.
        const cuentas = tabla(EMPRESAS), ids = new Set(cuentas.map((e) => e.id));
        base.cargar({ empresas: [...cuentas, ...tabla(INDICE).filter((e) => !ids.has(e.id))], codigos: tabla(CODIGOS), usuarios: tabla(USUARIOS) });
      } else {
        base.cargarTablas(Object.fromEntries(Object.entries(textos).map(([c, t]) => [c.split('/')[2].slice(0, -3), deTabla(t)])));
      }
    } catch (e) {
      base.cerrar();
      rmSync(suya, { recursive: true, force: true });
      throw e;
    }
    const nueva = { firma, carpeta: suya, base };
    abiertas.set(nombre, nueva);
    return nueva;
  }

  async function aArchivos(nombre, base) {
    if (nombre !== CUENTAS) {
      const { nombre: empresa } = await usar(CUENTAS, (c) => c.empresas().find((e) => e.id === Number(nombre)));
      return archivosDeEmpresa(nombre, empresa, base.tablas({ conCargas: true }));
    }
    const { empresas, codigos, usuarios } = base.volcar();
    return {
      [INDICE]: indiceDeEmpresas(base.empresas()),
      [EMPRESAS]: `# Cuentas\n\nLas contraseñas no se pueden leer: se guarda un resumen cifrado. No editar.\n\n${aTabla(empresas.filas, empresas.columnas)}\n`,
      [CODIGOS]: `# Códigos de alta\n\n${aTabla(codigos.filas, codigos.columnas)}\n`,
      [USUARIOS]: `# Empleados\n\nCada uno entra con el nombre de su empresa y su propia contraseña. Las contraseñas no se pueden leer. No editar.\n\n${aTabla(usuarios.filas, usuarios.columnas)}\n`,
    };
  }

  // `tambien` agrega otros archivos que tienen que guardarse junto con esta base.
  const usar = (nombre, accion, tambien = () => ({})) => enTurno(nombre, async () => {
    for (let vuelta = 0; vuelta < VUELTAS; vuelta++) {
      const a = await traerBase(nombre);
      const antes = a.base.cambios();
      let firma = null;
      try {
        const resultado = await accion(a.base);
        if (a.base.cambios() === antes) return resultado;
        firma = await guardar(nombre, a.firma, { ...await aArchivos(nombre, a.base), ...tambien(resultado, a.base) });
        if (firma !== null) {
          a.firma = firma;
          return resultado;
        }
      } finally {
        // Lo que no quedó guardado no puede seguir en la copia temporal.
        if (firma === null && a.base.cambios() !== antes) soltar(nombre);
      }
      await pausa(Math.random() * 100 * (vuelta + 1));
    }
    throw new ErrorDeDatos('Otro dispositivo está guardando al mismo tiempo. Probá de nuevo.', 503);
  });

  const METODOS = ['hayEmpresas', 'empresas', 'entrar', 'cambiarClave', 'renovarClave', 'clientes', 'suspender', 'codigos', 'generarCodigo', 'anularCodigo',
    'equipo', 'agregarUsuario', 'renovarUsuario', 'quitarUsuario', 'comoAdministrador'];
  const cuentas = {
    usarRodeo: (id, accion) => usar(String(id), accion),
    ...Object.fromEntries(METODOS.map((m) => [m, (...datos) => usar(CUENTAS, (c) => c[m](...datos))])),

    // La cuenta y su rodeo se guardan juntos: no puede quedar una sin el otro.
    // Si los datos ya estaban en GitHub, crear la cuenta los activa y no se tocan.
    crear: (dato, conCodigo) => usar(CUENTAS, (c) => c.crear(dato, conCodigo), ({ id, nombre }, base) => (
      actual?.archivos.has(`empresas/${id}/animales.md`) ? {} : archivosDeEmpresa(id, nombre, base.rodeoDe(id).tablas({ conCargas: true })))),
  };

  // --- Sesiones: van firmadas en la cookie, sin guardarse. Cambiar la contraseña o suspender cambia la serie y las invalida ---
  const llave = createHmac('sha256', secreto).update('sesiones').digest();
  const sellar = (texto) => createHmac('sha256', llave).update(texto).digest();
  const sesiones = {
    async abrir({ id, usuario, admin }) {
      const { serie, serieUsuario } = await usar(CUENTAS, (c) => c.series(id, usuario?.id));
      const texto = Buffer.from(JSON.stringify({ id, serie, vence: Date.now() + DURACION_EN_INTERNET,
        ...(usuario && { usuario: usuario.id, serieUsuario }), ...(admin && { admin: true }) })).toString('base64url');
      return `${texto}.${sellar(texto).toString('base64url')}`;
    },
    async leer(token) {
      const [texto, sello = ''] = token.split('.');
      const recibido = Buffer.from(sello, 'base64url'), bueno = sellar(texto);
      if (recibido.length !== bueno.length || !timingSafeEqual(recibido, bueno)) return null;
      const sesion = JSON.parse(Buffer.from(texto, 'base64url').toString());
      if (!sesion.serie || sesion.vence < Date.now()) return null;
      // Quitar un empleado o cambiarle la contraseña cambia su serie: su sesión deja de valer.
      return usar(CUENTAS, (c) => c.vigente(sesion));
    },
    cerrar() {}, // "Salir" borra la cookie del dispositivo
    cerrarEmpresa() {},
  };

  // --- Precios ---
  let leidos = null; // { firma, datos }
  async function leerPrecios() {
    const { archivos } = await alDia();
    const firma = firmar(archivos, PRECIOS), sha = archivos.get(ARCHIVO_PRECIOS);
    if (leidos?.firma !== firma) leidos = { firma, datos: sha ? JSON.parse(await repositorio.leer(sha)) : {} };
    return structuredClone(leidos);
  }
  async function conPrecios(accion) {
    const { datos: guardados } = await leerPrecios();
    const cambios = {};
    const almacen = {
      leer: () => guardados,
      guardar(id, nuevo) {
        guardados[id] = { ...guardados[id], ...nuevo };
        cambios[id] = { ...cambios[id], ...nuevo };
      },
    };
    const resultado = await accion(crearPrecios(null, { almacen, traer }));
    if (!Object.keys(cambios).length) return resultado;
    for (let vuelta = 0; vuelta < VUELTAS; vuelta++) {
      const { firma, datos } = await leerPrecios();
      for (const [id, c] of Object.entries(cambios)) datos[id] = { ...datos[id], ...c };
      if (await guardar(PRECIOS, firma, { [ARCHIVO_PRECIOS]: `${JSON.stringify(datos, null, 2)}\n` }) !== null) return resultado;
    }
    throw new Error('No se pudieron guardar los precios.');
  }

  return {
    cuentas,
    sesiones,
    precios: {
      estado: () => conPrecios((p) => p.estado()),
      actualizar: (opciones) => conPrecios((p) => p.actualizar(opciones)),
      fijarFlete: (dato) => conPrecios((p) => p.fijarFlete(dato)),
    },
    cerrar() {
      for (const nombre of [...abiertas.keys()]) soltar(nombre);
      rmSync(carpeta, { recursive: true, force: true });
    },
  };
}
