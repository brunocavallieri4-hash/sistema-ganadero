// Prueba la versión para Vercel contra un Postgres de prueba que corre adentro de la misma prueba.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirCuentas } from '../cuentas.js';
import { escribirMarkdown } from '../markdown.js';

// La versión local no necesita paquetes: sin "npm install", estas pruebas se saltean.
const paquetes = await Promise.all([import('@electric-sql/pglite'), import('@electric-sql/pglite-socket'), import('../conexion.js'), import('../nube.js')])
  .catch((e) => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; return null; });
const opciones = { skip: paquetes ? false : 'falta npm install' };

const clave = 'clave-de-prueba', CODIGO = 'codigo-de-prueba', CRON = 'secreto-de-prueba';
const vaca = (caravana) => ({ caravana, color_caravana: 'Amarillo', tipo: 'Vaca', color: 'Negro', raza: 'Bonsmara', campo: 'Montes', potrero: 'Río' });
let base, socket, direccion, carpeta;
const abiertos = [];

before(async () => {
  if (!paquetes) return;
  const [{ PGlite }, { PGLiteSocketServer }] = paquetes;
  carpeta = mkdtempSync(join(tmpdir(), 'nube-'));
  base = await PGlite.create();
  socket = new PGLiteSocketServer({ db: base, port: 0, host: '127.0.0.1', maxConnections: 50 });
  await socket.start();
  direccion = `postgresql://postgres:postgres@${socket.getServerConn()}/postgres?sslmode=disable`;
});
after(async () => {
  if (!paquetes) return;
  for (const { nube, grupo } of abiertos) { nube.cerrar(); await grupo.end(); }
  await socket.stop();
  await base.close();
  rmSync(carpeta, { recursive: true, force: true });
});

// Cada llamada es como una copia distinta del programa en Vercel: no comparten memoria.
function copia(extra) {
  const [, , { conectar }, { crearNube }] = paquetes;
  const grupo = conectar(direccion);
  const nube = crearNube(grupo, extra);
  abiertos.push({ nube, grupo });
  return nube;
}

test('dos copias del programa ven las mismas empresas, sesiones y animales', opciones, async () => {
  const a = copia(), b = copia();
  assert.equal(await a.cuentas.hayEmpresas(), false);
  const empresa = await a.cuentas.crear({ nombre: 'Estancia Ñandú', clave });
  assert.equal(await b.cuentas.hayEmpresas(), true);
  assert.equal(Object.keys(await b.cuentas.usarRodeo(empresa.id, (r) => r.ubicaciones())).length, 3);
  await a.sesiones.abrir('un-token', empresa);
  assert.deepEqual(await b.sesiones.leer('un-token'), { id: empresa.id, nombre: 'Estancia Ñandú' });
  await b.sesiones.cerrar('un-token');
  assert.equal(await a.sesiones.leer('un-token'), null);

  await a.cuentas.usarRodeo(empresa.id, (r) => r.crear(vaca('1')));
  await b.cuentas.usarRodeo(empresa.id, (r) => r.crear(vaca('2')));
  assert.deepEqual((await a.cuentas.usarRodeo(empresa.id, (r) => r.listar())).map((x) => x.caravana), ['1', '2']);

  // La segunda empresa no ve nada de la primera.
  const otra = await b.cuentas.crear({ nombre: 'Los Robles', clave });
  assert.deepEqual(await a.cuentas.usarRodeo(otra.id, (r) => [r.listar(), r.ubicaciones()]), [[], {}]);
});

test('cargas simultáneas desde dos dispositivos no se pisan', opciones, async () => {
  const a = copia(), b = copia();
  const numeros = Array.from({ length: 12 }, (_, i) => String(100 + i));
  await Promise.all(numeros.map((n, i) => (i % 2 ? a : b).cuentas.usarRodeo(1, (r) => r.crear(vaca(n)))));
  const lista = (await copia().cuentas.usarRodeo(1, (r) => r.listar())).map((x) => x.caravana);
  assert.deepEqual(lista.slice(-12), numeros);
  // La misma caravana al mismo tiempo: entra una sola.
  const r = await Promise.allSettled([a, b].map((n) => n.cuentas.usarRodeo(1, (x) => x.crear(vaca('777')))));
  assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
});

