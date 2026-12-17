// Atiende los pedidos del navegador. La usan el servidor local (servidor.js) y Vercel (api/index.js).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ErrorDeDatos, hoy, LISTAS } from './datos.js';
import { excelDeStock } from './excel.js';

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
export const DURACION_SESION = 12 * 60 * 60 * 1000;
const resumen = (v) => createHash('sha256').update(String(v ?? '')).digest();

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

// En memoria: al reiniciar el sistema hay que volver a entrar.
function sesionesEnMemoria() {
  const sesiones = new Map();
  return {
    abrir(token, empresa) {
      for (const [t, s] of sesiones) if (s.vence < Date.now()) sesiones.delete(t);
      sesiones.set(token, { empresa, vence: Date.now() + DURACION_SESION });
    },
    leer(token) {
      const s = sesiones.get(token);
      return s && s.vence > Date.now() ? s.empresa : null;
    },
    cerrar: (token) => sesiones.delete(token),
  };
}

// Las cuentas, las sesiones y los precios pueden responder al momento (local) o con espera (nube).
export function crearAtencion(cuentas, { estadoRespaldo = null, internet = null, precios = null, sesiones = sesionesEnMemoria() } = {}) {
  // internet = { dominio, codigoAlta }: publicado con HTTPS. Sin eso, solo atiende a esta computadora.
  const leerToken = (req) => (req.headers.cookie ?? '').split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const ponerCookie = (res, valor, extra = '') =>
    res.setHeader('Set-Cookie', `${COOKIE}=${valor}; HttpOnly; SameSite=Strict; Path=/${internet ? '; Secure' : ''}${extra}`);
  const abrirSesion = async (req, res, empresa) => {
    await sesiones.cerrar(leerToken(req));
    const token = randomBytes(32).toString('hex');
    await sesiones.abrir(token, empresa);
    ponerCookie(res, token);
    return { empresa };
  };

  const empresaDe = async (req) => {
    const token = leerToken(req);
    return token ? sesiones.leer(token) : null;
  };

  const publicas = {
    'GET /api/sesion': async (req) => ({ empresa: await empresaDe(req), hayEmpresas: await cuentas.hayEmpresas(), pideCodigo: Boolean(internet) }),
    'POST /api/sesion': async (req, res) => abrirSesion(req, res, await cuentas.entrar(await leerJson(req))),
    'POST /api/empresas': async (req, res) => {
      const dato = await leerJson(req);
      // En internet, sin código cualquiera podría crear cuentas.
      if (internet && !timingSafeEqual(resumen(dato.codigo), resumen(internet.codigoAlta))) {
        throw new ErrorDeDatos('El código de alta no es correcto.', 403);
      }
      return abrirSesion(req, res, await cuentas.crear(dato));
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

      const empresa = await empresaDe(req);
      if (!empresa) throw new ErrorDeDatos('Entrá con la cuenta de tu empresa.', 401);
      // Si en otra pestaña se entró con otra empresa, esta no debe leer ni escribir en la equivocada.
      const esperada = req.headers['x-empresa'] ?? new URLSearchParams(consulta).get('empresa');
      if (esperada !== String(empresa.id)) throw new ErrorDeDatos('En otra pestaña se entró con otra empresa.', 401);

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
      for (const [metodo, patron, accion, conDatos] of RUTAS) {
        const m = req.method === metodo && camino.match(patron);
        if (!m) continue;
        const dato = conDatos ? await leerJson(req) : null;
        return responder(200, await cuentas.usarRodeo(empresa.id, (rodeo) => accion(rodeo, m[1], dato)));
      }
      throw new ErrorDeDatos('No encontrado.', 404);
    } catch (e) {
      if (e instanceof ErrorDeDatos) return responder(e.estado, { error: e.message });
      console.error(e);
      responder(500, { error: 'Hubo un error interno. El detalle está en el registro del sistema.' });
    }
  };
}
