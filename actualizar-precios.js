// Actualiza los precios de la calculadora y muestra cómo quedaron. Lo usa la tarea diaria de las 8.
// Uso: node actualizar-precios.js
//      node actualizar-precios.js --arranque=263585 --km=5022 --fecha=2026-10-01 --url=https://...   (guarda un flete nuevo)
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { crearPrecios } from './precios.js';

const texto = { type: 'string' };
const { values: o } = parseArgs({ options: { arranque: texto, km: texto, fecha: texto, url: texto } });
const precios = crearPrecios(join(import.meta.dirname, 'datos'));
try {
  if (Object.keys(o).length) precios.fijarFlete({ arranque: Number(o.arranque), km: Number(o.km), dato: o.fecha, url: o.url });
  else await precios.actualizar({ reintentar: true });
} catch (e) {
  console.error(`No se guardó: ${e.message}`);
  process.exitCode = 1;
}
for (const p of Object.values(precios.estado())) {
  const valor = Array.isArray(p.valor) ? p.valor.map((t) => `${t.nombre}: $${t.precio}`).join('; ') : JSON.stringify(p.valor);
  const consultado = p.consultado ? new Date(p.consultado).toLocaleString('es-AR', { hour12: false }) : 'nunca';
  console.log(`${p.nombre} | precio al ${p.dato} | consultado ${consultado} | ${p.error ? `FALLÓ: ${p.error}` : p.viejo ? 'VIEJO' : 'bien'} | ${valor}`);
}
