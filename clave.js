// Cambia la contraseña de una empresa desde esta computadora.
import { createInterface } from 'node:readline/promises';
import { join } from 'node:path';
import { abrirCuentas } from './cuentas.js';

const cuentas = abrirCuentas(process.env.CARPETA_DATOS || join(import.meta.dirname, 'datos'));
const consola = createInterface({ input: process.stdin, output: process.stdout });
try {
  const nombre = await consola.question('Nombre de la empresa: ');
  const clave = await consola.question('Contraseña nueva (mínimo 8 caracteres): ');
  await cuentas.cambiarClave(nombre, clave);
  console.log('Listo. Ya podés entrar con la contraseña nueva.');
} catch (e) {
  console.log(e.message);
} finally {
  consola.close();
  cuentas.cerrar();
}
