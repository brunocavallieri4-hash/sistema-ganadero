// Reconstruye los datos desde los archivos .md. Uso: node restaurar.js [carpeta con los .md]
// Los deja en una carpeta nueva, sin tocar `datos`. Pide una contraseña nueva por empresa: los .md no las guardan.
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { abrirCuentas } from './cuentas.js';
import { leerMarkdown } from './markdown.js';

const nombre = `datos-restaurados-${new Date().toLocaleString('sv-SE').replace(/\D/g, '-')}`;
const cuentas = abrirCuentas(join(import.meta.dirname, nombre));
const consola = createInterface({ input: process.stdin, output: process.stdout });
try {
  const n = await leerMarkdown(process.argv[2] ?? join(import.meta.dirname, 'datos-md'), cuentas,
    (empresa) => consola.question(`Contraseña nueva para ${empresa} (mínimo 8 caracteres): `));
  console.log(`Listo: ${n} ${n === 1 ? 'empresa' : 'empresas'} en ${nombre}. Para usarla, cerrá el sistema y ponele el nombre "datos".`);
} catch (e) {
  console.error(`No se pudo: ${e.message}`);
  process.exitCode = 1;
} finally {
  consola.close();
  cuentas.cerrar();
}
