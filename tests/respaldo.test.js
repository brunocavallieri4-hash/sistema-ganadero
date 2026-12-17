import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirCuentas } from '../cuentas.js';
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

  const vaca = { color_caravana: 'Amarillo', tipo: 'Vaca', color: 'Negro', raza: 'Bonsmara', campo: 'Montes', potrero: 'Río' };
  const cuentas = abrirCuentas(join(base, 'datos'));
  const empresa = await cuentas.crear({ nombre: 'La Prueba', clave: 'clave-de-prueba' });
  const rodeo = cuentas.rodeoDe(empresa.id);
  const respaldo = crearRespaldoGit(raiz, cuentas);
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

    // Si GitHub tiene un cambio nuevo hecho desde otro lado, lo trae y sube igual.
    const otro = join(base, 'otro');
    execFileSync('git', ['clone', remoto, otro], { stdio: 'ignore' });
    const g2 = (...a) => execFileSync('git', a, { cwd: otro, stdio: 'ignore' });
    g2('config', 'user.name', 'Otro'); g2('config', 'user.email', 'otro@example.com');
    writeFileSync(join(otro, 'nuevo.txt'), 'actualización');
    g2('add', 'nuevo.txt'); g2('commit', '-m', 'Actualización'); g2('push', 'origin', 'main');
    rodeo.crear({ ...vaca, caravana: '3' });
    assert.equal((await respaldo.subir()).error, null);
    assert.ok(existsSync(join(raiz, 'nuevo.txt')));
    assert.equal(subidos(), 4);

    // Recuperación real: clonar y abrir la copia.
    execFileSync('git', ['clone', remoto, join(base, 'clon')], { stdio: 'ignore' });
    const recuperado = abrirCuentas(join(base, 'clon', 'respaldo'));
    const { id } = await recuperado.entrar({ nombre: 'la prueba', clave: 'clave-de-prueba' });
    assert.deepEqual(recuperado.rodeoDe(id).listar().map((a) => a.caravana), ['1', '2', '3']);
    recuperado.cerrar();
  } finally {
    cuentas.cerrar();
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
});