test('si la nube falla al guardar, el cambio no queda a medias', opciones, async () => {
  const a = copia();
  await a.cuentas.usarRodeo(1, (r) => r.listar());
  await base.exec(`CREATE FUNCTION falla() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'corte'; END $$;
    CREATE TRIGGER falla BEFORE UPDATE ON bases FOR EACH ROW EXECUTE FUNCTION falla()`);
  await assert.rejects(a.cuentas.usarRodeo(1, (r) => r.crear(vaca('888'))), /corte/);
  await base.exec('DROP TRIGGER falla ON bases; DROP FUNCTION falla()');
  assert.ok(!(await a.cuentas.usarRodeo(1, (r) => r.listar())).some((x) => x.caravana === '888'));
  await a.cuentas.usarRodeo(1, (r) => r.crear(vaca('888')));
});

test('los intentos fallidos se cuentan entre todas las copias', opciones, async () => {
  for (let i = 0; i < 5; i++) await assert.rejects(copia().cuentas.entrar({ nombre: 'los robles', clave: 'x' }), /no son correctas/);
  await assert.rejects(copia().cuentas.entrar({ nombre: 'Los Robles', clave }), /Demasiados intentos/);
  await base.exec("UPDATE intentos SET hasta = now() - interval '1 second'");
  assert.equal((await copia().cuentas.entrar({ nombre: 'Los Robles', clave })).nombre, 'Los Robles');
});

test('cambiar la contraseña cierra las sesiones de esa empresa', opciones, async () => {
  const a = copia();
  await a.sesiones.abrir('t1', { id: 1, nombre: 'Estancia Ñandú' });
  await a.sesiones.abrir('t2', { id: 2, nombre: 'Los Robles' });
  await a.cuentas.cambiarClave('los robles', 'otra-clave-nueva');
  assert.equal(await a.sesiones.leer('t2'), null);
  assert.equal((await a.sesiones.leer('t1')).id, 1);
});

test('una empresa suspendida no entra en ninguna copia y conserva sus datos', opciones, async () => {
  const a = copia(), entrar = () => copia().cuentas.entrar({ nombre: 'Los Robles', clave: 'otra-clave-nueva' });
  await a.sesiones.abrir('t3', { id: 2, nombre: 'Los Robles' });
  await a.cuentas.suspender(2, true);
  await a.sesiones.cerrarEmpresa(2);
  assert.equal(await copia().sesiones.leer('t3'), null);
  await assert.rejects(entrar(), /suspendida/);
  await a.cuentas.cambiarClave('Los Robles', 'otra-clave-nueva'); // se puede, y no la reactiva
  await assert.rejects(entrar(), /suspendida/);
  await a.cuentas.suspender(2, false);
  assert.equal((await entrar()).id, 2);
});

test('los precios se guardan por fuente y la tarea diaria deja una sola copia por día', opciones, async () => {
  const a = copia({ traer: async () => { throw new Error('fuente caída'); } });
  await a.precios.actualizar({ reintentar: true });
  assert.equal((await copia().precios.estado()).maiz.error, 'fuente caída');
  await a.precios.fijarFlete({ arranque: 300000, km: 5500, dato: '2026-11-01', url: 'https://example.com/' });
  const p = await copia().precios.estado();
  assert.deepEqual(p.flete.valor, { arranque: 300000, km: 5500 });
  assert.equal(p.maiz.error, 'fuente caída');
  await a.mantener();
  await a.mantener();
  assert.equal((await base.query('SELECT count(*)::int n FROM copias')).rows[0].n, 3);
});

test('los datos de la nube también salen en .md', opciones, async () => {
  const archivos = await escribirMarkdown(copia().cuentas);
  assert.match(archivos['README.md'], /Estancia Ñandú[^]*Los Robles/);
  assert.match(archivos['empresas/1/animales.md'], /\| 888 \|/);
});

test('baja una copia completa y no pisa la nube al subir', opciones, async () => {
  const destino = join(carpeta, 'bajada');
  assert.equal(await copia().bajar(destino), 2);
  const local = abrirCuentas(destino);
  const { id } = await local.entrar({ nombre: 'Estancia Ñandú', clave });
  assert.ok(local.rodeoDe(id).listar().length > 12);
  local.cerrar();
  await assert.rejects(copia().subir(destino), /ya tiene datos/);
  await base.exec('TRUNCATE bases');
  assert.equal(await copia().subir(destino), 2);
  assert.ok((await copia().cuentas.usarRodeo(id, (r) => r.listar())).length > 12);
  assert.ok(existsSync(destino));
});

