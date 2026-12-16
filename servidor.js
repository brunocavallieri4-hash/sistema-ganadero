// Servidor local. Uso: node servidor.js [--abrir] [--puerto=4780] [--datos=carpeta]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { exec } from 'node:child_process';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { abrirCuentas } from './cuentas.js';
import { ErrorDeDatos, hoy, LISTAS } from './datos.js';
import { excelDeStock } from './excel.js';
import { crearRespaldoGit } from './respaldo.js';

const RAIZ = import.meta.dirname;
const ARCHIVOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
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
    if (cuerpo.length > 20000) throw new ErrorDeDatos('Demasiados datos.', 413);
  }
  let dato;
  try { dato = JSON.parse(cuerpo); } catch { /* se informa abajo */ }
  if (!dato || typeof dato !== 'object' || Array.isArray(dato)) throw new ErrorDeDatos('Los datos enviados no son válidos.');
  return dato;
}

const COOKIE = 'rodeo_sesion';

export function crearServidor(cuentas, estadoRespaldo = null) {
  // En memoria: al cerrar el sistema hay que volver a entrar.
  const sesiones = new Map();
  const leerToken = (req) => (req.headers.cookie ?? '').split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const ponerCookie = (res, valor, extra = '') =>
    res.setHeader('Set-Cookie', `${COOKIE}=${valor}; HttpOnly; SameSite=Strict; Path=/${extra}`);
  const abrirSesion = (req, res, empresa) => {
    sesiones.delete(leerToken(req));
    const token = randomBytes(32).toString('hex');
    sesiones.set(token, empresa);
    ponerCookie(res, token);
    return { empresa };
  };

  const publicas = {
    'GET /api/sesion': (req) => ({ empresa: sesiones.get(leerToken(req)) ?? null, hayEmpresas: cuentas.hayEmpresas() }),
    'POST /api/sesion': async (req, res) => abrirSesion(req, res, await cuentas.entrar(await leerJson(req))),
    'POST /api/empresas': async (req, res) => abrirSesion(req, res, await cuentas.crear(await leerJson(req))),
    'DELETE /api/sesion': (req, res) => {
      sesiones.delete(leerToken(req));
      ponerCookie(res, '', '; Max-Age=0');
      return { ok: true };
    },
  };

  const rutasDe = (rodeo) => [
    ['GET', /^\/api\/listas$/, () => LISTAS],
    ['GET', /^\/api\/respaldo$/, () => estadoRespaldo],
    ['GET', /^\/api\/animales$/, () => rodeo.listar()],
    ['POST', /^\/api\/animales$/, async (_, req) => rodeo.crear(await leerJson(req))],
    ['GET', /^\/api\/animales\/(\d+)$/, (id) => rodeo.ficha(id)],
    ['PUT', /^\/api\/animales\/(\d+)$/, async (id, req) => rodeo.editar(id, await leerJson(req))],
    ['DELETE', /^\/api\/animales\/(\d+)$/, (id) => rodeo.eliminar(id)],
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
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) {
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

      const empresa = sesiones.get(leerToken(req));
      if (!empresa) throw new ErrorDeDatos('Entrá con la cuenta de tu empresa.', 401);
      // Si en otra pestaña se entró con otra empresa, esta no debe leer ni escribir en la equivocada.
      const esperada = req.headers['x-empresa'] ?? new URLSearchParams(consulta).get('empresa');
      if (esperada !== String(empresa.id)) throw new ErrorDeDatos('En otra pestaña se entró con otra empresa.', 401);
      const rodeo = cuentas.rodeoDe(empresa.id);

      if (req.method === 'GET' && camino === '/api/stock.xlsx') {
        const nombre = `Stock ${empresa.nombre.replace(/[^\p{L}\p{N} .-]/gu, '').replace(/ +/g, ' ')} ${hoy()}.xlsx`;
        const contenido = excelDeStock(empresa.nombre, rodeo.listar());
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
  const puerto = Number(opcion('puerto', 4780));
  const direccion = `http://localhost:${puerto}`;
  const abrir = () => {
    if (process.argv.includes('--abrir') && process.platform === 'win32') exec(`start "" "${direccion}"`);
  };

  const cuentas = abrirCuentas(resolve(RAIZ, opcion('datos', 'datos')));
  const respaldar = () => {
    try { cuentas.respaldar(); } catch (e) { console.error('No se pudo hacer el respaldo:', e.message); }
  };
  respaldar();
  setInterval(respaldar, 60 * 60 * 1000).unref();

  // Con otra carpeta de datos (pruebas) no se sube nada a GitHub.
  const github = opcion('datos', null) ? null : crearRespaldoGit(RAIZ, cuentas);
  const servidor = crearServidor(cuentas, github?.estado);
  servidor.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log(`El puerto ${puerto} ya está en uso: probablemente el sistema ya está abierto en ${direccion}`);
      return abrir();
    }
    throw e;
  });
  // Solo esta computadora: abrirlo a la red necesita HTTPS para no exponer las contraseñas.
  servidor.listen(puerto, '127.0.0.1', () => {
    console.log(`Sistema ganadero funcionando en ${direccion}`);
    console.log('Dejá esta ventana abierta mientras lo uses. Para cerrar el sistema, cerrala.');
    abrir();
    github?.subir();
    if (github) setInterval(github.subir, 5 * 60 * 1000);
  });
}
