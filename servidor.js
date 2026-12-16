// Servidor local. Uso: node servidor.js [--abrir] [--puerto=4780] [--datos=carpeta]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { exec } from 'node:child_process';
import { join, resolve } from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { abrirCuentas } from './cuentas.js';
import { ErrorDeDatos, hoy, LISTAS } from './datos.js';
import { excelDeStock } from './excel.js';
import { crearPrecios } from './precios.js';
import { crearRespaldoGit } from './respaldo.js';

const RAIZ = import.meta.dirname;
const ARCHIVOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/calculo.js': ['calculo.js', 'text/javascript; charset=utf-8'],
  '/calculadora.js': ['calculadora.js', 'text/javascript; charset=utf-8'],
  '/estilo.css': ['estilo.css', 'text/css; charset=utf-8'],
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

const COOKIE = 'rodeo_sesion';
const DURACION_SESION = 12 * 60 * 60 * 1000;
const resumen = (v) => createHash('sha256').update(String(v ?? '')).digest();

export function crearServidor(cuentas, { estadoRespaldo = null, internet = null, precios = null } = {}) {
  // internet = { dominio, codigoAlta }: publicado con HTTPS. Sin eso, solo atiende a esta computadora.
  // En memoria: al reiniciar el sistema hay que volver a entrar.
  const sesiones = new Map();
  const leerToken = (req) => (req.headers.cookie ?? '').split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const ponerCookie = (res, valor, extra = '') =>
    res.setHeader('Set-Cookie', `${COOKIE}=${valor}; HttpOnly; SameSite=Strict; Path=/${internet ? '; Secure' : ''}${extra}`);
  const abrirSesion = (req, res, empresa) => {
    sesiones.delete(leerToken(req));
    for (const [t, s] of sesiones) if (s.vence < Date.now()) sesiones.delete(t);
    const token = randomBytes(32).toString('hex');
    sesiones.set(token, { empresa, vence: Date.now() + DURACION_SESION });
    ponerCookie(res, token);
    return { empresa };
  };

  const empresaDe = (req) => {
    const s = sesiones.get(leerToken(req));
    return s && s.vence > Date.now() ? s.empresa : null;
  };

  const publicas = {
    'GET /api/sesion': (req) => ({ empresa: empresaDe(req), hayEmpresas: cuentas.hayEmpresas(), pideCodigo: Boolean(internet) }),
    'POST /api/sesion': async (req, res) => abrirSesion(req, res, await cuentas.entrar(await leerJson(req))),
    'POST /api/empresas': async (req, res) => {
      const dato = await leerJson(req);
      // En internet, sin código cualquiera podría crear cuentas.
      if (internet && !timingSafeEqual(resumen(dato.codigo), resumen(internet.codigoAlta))) {
        throw new ErrorDeDatos('El código de alta no es correcto.', 403);
      }
      return abrirSesion(req, res, await cuentas.crear(dato));
    },
    'DELETE /api/sesion': (req, res) => {
      sesiones.delete(leerToken(req));
      ponerCookie(res, '', '; Max-Age=0');
      return { ok: true };
    },
  };

  const rutasDe = (rodeo) => [
    ['GET', /^\/api\/listas$/, () => ({ ...LISTAS, ubicaciones: rodeo.ubicaciones(), metas: rodeo.metas(), productos: rodeo.productos() })],
    ['POST', /^\/api\/sanidad$/, async (_, req) => rodeo.registrarSanidad(await leerJson(req))],
    ['DELETE', /^\/api\/sanidad\/(\d+)$/, (id) => rodeo.quitarSanidad(id)],
    ['GET', /^\/api\/calculadora$/, () => ({ precios: precios?.estado() ?? {}, propios: rodeo.ajustes() })],
    ['PUT', /^\/api\/calculadora$/, async (_, req) => rodeo.ajustar(await leerJson(req))],
    ['PUT', /^\/api\/metas$/, async (_, req) => rodeo.fijarMeta(await leerJson(req))],
    ['POST', /^\/api\/eventos$/, async (_, req) => rodeo.registrarEvento(await leerJson(req))],
    ['DELETE', /^\/api\/eventos\/(\d+)$/, (id) => rodeo.quitarEvento(id)],
    ['POST', /^\/api\/pases$/, async (_, req) => rodeo.pasar(await leerJson(req))],
    ['POST', /^\/api\/animales\/(\d+)\/pesajes$/, async (id, req) => rodeo.pesar(id, await leerJson(req))],
    ['DELETE', /^\/api\/pesajes\/(\d+)$/, (id) => rodeo.quitarPesaje(id)],
    ['POST', /^\/api\/potreros$/, async (_, req) => rodeo.agregarPotrero(await leerJson(req))],
    ['DELETE', /^\/api\/potreros$/, async (_, req) => rodeo.quitarPotrero(await leerJson(req))],
    ['GET', /^\/api\/respaldo$/, () => estadoRespaldo],
    ['GET', /^\/api\/animales$/, () => rodeo.listar()],
    ['POST', /^\/api\/animales$/, async (_, req) => rodeo.crear(await leerJson(req))],
    ['GET', /^\/api\/animales\/(\d+)$/, (id) => rodeo.ficha(id)],
    ['PUT', /^\/api\/animales\/(\d+)$/, async (id, req) => rodeo.editar(id, await leerJson(req))],
    ['DELETE', /^\/api\/animales\/(\d+)$/, (id) => rodeo.eliminar(id)],
    ['GET', /^\/api\/bajas$/, () => rodeo.listar({ deBaja: true })],
    ['POST', /^\/api\/animales\/(\d+)\/baja$/, async (id, req) => rodeo.darDeBaja(id, await leerJson(req))],
    ['DELETE', /^\/api\/animales\/(\d+)\/baja$/, (id) => rodeo.deshacerBaja(id)],
    ['POST', /^\/api\/animales\/(\d+)\/problemas$/, async (id, req) => rodeo.registrarProblema(id, await leerJson(req))],
    ['PUT', /^\/api\/problemas\/(\d+)\/resolver$/, (id) => rodeo.resolverProblema(id)],
    ['DELETE', /^\/api\/problemas\/(\d+)$/, (id) => rodeo.quitarProblema(id)],
  ];

  return createServer(async (req, res) => {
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
      if (internet ? host !== internet.dominio : !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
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

      const empresa = empresaDe(req);
      if (!empresa) throw new ErrorDeDatos('Entrá con la cuenta de tu empresa.', 401);
      // Si en otra pestaña se entró con otra empresa, esta no debe leer ni escribir en la equivocada.
      const esperada = req.headers['x-empresa'] ?? new URLSearchParams(consulta).get('empresa');
      if (esperada !== String(empresa.id)) throw new ErrorDeDatos('En otra pestaña se entró con otra empresa.', 401);
      const rodeo = cuentas.rodeoDe(empresa.id);

      if (req.method === 'GET' && camino === '/api/stock.xlsx') {
        const nombre = `Stock ${empresa.nombre.replace(/[^\p{L}\p{N} .-]/gu, '').replace(/ +/g, ' ')} ${hoy()}.xlsx`;
        const contenido = excelDeStock(empresa.nombre, rodeo.listar(), rodeo.ubicaciones(), rodeo.listar({ deBaja: true }), rodeo.historialSanitario());
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="stock.xlsx"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
          'Cache-Control': 'no-store',
        });
        return res.end(contenido);
      }
      for (const [metodo, patron, accion] of rutasDe(rodeo)) {
        const m = req.method === metodo && camino.match(patron);
        if (m) return responder(200, await accion(m[1], req));
      }
      throw new ErrorDeDatos('No encontrado.', 404);
    } catch (e) {
      if (e instanceof ErrorDeDatos) return responder(e.estado, { error: e.message });
      console.error(e);
      responder(500, { error: 'Hubo un error interno. El detalle está en la ventana del servidor.' });
    }
  });
}

