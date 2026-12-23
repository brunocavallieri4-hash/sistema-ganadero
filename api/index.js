// Entrada para Vercel: atiende todo lo que empieza con /api. Las pantallas (carpeta public) las sirve Vercel directamente.
import { createHash, timingSafeEqual } from 'node:crypto';
import { crearAtencion } from '../atencion.js';
import { abrirRepositorio, REPOSITORIO_DATOS } from '../github.js';
import { crearNube } from '../nube.js';

// Vercel trabaja con hora universal y no deja cambiarla desde su panel: sin esto, a la noche ya sería "mañana".
process.env.TZ = 'America/Argentina/Buenos_Aires';

const { CODIGO_ALTA = '', CRON_SECRET = '', DOMINIO, GITHUB_DATOS_TOKEN, VERCEL_PROJECT_PRODUCTION_URL } = process.env;
// La dirección vieja sigue atendiendo: hay teléfonos con la app instalada y cargas sin subir ahí.
const PROPIOS = ['rodeoagro.com.ar', 'sistema-ganadero-three.vercel.app'];
const dominio = [DOMINIO, VERCEL_PROJECT_PRODUCTION_URL, ...PROPIOS].filter(Boolean);
const faltan = [
  !GITHUB_DATOS_TOKEN && 'GITHUB_DATOS_TOKEN',
  CODIGO_ALTA.length < 12 && 'CODIGO_ALTA (12 caracteres o más)',
  CRON_SECRET.length < 16 && 'CRON_SECRET (16 caracteres o más)',
].filter(Boolean);

const nube = faltan.length ? null : crearNube(abrirRepositorio(REPOSITORIO_DATOS, GITHUB_DATOS_TOKEN), { secreto: CRON_SECRET });
const atender = nube && crearAtencion(nube.cuentas, {
  internet: { dominio, codigoAlta: CODIGO_ALTA },
  precios: nube.precios,
  sesiones: nube.sesiones,
});

const resumen = (v) => createHash('sha256').update(v ?? '').digest();
const responder = (res, estado, dato) => {
  res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(dato));
};

export default async function (req, res) {
  if (!nube) {
    console.error(`Faltan variables en Vercel: ${faltan.join(', ')}`);
    return responder(res, 500, { error: `Falta configurar en Vercel: ${faltan.join(', ')}.` });
  }
  if (req.url.split('?')[0] !== '/api/diario') return atender(req, res);

  // Tarea diaria (vercel.json): precios de la calculadora.
  if (!timingSafeEqual(resumen(req.headers.authorization), resumen(`Bearer ${CRON_SECRET}`))) {
    return responder(res, 401, { error: 'No autorizado.' });
  }
  try {
    await nube.precios.actualizar({ reintentar: true });
    const estado = await nube.precios.estado();
    responder(res, 200, Object.fromEntries(Object.entries(estado).map(([id, p]) => [id, p.error ?? p.dato])));
  } catch (e) {
    console.error(e);
    responder(res, 500, { error: 'Falló la tarea diaria.' });
  }
}
