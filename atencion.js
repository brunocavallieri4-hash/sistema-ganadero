// Atiende los pedidos del navegador. La usan el servidor local (servidor.js) y Vercel (api/index.js).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { ErrorDeDatos, hoy } from './datos.js';
import { excelDeStock } from './excel.js';
import { aplicarOperacion, buscarRuta, NO_PERMITIDO, permitido, quienDe } from './public/rutas.js';

const RAIZ = import.meta.dirname;
const ARCHIVOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/rodeo.js': ['rodeo.js', 'text/javascript; charset=utf-8'],
  '/rutas.js': ['rutas.js', 'text/javascript; charset=utf-8'],
  '/sincronia.js': ['sincronia.js', 'text/javascript; charset=utf-8'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/sqlite/sql-wasm-browser.js': ['sqlite/sql-wasm-browser.js', 'text/javascript; charset=utf-8'],
  '/sqlite/sql-wasm-browser.wasm': ['sqlite/sql-wasm-browser.wasm', 'application/wasm'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icono-180.png': ['icono-180.png', 'image/png'],
  '/icono-192.png': ['icono-192.png', 'image/png'],
  '/icono-512.png': ['icono-512.png', 'image/png'],
  '/calculo.js': ['calculo.js', 'text/javascript; charset=utf-8'],
  '/calculadora.js': ['calculadora.js', 'text/javascript; charset=utf-8'],
  '/estilo.css': ['estilo.css', 'text/css; charset=utf-8'],
  '/entender.js': ['entender.js', 'text/javascript; charset=utf-8'],
  '/camara.js': ['camara.js', 'text/javascript; charset=utf-8'],
  '/voz.js': ['voz.js', 'text/javascript; charset=utf-8'],
  '/ayuda.js': ['ayuda.js', 'text/javascript; charset=utf-8'],
  '/ia/ia.js': ['ia/ia.js', 'text/javascript; charset=utf-8'],
  '/ia/lector.js': ['ia/lector.js', 'text/javascript; charset=utf-8'],
  '/ia/vosk.js': ['ia/vosk.js', 'text/javascript; charset=utf-8'],
  '/ia/ort.wasm.min.mjs': ['ia/ort.wasm.min.mjs', 'text/javascript; charset=utf-8'],
  '/ia/ort-wasm-simd-threaded.mjs': ['ia/ort-wasm-simd-threaded.mjs', 'text/javascript; charset=utf-8'],
  '/ia/ort-wasm-simd-threaded.wasm': ['ia/ort-wasm-simd-threaded.wasm', 'application/wasm'],
  '/ia/letras.txt': ['ia/letras.txt', 'text/plain; charset=utf-8'],
  '/ia/busca.onnx': ['ia/busca.onnx', 'application/octet-stream'],
  '/ia/lee.onnx': ['ia/lee.onnx', 'application/octet-stream'],
  '/ia/voz.bin': ['ia/voz.bin', 'application/octet-stream'],
};

async function leerJson(req) {
  // Exigir JSON impide que otra página web abierta en el navegador escriba datos acá.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) {
    throw new ErrorDeDatos('Se esperaba JSON.', 415);
  }
  let cuerpo = '';
  req.setEncoding('utf8');
  for await (const parte of req) {
    cuerpo += parte;
    if (cuerpo.length > 200000) throw new ErrorDeDatos('Demasiados datos.', 413);
  }
  let dato;
  try { dato = JSON.parse(cuerpo); } catch { /* se informa abajo */ }
  if (!dato || typeof dato !== 'object' || Array.isArray(dato)) throw new ErrorDeDatos('Los datos enviados no son válidos.');
  return dato;
}

// El nombre que viene del dispositivo es solo un rótulo: los permisos los decide la sesión.
const quienValido = (q) => (q && typeof q.nombre === 'string' && q.nombre.trim().length >= 2 && ['general', 'simple', 'admin'].includes(q.perfil)
  ? { nombre: q.nombre.trim().slice(0, 40), perfil: q.perfil } : null);

// Un empleado no puede anotar algo como si lo hubiera hecho el dueño.
const quienDeCarga = (q, empresa) => {
  const v = quienValido(q);
  return v && (empresa.rol !== 'simple' || v.perfil === 'simple') ? v : quienDe(empresa);
};

const COOKIE = 'rodeo_sesion';
const DURACION_SESION = 12 * 60 * 60 * 1000;
// En internet dura más: en el campo se pueden pasar días sin señal, y lo cargado se sube con la misma sesión.
export const DURACION_EN_INTERNET = 30 * 24 * 60 * 60 * 1000;
const resumen = (v) => createHash('sha256').update(String(v ?? '')).digest();