test('la entrada de Vercel atiende con dominio, código y secreto', opciones, async () => {
  Object.assign(process.env, { DATABASE_URL: direccion, CODIGO_ALTA: CODIGO, CRON_SECRET: CRON, DOMINIO: 'rodeo.example' });
  const { default: atender } = await import('../api/index.js');
  const s = createServer(atender);
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  let cookie = '';
  const pedir = (path, { metodo = 'GET', dato, host = 'rodeo.example', ...otros } = {}) => new Promise((ok, mal) => {
    request({ host: '127.0.0.1', port: s.address().port, path, method: metodo, agent: false,
      headers: { Host: host, Cookie: cookie, 'X-Empresa': '1', 'Content-Type': 'application/json', ...otros } }, async (res) => {
      const partes = [];
      for await (const p of res) partes.push(p);
      if (res.headers['set-cookie']) cookie = res.headers['set-cookie'][0].split(';')[0];
      ok({ estado: res.statusCode, cuerpo: Buffer.concat(partes), cookie: res.headers['set-cookie']?.[0] });
    }).on('error', mal).end(dato && JSON.stringify(dato));
  });
  try {
    assert.equal((await pedir('/api/sesion', { host: 'otro.example' })).estado, 403);
    assert.equal((await pedir('/api/animales')).estado, 401);
    assert.equal((await pedir('/api/diario')).estado, 401);
    assert.equal((await pedir('/api/diario', { Authorization: 'Bearer otro' })).estado, 401);
    assert.equal((await pedir('/api/empresas', { metodo: 'POST', dato: { nombre: 'Intrusa', clave } })).estado, 403);
    const entrada = await pedir('/api/sesion', { metodo: 'POST', dato: { nombre: 'Estancia Ñandú', clave } });
    assert.match(entrada.cookie, /HttpOnly; SameSite=Strict; Path=\/; Secure/);
    assert.equal((await pedir('/api/animales', { metodo: 'POST', dato: vaca('999') })).estado, 200);
    assert.ok(JSON.parse((await pedir('/api/animales')).cuerpo).some((x) => x.caravana === '999'));
    assert.equal(JSON.parse((await pedir('/api/calculadora')).cuerpo).precios.flete.valor.km, 5500);
    assert.equal((await pedir('/api/stock.xlsx?empresa=1')).cuerpo.subarray(0, 2).toString(), 'PK');
    assert.match(entrada.cookie, /Max-Age=2592000/); // 30 días: la sesión aguanta en el campo
    const id = Date.now() * 1000, dia = new Date().toLocaleDateString('sv-SE');
    const operaciones = [{ id, dia, metodo: 'POST', camino: 'animales', dato: vaca('S1') }, { id: id + 1000, dia, metodo: 'POST', camino: 'animales', dato: vaca('999') }];
    for (let i = 0; i < 2; i++) {
      const { resultados } = JSON.parse((await pedir('/api/operaciones', { metodo: 'POST', dato: { operaciones } })).cuerpo);
      assert.deepEqual(resultados.map((r) => r.ok), [true, false]);
    }
    assert.equal(JSON.parse((await pedir('/api/animales')).cuerpo).filter((x) => x.caravana === 'S1').length, 1);
    assert.equal((await pedir('/api/base')).cuerpo.readUInt16BE(0), 0x1f8b); // comprimida
    const { codigo } = JSON.parse((await pedir('/api/clientes', { metodo: 'POST', dato: { maestro: CODIGO, cliente: 'Cliente' } })).cuerpo);
    const c = copia(); // otra copia del programa: el código vale en todas, y una sola vez
    const altas = await Promise.allSettled([c, copia()].map((n, i) => n.cuentas.crear({ nombre: `Del cliente ${i}`, clave, codigo }, true)));
    assert.deepEqual(altas.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    assert.match((await c.cuentas.codigos())[0].empresa, /^Del cliente/);
    assert.deepEqual(await c.cuentas.usarRodeo(altas.find((x) => x.value).value.id, (x) => x.listar()), []);
    assert.equal((await pedir('/salud')).estado, 200);
  } finally {
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
  }
});
