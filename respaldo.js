// Versión local: guarda los datos en .md en el repositorio privado de datos, cada vez que cambian.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { exigirPrivado, REPOSITORIO_DATOS } from './github.js';
import { escribirMarkdown } from './markdown.js';

const ejecutar = promisify(execFile);

export function crearRespaldoGit(raiz, cuentas, {
  remoto = `https://github.com/${REPOSITORIO_DATOS}.git`, comprobar = () => exigirPrivado(REPOSITORIO_DATOS),
} = {}) {
  const estado = { ultimo: null, error: null };
  const carpeta = join(raiz, 'datos-md');
  let enCurso = null;

  const git = async (cwd, ...args) => (await ejecutar('git', ['-c', 'core.longpaths=true', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    timeout: 60_000,
    windowsHide: true,
    // Sin ventanas de inicio de sesión: si falta permiso, tiene que fallar y avisar.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  })).stdout.trim();

  async function subir() {
    try {
      if (!existsSync(join(carpeta, '.git'))) await git(raiz, 'clone', remoto, carpeta);
      // Cuando la página de internet toma los datos, esta computadora deja de escribirlos: pisaría lo nuevo con lo viejo.
      await git(carpeta, 'fetch').catch(() => {}); // sin internet se sigue con lo último que se sabe
      if (await git(carpeta, 'ls-tree', '--name-only', '@{upstream}', 'sistema/empresas.md')) {
        estado.error = 'Estos datos ya se manejan desde la página de internet. Lo que cargues en esta computadora no llega ahí.';
        return estado;
      }
      for (const [camino, texto] of Object.entries(await escribirMarkdown(cuentas))) {
        const archivo = join(carpeta, camino);
        if (existsSync(archivo) && readFileSync(archivo, 'utf8') === texto) continue;
        mkdirSync(dirname(archivo), { recursive: true });
        writeFileSync(archivo, texto);
      }
      if (await git(carpeta, 'status', '--porcelain')) {
        const quien = async (dato) => git(raiz, 'config', `user.${dato}`).catch(() => `sistema${dato === 'email' ? '@localhost' : ''}`);
        await git(carpeta, 'add', '--all');
        await git(carpeta, '-c', `user.name=${await quien('name')}`, '-c', `user.email=${await quien('email')}`, 'commit', '-m', 'Datos actualizados');
      }
      // Compara con lo último subido: así también salen los que quedaron pendientes sin internet.
      if (await git(carpeta, 'rev-list', '--count', '@{upstream}..HEAD') !== '0') {
        await comprobar();
        await git(carpeta, 'push', 'origin', 'HEAD');
      }
      estado.ultimo = new Date().toISOString();
      estado.error = null;
    } catch (e) {
      estado.error = 'No se pudo subir el respaldo a GitHub. Se reintenta solo cada 5 minutos.';
      console.error('Respaldo en GitHub:', (e.stderr || e.message).trim());
    }
    return estado;
  }

  return {
    estado,
    subir: () => (enCurso ??= subir().finally(() => { enCurso = null; })),
  };
}