// En memoria: al reiniciar el sistema hay que volver a entrar.
function sesionesEnMemoria() {
  const sesiones = new Map();
  return {
    abrir(empresa) {
      const token = randomBytes(32).toString('hex');
      for (const [t, s] of sesiones) if (s.vence < Date.now()) sesiones.delete(t);
      sesiones.set(token, { empresa, vence: Date.now() + DURACION_SESION });
      return token;
    },
    leer(token) {
      const s = sesiones.get(token);
      return s && s.vence > Date.now() ? s.empresa : null;
    },
    cerrar: (token) => sesiones.delete(token),
    cerrarEmpresa(id) { for (const [t, s] of sesiones) if (s.empresa.id === id) sesiones.delete(t); },
  };
}

// Las cuentas, las sesiones y los precios pueden responder al momento (local) o con espera (nube).
export function crearAtencion(cuentas, { estadoRespaldo = null, internet = null, precios = null, sesiones = sesionesEnMemoria() } = {}) {
  // internet = { dominio, codigoAlta }: publicado con HTTPS. dominio puede ser una dirección o una lista. Sin eso, solo atiende a esta computadora.
  const leerToken = (req) => (req.headers.cookie ?? '').split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const ponerCookie = (res, valor, extra = '') =>
    res.setHeader('Set-Cookie', `${COOKIE}=${valor}; HttpOnly; SameSite=Strict; Path=/${internet ? '; Secure' : ''}${extra}`);
  const abrirSesion = async (req, res, empresa) => {
    await sesiones.cerrar(leerToken(req));
    const token = await sesiones.abrir(empresa);
    ponerCookie(res, token, internet ? `; Max-Age=${DURACION_EN_INTERNET / 1000}` : '');
    return { empresa };
  };

  const empresaDe = async (req) => {
    const token = leerToken(req);
    return token ? sesiones.leer(token) : null;
  };

  const esMaestro = (codigo) => timingSafeEqual(resumen(codigo), resumen(internet.codigoAlta));
  // La pantalla de clientes es solo para quien administra el sistema: cada pedido lleva el código maestro.
  const paraAdministrar = (accion) => async (req, res) => {
    const dato = await leerJson(req);
    if (!internet) throw new ErrorDeDatos('Los códigos de clientes se usan solo en la versión de internet.', 404);
    if (!esMaestro(dato.maestro)) throw new ErrorDeDatos('El código maestro no es correcto.', 403);
    return accion(dato, req, res);
  };

  const publicas = {
    'POST /api/clientes/lista': paraAdministrar(async () => ({ codigos: await cuentas.codigos(), empresas: await cuentas.clientes() })),
    'POST /api/clientes': paraAdministrar((dato) => cuentas.generarCodigo(dato.cliente)),
    'POST /api/clientes/suspender': paraAdministrar(async ({ id, si }) => {
      const r = await cuentas.suspender(Number(id), si === true);
      if (si === true) await sesiones.cerrarEmpresa(Number(id)); // los dispositivos que ya habían entrado quedan afuera
      return r;
    }),
    'POST /api/clientes/clave': paraAdministrar(async ({ id }) => {
      const r = await cuentas.renovarClave(Number(id));
      await sesiones.cerrarEmpresa(Number(id));
      return r;
    }),
    'POST /api/clientes/anular': paraAdministrar((dato) => cuentas.anularCodigo(dato.id)),
    'POST /api/clientes/entrar': paraAdministrar(async ({ id }, req, res) => abrirSesion(req, res, await cuentas.comoAdministrador(id))),
    'GET /api/sesion': async (req) => ({ empresa: await empresaDe(req), hayEmpresas: await cuentas.hayEmpresas(), pideCodigo: Boolean(internet) }),
    'POST /api/sesion': async (req, res) => {
      const dato = await leerJson(req);
      const empleado = typeof dato.empleado === 'string' ? dato.empleado.trim().replace(/\s+/g, ' ') : '';
      if (dato.perfil === 'simple' && (empleado.length < 2 || empleado.length > 40)) throw new ErrorDeDatos('Escribí tu nombre (entre 2 y 40 letras).');
      const empresa = await cuentas.entrar(dato);
      return abrirSesion(req, res, dato.perfil === 'simple' ? { ...empresa, rol: 'simple', usuario: { nombre: empleado } } : empresa);
    },
    'POST /api/empresas': async (req, res) => {
      const dato = await leerJson(req);
      // En internet, sin código cualquiera podría crear cuentas. Vale el de un cliente o el maestro (CODIGO_ALTA).
      return abrirSesion(req, res, await cuentas.crear(dato, Boolean(internet) && !esMaestro(dato.codigo)));
    },
    'DELETE /api/sesion': async (req, res) => {
      await sesiones.cerrar(leerToken(req));
      ponerCookie(res, '', '; Max-Age=0');
      return { ok: true };
    },
  };

  return async (req, res) => {
    const responder = (estado, dato) => {
      res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(dato));
    };
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
      if (internet) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      // La plataforma consulta esta dirección para saber si el sistema está vivo.
      if (req.method === 'GET' && req.url === '/salud') return responder(200, { ok: true });
      const host = req.headers.host ?? '';
      if (internet ? ![internet.dominio].flat().includes(host) : !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
        throw new ErrorDeDatos('Dirección no permitida.', 403);
      }
      const [camino, consulta] = req.url.split('?');
      if (req.method === 'GET' && Object.hasOwn(ARCHIVOS, camino)) {
        const [nombre, tipo] = ARCHIVOS[camino];
        const contenido = await readFile(join(RAIZ, 'public', nombre));
        res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'no-cache' });
        return res.end(contenido);
      }
      const publica = publicas[`${req.method} ${camino}`];
      if (publica) return responder(200, await publica(req, res));

      const empresa = await empresaDe(req);
      if (!empresa) throw new ErrorDeDatos('Entrá con la cuenta de tu empresa.', 401);
      // Si en otra pestaña se entró con otra empresa, esta no debe leer ni escribir en la equivocada.
      const esperada = req.headers['x-empresa'] ?? new URLSearchParams(consulta).get('empresa');
      if (esperada !== String(empresa.id)) throw new ErrorDeDatos('En otra pestaña se entró con otra empresa.', 401);
      const simple = empresa.rol === 'simple';

      if (simple && ['/api/stock.xlsx', '/api/calculadora'].includes(camino)) throw new ErrorDeDatos(NO_PERMITIDO, 403);

      if (req.method === 'GET' && camino === '/api/stock.xlsx') {
        const nombre = `Stock ${empresa.nombre.replace(/[^\p{L}\p{N} .-]/gu, '').replace(/ +/g, ' ')} ${hoy()}.xlsx`;
        const contenido = await cuentas.usarRodeo(empresa.id, (rodeo) =>
          excelDeStock(empresa.nombre, rodeo.listar(), rodeo.ubicaciones(), rodeo.listar({ deBaja: true }), rodeo.historialSanitario()));
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="stock.xlsx"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
          'Cache-Control': 'no-store',
        });
        return res.end(contenido);
      }
      if (req.method === 'GET' && camino === '/api/respaldo') return responder(200, estadoRespaldo);
      if (req.method === 'GET' && camino === '/api/calculadora') {
        return responder(200, {
          precios: await precios?.estado() ?? {},
          propios: await cuentas.usarRodeo(empresa.id, (rodeo) => rodeo.ajustes()),
        });
      }
      // Todo lo de la empresa, para que el dispositivo pueda trabajar sin señal.
      if (req.method === 'GET' && camino === '/api/base') {
        const tablas = await cuentas.usarRodeo(empresa.id, (rodeo) => rodeo.tablas());
        const texto = JSON.stringify({ tablas: Object.entries(tablas).map(([t, { columnas, filas }]) => [t, columnas, filas.map((f) => columnas.map((c) => f[c]))]),
          precios: await precios?.estado() ?? {} });
        const version = resumen(texto).toString('hex').slice(0, 20);
        if (new URLSearchParams(consulta).get('version') === version) return responder(200, { version, igual: true });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Encoding': 'gzip' });
        return res.end(gzipSync(`{"version":"${version}",${texto.slice(1)}`));
      }
      // Lo cargado sin señal. Cada carga se acepta o se rechaza por separado.
      if (req.method === 'POST' && camino === '/api/operaciones') {
        const { operaciones } = await leerJson(req);
        if (!Array.isArray(operaciones) || operaciones.length > 100) throw new ErrorDeDatos('Las cargas no son válidas.');
        return responder(200, {
          resultados: await cuentas.usarRodeo(empresa.id, (rodeo) => operaciones.map((o) => {
            try {
              if (!permitido(empresa.rol, o?.metodo, String(o?.camino ?? ''))) throw new ErrorDeDatos(NO_PERMITIDO, 403);
              // Lo cargado sin señal lleva quién lo cargó en ese momento; si no, quien lo sube.
              aplicarOperacion(rodeo, { ...o, quien: quienDeCarga(o?.quien, empresa) });
              return { ok: true };
            } catch (e) {
              if (!(e instanceof ErrorDeDatos)) console.error(e);
              return { ok: false, error: e instanceof ErrorDeDatos ? e.message : 'El sistema no pudo procesar esta carga.' };
            }
          })),
        });
      }
      const ruta = buscarRuta(req.method, camino);
      if (ruta && !permitido(empresa.rol, req.method, camino)) throw new ErrorDeDatos(NO_PERMITIDO, 403);
      if (ruta) {
        const dato = ruta.conDatos ? await leerJson(req) : null;
        const id = Number(req.headers['x-operacion']);
        return responder(200, await cuentas.usarRodeo(empresa.id, (rodeo) => (id && req.method !== 'GET'
          ? aplicarOperacion(rodeo, { id, dia: req.headers['x-dia'], metodo: req.method, camino: camino.slice(5), dato, quien: quienDe(empresa) })
          : ruta.hacer(rodeo, dato))));
      }
      throw new ErrorDeDatos('No encontrado.', 404);
    } catch (e) {
      if (e instanceof ErrorDeDatos) return responder(e.estado, { error: e.message });
      console.error(e);
      responder(500, { error: 'Hubo un error interno. El detalle está en el registro del sistema.' });
    }
  };
}
