// Los datos de las empresas como archivos .md: se leen en GitHub y alcanzan para reconstruir el sistema.
// No llevan contraseñas ni la fecha de escritura: si no cambió ningún dato, los archivos salen idénticos.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const VACIO = '—'; // sin dato; una celda en blanco es un texto vacío
const aCelda = (v) => (v === null ? VACIO
  : v === VACIO ? `\\${VACIO}` : String(v).replace(/[\\|<>*_`[\]]/g, '\\$&').replace(/\r?\n/g, '<br>'));
const deCelda = (c) => (c === VACIO ? null : c.replace(/<br>|\\(.)/g, (t, signo) => signo ?? '\n'));

export function aTabla(filas, columnas) {
  const linea = (celdas) => `| ${celdas.join(' | ')} |`;
  return [linea(columnas), linea(columnas.map(() => '---')), ...filas.map((f) => linea(columnas.map((c) => aCelda(f[c]))))].join('\n');
}

export function deTabla(texto) {
  const filas = texto.split(/\r?\n/).filter((l) => l.startsWith('|'))
    .map((l) => [...l.slice(1).matchAll(/((?:\\.|[^\\|])*)\|/g)].map((m) => m[1].trim()));
  const [columnas, , ...resto] = filas;
  return resto.map((celdas) => {
    if (celdas.length !== columnas.length) throw new Error(`Hay una fila dañada: ${celdas.join(' | ')}`);
    return Object.fromEntries(columnas.map((c, i) => [c, deCelda(celdas[i])]));
  });
}

const contar = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function resumen(nombre, { animales }) {
  const stock = animales.filter((a) => !a.baja_motivo);
  const grupos = [...Map.groupBy(stock, (a) => `${a.campo}\n${a.potrero}\n${a.tipo}`).values()]
    .map((g) => ({ Campo: g[0].campo, Potrero: g[0].potrero, Tipo: g[0].tipo, Animales: g.length }))
    .sort((x, y) => x.Campo.localeCompare(y.Campo, 'es') || x.Potrero.localeCompare(y.Potrero, 'es') || x.Tipo.localeCompare(y.Tipo, 'es'));
  return `# ${aCelda(nombre)}\n\n${contar(stock.length, 'animal', 'animales')} en stock y ${contar(animales.length - stock.length, 'baja', 'bajas')}.\n`
    + (grupos.length ? `\n${aTabla(grupos, ['Campo', 'Potrero', 'Tipo', 'Animales'])}\n` : '');
}

export function archivosDeEmpresa(id, nombre, tablas) {
  const archivos = { [`empresas/${id}/README.md`]: resumen(nombre, Object.fromEntries(Object.entries(tablas).map(([t, { filas }]) => [t, filas]))) };
  for (const [tabla, { columnas, filas }] of Object.entries(tablas)) archivos[`empresas/${id}/${tabla}.md`] = `# ${tabla}\n\n${aTabla(filas, columnas)}\n`;
  return archivos;
}

export const indiceDeEmpresas = (empresas) => '# Datos del sistema ganadero\n\nLos escribe el sistema. No los edites a mano: un error puede dejar a una empresa sin funcionar.\n\n'
  + `${aTabla(empresas, ['id', 'nombre'])}\n\nCada empresa tiene su carpeta en \`empresas\`, con un resumen y un archivo por cada tipo de dato.\n`;

// Todos los archivos de la versión local: { 'empresas/1/animales.md': texto, ... }.
export async function escribirMarkdown(cuentas) {
  const archivos = {};
  const empresas = await cuentas.empresas();
  for (const { id, nombre } of empresas) {
    Object.assign(archivos, archivosDeEmpresa(id, nombre, await cuentas.usarRodeo(id, (rodeo) => rodeo.tablas())));
  }
  archivos['README.md'] = indiceDeEmpresas(empresas);
  return archivos;
}

// Reconstruye las cuentas desde una carpeta con los .md. pedirClave(nombre) devuelve la contraseña nueva.
export async function leerMarkdown(origen, cuentas, pedirClave) {
  if (cuentas.hayEmpresas()) throw new Error('La carpeta de destino ya tiene empresas.');
  const empresas = deTabla(readFileSync(join(origen, 'README.md'), 'utf8'));
  for (const { id, nombre } of empresas) {
    const carpeta = join(origen, 'empresas', id);
    const tablas = Object.fromEntries(readdirSync(carpeta).filter((a) => a.endsWith('.md') && a !== 'README.md')
      .map((a) => [a.slice(0, -3), deTabla(readFileSync(join(carpeta, a), 'utf8'))]));
    const nueva = await cuentas.crear({ nombre, clave: await pedirClave(nombre) });
    cuentas.rodeoDe(nueva.id).cargarTablas(tablas);
  }
  return empresas.length;
}
