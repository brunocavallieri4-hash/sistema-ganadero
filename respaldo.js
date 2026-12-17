// Sube a GitHub una copia de los datos cada vez que cambian.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const ejecutar = promisify(execFile);
const COPIA = 'respaldo';

export function crearRespaldoGit(raiz, cuentas) {
  const estado = { ultimo: null, error: null };
  let enCurso = null;

  const git = async (...args) => (await ejecutar('git', args, {
    cwd: raiz,
    timeout: 60_000,
    windowsHide: true,
    // Sin ventanas de inicio de sesión: si falta permiso, tiene que fallar y avisar.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  })).stdout.trim();

  async function subir() {
    try {
      if (!existsSync(join(raiz, '.git'))) throw new Error('esta carpeta no está conectada a GitHub');
      cuentas.copiarEn(join(raiz, COPIA));
      if (await git('status', '--porcelain', '--', COPIA)) {
        await git('add', '--', COPIA);
        await git('commit', '-m', 'Respaldo de datos', '--', COPIA);
      }
      // Se sube siempre: así también salen los respaldos que quedaron pendientes sin internet.
      try {
        await git('push', 'origin', 'HEAD');
      } catch {
        // GitHub tiene cambios nuevos (por ejemplo, una actualización del sistema): se traen y se reintenta.
        await git('pull', '--rebase', '--autostash', 'origin', await git('rev-parse', '--abbrev-ref', 'HEAD'))
          .catch(async (e) => { await git('rebase', '--abort').catch(() => {}); throw e; });
        await git('push', 'origin', 'HEAD');
        estado.actualizado = true;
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
