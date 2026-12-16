import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirRodeo } from '../datos.js';
import { crearRespaldoGit } from '../respaldo.js';

test('sube los datos, no repite si no hay cambios, avisa si falla y se recupera', async () => {
  const base = mkdtempSync(join(tmpdir(), 'respaldo-'));
  const raiz = join(base, 'sistema');
  const remoto = join(base, 'remoto.git');
  mkdirSync(raiz);
  const git = (...a) => execFileSync('git', a, { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  execFileSync('git', ['init', '--bare', '-b', 'main', remoto], { stdio: 'ignore' });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Prueba');
  git('config', 'user.email', 'prueba@example.com');
  git('remote', 'add', 'origin', remoto);

  const vaca = { tipo: 'Vaca', color: 'Negro', raza: 'Bonsmara', campo: 'Montes', potrero: 'Río' };
  const rodeo = abrirRodeo(join(base, 'datos'));
  const respaldo = crearRespaldoGit(raiz, rodeo);
  const subidos = () => Number(git('--git-dir', remoto, 'rev-list', '--count', 'main'));
  try {
    rodeo.crear({ ...vaca, caravana: '1' });
    assert.equal((await respaldo.subir()).error, null);
    await respaldo.subir();
    assert.equal(subidos(), 1);

    renameSync(remoto, `${remoto}x`);
    rodeo.crear({ ...vaca, caravana: '2' });
    assert.match((await respaldo.subir()).error, /No se pudo subir/);
    renameSync(`${remoto}x`, remoto);
    assert.equal((await respaldo.subir()).error, null);
    assert.equal(subidos(), 2);

    // Recuperación real: clonar y abrir la copia.
    execFileSync('git', ['clone', remoto, join(base, 'clon')], { stdio: 'ignore' });
    const recuperado = abrirRodeo(join(base, 'clon', 'respaldo'));
    assert.deepEqual(recuperado.listar().map((a) => a.caravana), ['1', '2']);
    recuperado.cerrar();
  } finally {
    rodeo.cerrar();
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
});
