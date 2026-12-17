// Administra los datos publicados en la nube, desde esta computadora.
// Uso: node administrar-nube.js subir   pasa la carpeta `datos` a la nube (solo si está vacía)
//      node administrar-nube.js bajar   descarga una copia completa
//      node administrar-nube.js clave   cambia la contraseña de una empresa
//      node administrar-nube.js flete --arranque=263585 --km=5022 --fecha=2026-10-01 --url=https://...
// La dirección de la base va en el archivo .env.local: DATABASE_URL=postgresql://...
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { conectar } from './conexion.js';
import { crearNube } from './nube.js';

const RAIZ = import.meta.dirname;
const texto = { type: 'string' };
const { values: o, positionals: [orden] } = parseArgs({ allowPositionals: true, options: { arranque: texto, km: texto, fecha: texto, url: texto } });

const ordenes = {
  async subir(nube) {
    const n = await nube.subir(join(RAIZ, 'datos'));
    console.log(`Listo: ${n} ${n === 1 ? 'empresa subida' : 'empresas subidas'}. Desde ahora usá solo la dirección de internet: lo que cargues en esta computadora no se pasa solo.`);
  },
  async bajar(nube) {
    const nombre = `datos-nube-${new Date().toLocaleString('sv-SE').replace(/\D/g, '-')}`;
    const n = await nube.bajar(join(RAIZ, nombre));
    console.log(`Listo: ${n} ${n === 1 ? 'empresa' : 'empresas'} en la carpeta ${nombre}.`);
  },
  async clave(nube) {
    const consola = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const nombre = await consola.question('Nombre de la empresa: ');
      await nube.cuentas.cambiarClave(nombre, await consola.question('Contraseña nueva (mínimo 8 caracteres): '));
    } finally { consola.close(); }
    console.log('Listo. Ya podés entrar con la contraseña nueva.');
  },
  async flete(nube) {
    await nube.precios.fijarFlete({ arranque: Number(o.arranque), km: Number(o.km), dato: o.fecha, url: o.url });
    console.log('Listo: flete guardado.');
  },
};

if (existsSync(join(RAIZ, '.env.local'))) process.loadEnvFile(join(RAIZ, '.env.local'));
if (!Object.hasOwn(ordenes, orden ?? '') || !process.env.DATABASE_URL) {
  console.log(process.env.DATABASE_URL ? 'Indicá qué hacer: subir, bajar, clave o flete.' : 'Falta DATABASE_URL en el archivo .env.local. Ver PUBLICAR.md.');
  process.exit(1);
}
const grupo = conectar(process.env.DATABASE_URL);
const nube = crearNube(grupo);
try {
  await ordenes[orden](nube);
} catch (e) {
  console.error(`No se pudo: ${e.message}`);
  process.exitCode = 1;
} finally {
  nube.cerrar();
  await grupo.end();
}