if (import.meta.main) {
  const opcion = (nombre, defecto) =>
    process.argv.find((a) => a.startsWith(`--${nombre}=`))?.split('=').slice(1).join('=') ?? defecto;
  // Modo internet: se activa con DOMINIO (por ejemplo, mi-rodeo.up.railway.app).
  const { DOMINIO, CODIGO_ALTA, CARPETA_DATOS, PORT } = process.env;
  const internet = DOMINIO ? { dominio: DOMINIO, codigoAlta: CODIGO_ALTA } : null;
  if (internet && ((CODIGO_ALTA ?? '').length < 12 || !CARPETA_DATOS)) {
    console.error('Para publicar en internet hacen falta CODIGO_ALTA (12 caracteres o más) y CARPETA_DATOS.');
    process.exit(1);
  }
  const puerto = Number(opcion('puerto', internet ? PORT || 4780 : 4780));
  const direccion = `http://localhost:${puerto}`;
  const abrir = () => {
    if (process.argv.includes('--abrir') && process.platform === 'win32') exec(`start "" "${direccion}"`);
  };

  const carpeta = resolve(RAIZ, opcion('datos', internet ? CARPETA_DATOS : 'datos'));
  const cuentas = abrirCuentas(carpeta);
  const precios = crearPrecios(carpeta);
  const actualizarPrecios = () => precios.actualizar().catch((e) => console.error('No se pudieron actualizar los precios:', e.message));
  const respaldar = () => {
    try { cuentas.respaldar(); } catch (e) { console.error('No se pudo hacer el respaldo:', e.message); }
  };
  respaldar();
  setInterval(respaldar, 60 * 60 * 1000).unref();

  // En internet o con otra carpeta de datos (pruebas) no se sube nada a GitHub.
  const github = internet || opcion('datos', null) ? null : crearRespaldoGit(RAIZ, cuentas);
  const servidor = crearServidor(cuentas, { estadoRespaldo: github?.estado, internet, precios });
  servidor.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log(`El puerto ${puerto} ya está en uso: probablemente el sistema ya está abierto en ${direccion}`);
      return abrir();
    }
    throw e;
  });
  // Sin HTTPS se expondrían las contraseñas: fuera del modo internet, solo atiende a esta computadora.
  servidor.listen(puerto, internet ? '0.0.0.0' : '127.0.0.1', () => {
    actualizarPrecios();
    setInterval(actualizarPrecios, 60 * 60 * 1000).unref();
    if (internet) return console.log(`Sistema ganadero publicado en https://${DOMINIO}`);
    console.log(`Sistema ganadero funcionando en ${direccion}`);
    console.log('Dejá esta ventana abierta mientras lo uses. Para cerrar el sistema, cerrala.');
    abrir();
    github?.subir();
    if (github) setInterval(github.subir, 5 * 60 * 1000);
  });
}
