import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirCuentas } from '../cuentas.js';
import { exigirPrivado, subirArchivos } from '../github.js';
import { aTabla, deTabla, leerMarkdown } from '../markdown.js';
import { crearRespaldoGit } from '../respaldo.js';

const vaca = { color_caravana: 'Amarillo', tipo: 'Vaca', color: 'Negro', raza: 'Bonsmara', campo: 'Montes', potrero: 'Río' };

test('las tablas .md conservan cualquier texto', () => {
  const filas = [null, '', '—', 'a|b', 'a\\', '\\|', 'uno\ndos', '<br>', '<b>*x*</b> [y](z) `c`', 'Ñandú', '- |---|'].map((a, i) => ({ a, b: String(i) }));
  assert.deepEqual(deTabla(aTabla(filas, ['a', 'b'])), filas);
  assert.throws(() => deTabla('| a | b |\n| --- | --- |\n| 1 |'), /dañada/);
});

test('guarda los datos en .md, no repite, avisa si falla, frena si es público y se puede reconstruir', async () => {
  const base = mkdtempSync(join(tmpdir(), 'respaldo-'));
  const raiz = join(base, 'sistema'), remoto = join(base, 'remoto.git'), inicial = join(base, 'inicial');
  mkdirSync(raiz);
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git(base, 'init', '--bare', '-b', 'main', remoto);
  git(base, 'clone', remoto, inicial);
  git(inicial, '-c', 'user.name=P', '-c', 'user.email=p@example.com', 'commit', '--allow-empty', '-m', 'Inicio');
  git(inicial, 'push', 'origin', 'HEAD:main');

  const cuentas = abrirCuentas(join(base, 'datos'));
  const a = await cuentas.crear({ nombre: 'La | Prueba', clave: 'clave-de-prueba' });
  const b = await cuentas.crear({ nombre: 'Otra', clave: 'clave-de-prueba' });
  const rodeo = cuentas.rodeoDe(a.id);
  let publico = false;
  const respaldo = crearRespaldoGit(raiz, cuentas, { remoto, comprobar: async () => { if (publico) throw new Error('es público'); } });
  const subidos = () => Number(git(remoto, 'rev-list', '--count', 'main'));
  try {
    const madre = rodeo.crear({ ...vaca, caravana: '1', kilos: 450 });
    const toro = rodeo.crear({ ...vaca, caravana: '2', tipo: 'Toro' });
    rodeo.crear({ ...vaca, caravana: '3', tipo: 'Ternero', sexo: 'Macho', madre: '1', padre: '2', fecha_nacimiento: '2026-08-01', peso_nacer: 35.5 });
    rodeo.registrarProblema(madre.id, { problema: 'Tratamiento especial', detalle: 'renguea | pata\nizquierda' });
    rodeo.registrarSanidad({ ids: [madre.id, toro.id], tratamiento: 'Vacuna', producto: 'Aftosa' });
    rodeo.registrarEvento({ ids: [madre.id], tipo: 'Tacto', resultado: 'Preñada', meses: 3 });
    rodeo.pasar({ ids: [3], etapa: 'Recría' });
    rodeo.fijarMeta({ etapa: 'Recría', kilos: 300 });
    rodeo.ajustar({ clave: 'provincia', valor: 'Salta' });
    rodeo.darDeBaja(toro.id, { motivo: 'Venta', fecha: '2026-12-01', kilos: 800 });
    cuentas.rodeoDe(b.id).agregarPotrero({ campo: 'Sur', potrero: 'Bajo' });

    assert.equal((await respaldo.subir()).error, null);
    await respaldo.subir();
    assert.equal(subidos(), 2);

    renameSync(remoto, `${remoto}x`);
    rodeo.crear({ ...vaca, caravana: '4' });
    assert.match((await respaldo.subir()).error, /No se pudo subir/);
    renameSync(`${remoto}x`, remoto);
    publico = true;
    assert.match((await respaldo.subir()).error, /No se pudo subir/);
    assert.equal(subidos(), 2);
    publico = false;
    assert.equal((await respaldo.subir()).error, null);
    assert.equal(subidos(), 3);

    // Recuperación real: descargar los .md y reconstruir todo, con otra contraseña.
    const clon = join(base, 'clon');
    git(base, 'clone', remoto, clon);
    assert.match(readFileSync(join(clon, 'empresas', '1', 'README.md'), 'utf8'), /3 animales en stock y 1 baja\./);
    const recuperado = abrirCuentas(join(base, 'recuperado'));
    await leerMarkdown(clon, recuperado, async () => 'clave-nueva-1');
    const { id } = await recuperado.entrar({ nombre: 'la | prueba', clave: 'clave-nueva-1' });
    assert.deepEqual(recuperado.rodeoDe(id).tablas(), rodeo.tablas());
    assert.deepEqual(recuperado.rodeoDe(id).listar(), rodeo.listar());
    assert.deepEqual(recuperado.rodeoDe(2).tablas(), cuentas.rodeoDe(b.id).tablas());
    recuperado.cerrar();
  } finally {
    cuentas.cerrar();
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('GitHub: solo sube a un repositorio privado y solo lo que cambió', async () => {
  const responder = (estado, dato) => ({ ok: estado < 300, status: estado, json: async () => dato });
  await exigirPrivado('x/y', async () => responder(404));
  await assert.rejects(exigirPrivado('x/y', async () => responder(200)), /es público/);
  await assert.rejects(exigirPrivado('x/y', async () => responder(403)), /no se pudo comprobar/);

  const pedidos = [];
  const github = (privado) => async (url, { method, body }) => {
    const camino = url.split('/repos/x/y')[1];
    pedidos.push([method, camino, body && JSON.parse(body)]);
    if (camino === '') return responder(200, { private: privado, default_branch: 'main' });
    if (camino === '/git/ref/heads/main') return responder(200, { object: { sha: 'c1' } });
    // Huella conocida de git para "hello\n".
    if (method === 'GET') return responder(200, { tree: [{ path: 'igual.md', sha: 'ce013625030ba8dba906f756967f9e9ca394464a' }] });
    return responder(200, { sha: 'nuevo' });
  };
  await assert.rejects(subirArchivos('x/y', 't', { 'a.md': '1' }, github(false)), /público/);
  assert.equal(await subirArchivos('x/y', 't', { 'igual.md': 'hello\n' }, github(true)), 0);
  assert.ok(pedidos.every(([m]) => m === 'GET'));
  assert.equal(await subirArchivos('x/y', 't', { 'igual.md': 'hello\n', 'a.md': '1' }, github(true)), 1);
  assert.deepEqual(pedidos.find(([m, c]) => m === 'POST' && c === '/git/trees')[2].tree.map((t) => t.path), ['a.md']);
});
