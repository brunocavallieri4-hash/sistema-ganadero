// Carga en la página de internet un flete nuevo para la calculadora, desde esta computadora.
// Uso: node administrar-nube.js flete --arranque=263585 --km=5022 --fecha=2026-10-01 --url=https://...
// El permiso de GitHub va en el archivo .env.local: GITHUB_DATOS_TOKEN=...
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { abrirRepositorio, REPOSITORIO_DATOS } from './github.js';
import { crearNube } from './nube.js';

const texto = { type: 'string' };
const { values: o, positionals: [orden] } = parseArgs({ allowPositionals: true, options: { arranque: texto, km: texto, fecha: texto, url: texto } });
const local = join(import.meta.dirname, '.env.local');
if (existsSync(local)) process.loadEnvFile(local);
const permiso = process.env.GITHUB_DATOS_TOKEN;
if (orden !== 'flete' || !permiso) {
  console.log(permiso ? 'Uso: node administrar-nube.js flete --arranque=... --km=... --fecha=... --url=...' : 'Falta GITHUB_DATOS_TOKEN en el archivo .env.local. Ver PUBLICAR.md.');
  process.exit(1);
}
const nube = crearNube(abrirRepositorio(REPOSITORIO_DATOS, permiso), { secreto: 'no se usa' });
try {
  await nube.precios.fijarFlete({ arranque: Number(o.arranque), km: Number(o.km), dato: o.fecha, url: o.url });
  console.log('Listo: flete guardado.');
} catch (e) {
  console.error(`No se pudo: ${e.message}`);
  process.exitCode = 1;
} finally {
  nube.cerrar();
}
