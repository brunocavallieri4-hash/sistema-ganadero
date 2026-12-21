// Prueba la versión para Vercel contra un GitHub simulado, con las mismas respuestas que el real.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { abrirCuentas } from '../cuentas.js';
import { abrirRepositorio, huella } from '../github.js';
import { escribirMarkdown, leerMarkdown } from '../markdown.js';
import { crearNube } from '../nube.js';

const clave = 'clave-de-prueba', CODIGO = 'codigo-de-prueba', CRON = 'secreto-de-prueba';
const vaca = (caravana) => ({ caravana, color_caravana: 'Amarillo', tipo: 'Vaca', color: 'Negro', raza: 'Bonsmara', campo: 'Montes', potrero: 'Río' });

function githubSimulado(inicial = {}) {
  const g = { privado: true, cabeza: 'c0', guardados: new Map([['c0', new Map(Object.entries(inicial))]]), fallar: null, pedidos: [] };
  const textos = new Map(Object.values(inicial).map((t) => [huella(t), t]));
  const r = (status, dato, etag = null) => ({ ok: status < 300, status, headers: { get: () => etag }, json: async () => dato });
  g.archivos = () => Object.fromEntries(g.guardados.get(g.cabeza));
  g.traer = async (url, { method, headers, body }) => {
    const camino = url.replace('https://api.github.com', '');
    g.pedidos.push(`${method} ${camino}`);
    await new Promise((ok) => setTimeout(ok, Math.random() * 4));
    if (headers.Authorization !== 'Bearer permiso') return r(401, {});
    if (camino === '/repos/x/y') return r(200, { private: g.privado });
    if (camino.startsWith('/repos/x/y/git/ref/')) return headers['If-None-Match'] === g.cabeza ? r(304) : r(200, { object: { sha: g.cabeza } }, g.cabeza);
    if (camino.startsWith('/repos/x/y/git/trees/')) {
      const archivos = g.guardados.get(camino.split('/').at(-1).split('?')[0]);
      return r(200, { truncated: false, tree: [{ type: 'tree', path: 'empresas', sha: 'x' }, ...[...archivos].map(([path, t]) => ({ type: 'blob', path, sha: huella(t) }))] });
    }
    if (camino.startsWith('/repos/x/y/git/blobs/')) return r(200, { content: Buffer.from(textos.get(camino.split('/').at(-1))).toString('base64') });
    assert.equal(camino, '/graphql');
    const { input } = JSON.parse(body).variables;
    if (g.fallar === 'antes') return r(502, {});
    if (input.expectedHeadOid !== g.cabeza) return r(200, { data: { createCommitOnBranch: null }, errors: [{ type: Math.random() < 0.5 ? 'STALE_DATA' : 'FORBIDDEN', message: 'atrasado' }] });
    const nuevos = new Map(g.guardados.get(g.cabeza));
    for (const { path, contents } of input.fileChanges.additions) {
      const t = Buffer.from(contents, 'base64').toString('utf8');
      textos.set(huella(t), t);
      nuevos.set(path, t);
    }
    g.cabeza = `c${g.guardados.size}`;
    g.guardados.set(g.cabeza, nuevos);
    if (g.fallar === 'despues') throw new TypeError('corte'); // se guardó, pero la respuesta no llegó
    return r(200, { data: { createCommitOnBranch: { commit: { oid: g.cabeza } } } });
  };
  return g;
}

const abiertas = [];
// Cada llamada es como una copia distinta del programa en Vercel: no comparten memoria.
function copia(g, extra) {
  const nube = crearNube(abrirRepositorio('x/y', 'permiso', { traer: g.traer }), { secreto: CRON, ...extra });
  abiertas.push(nube);
  return nube;
}
let g;
before(() => { g = githubSimulado({ 'README.md': '# Inicio\n' }); });
after(() => { for (const n of abiertas) n.cerrar(); });

test('dos copias del programa ven las mismas empresas, sesiones y animales', async () => {
  const a = copia(g), b = copia(g);
  assert.equal(await a.cuentas.hayEmpresas(), false);
  const empresa = await a.cuentas.crear({ nombre: 'Estancia Ñandú', clave });
  const c = copia(g);
  assert.equal(await c.cuentas.hayEmpresas(), true);
  assert.equal(Object.keys(await c.cuentas.usarRodeo(empresa.id, (r) => r.ubicaciones())).length, 3);
  const token = await a.sesiones.abrir(empresa);
  assert.deepEqual({ ...await c.sesiones.leer(token) }, { id: empresa.id, nombre: 'Estancia Ñandú', rol: 'general' });
  assert.equal(await c.sesiones.leer(`${token}x`), null);
  assert.equal(await c.sesiones.leer('cualquiera'), null);
  const [texto, sello] = token.split('.');
  const otro = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(texto, 'base64url')), id: 2 })).toString('base64url');
  assert.equal(await c.sesiones.leer(`${otro}.${sello}`), null);

  await a.cuentas.usarRodeo(empresa.id, (r) => r.crear(vaca('1')));
  await c.cuentas.usarRodeo(empresa.id, (r) => r.crear(vaca('2')));
  assert.deepEqual((await copia(g).cuentas.usarRodeo(empresa.id, (r) => r.listar())).map((x) => x.caravana), ['1', '2']);

  // La segunda empresa no ve nada de la primera.
  const otra = await b.cuentas.crear({ nombre: 'Los Robles', clave });
  assert.deepEqual(await copia(g).cuentas.usarRodeo(otra.id, (r) => [r.listar(), r.ubicaciones()]), [[], {}]);
});

test('cargas simultáneas desde dos dispositivos no se pisan', async () => {
  const a = copia(g), b = copia(g);
  const numeros = Array.from({ length: 12 }, (_, i) => String(100 + i));
  await Promise.all(numeros.map((n, i) => (i % 2 ? a : b).cuentas.usarRodeo(1, (r) => r.crear(vaca(n)))));
  const lista = (await copia(g).cuentas.usarRodeo(1, (r) => r.listar())).map((x) => x.caravana);
  assert.deepEqual(lista.slice(-12), numeros);
  const r = await Promise.allSettled([a, b].map((n) => n.cuentas.usarRodeo(1, (x) => x.crear(vaca('777')))));
  assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
});

test('si GitHub falla, el cambio no queda a medias; si se guardó sin avisar, no se repite', async () => {
  const a = copia(g);
  const carga = (id, caravana) => a.cuentas.usarRodeo(1, (r) => r.aplicar({ id, dia: new Date().toLocaleDateString('sv-SE') }, () => r.crear(vaca(caravana))));
  const id = Date.now() * 1000;
  g.fallar = 'antes';
  await assert.rejects(carga(id, '888'), /502/);
  g.fallar = null;
  assert.ok(!(await a.cuentas.usarRodeo(1, (r) => r.listar())).some((x) => x.caravana === '888'));
  g.fallar = 'despues';
  await assert.rejects(carga(id, '888'), /conectar con GitHub/);
  g.fallar = null;
  assert.deepEqual({ ...await carga(id, '888') }, { repetida: true }); // el dispositivo reintenta la misma carga
  assert.equal((await copia(g).cuentas.usarRodeo(1, (r) => r.listar())).filter((x) => x.caravana === '888').length, 1);
});

test('mirar no guarda nada, y sin cambios no se vuelve a bajar', async () => {
  const a = copia(g);
  await a.cuentas.usarRodeo(1, (r) => r.listar());
  const antes = g.cabeza;
  await new Promise((r) => setTimeout(r, 1050));
  g.pedidos.length = 0;
  await a.cuentas.usarRodeo(1, (r) => r.listar());
  await a.precios.estado();
  assert.deepEqual(g.pedidos, ['GET /repos/x/y/git/ref/heads/main']);
  assert.equal(g.cabeza, antes);
});

test('frena los intentos fallidos, y cambiar la contraseña o suspender cierra las sesiones', async () => {
  const a = copia(g);
  for (let i = 0; i < 5; i++) await assert.rejects(a.cuentas.entrar({ nombre: 'los robles', clave: 'x' }), /no son correctas/);
  await a.cuentas.usarRodeo(1, (r) => r.crear(vaca('555'))); // un cambio en el medio no reinicia la cuenta
  await assert.rejects(a.cuentas.entrar({ nombre: 'Los Robles', clave }), /Demasiados intentos/);

  const b = copia(g);
  const empresa = await b.cuentas.entrar({ nombre: 'Los Robles', clave });
  const t1 = await b.sesiones.abrir(empresa), propia = await b.sesiones.abrir({ id: 1 });
  const { clave: nueva } = await b.cuentas.renovarClave(2);
  assert.equal(await copia(g).sesiones.leer(t1), null);
  assert.equal((await copia(g).sesiones.leer(propia)).id, 1);
  await assert.rejects(b.cuentas.entrar({ nombre: 'Los Robles', clave }), /no son correctas/);
  const t2 = await b.sesiones.abrir(await b.cuentas.entrar({ nombre: 'Los Robles', clave: nueva }));
  await b.cuentas.suspender(2, true);
  const c = copia(g);
  assert.equal(await c.sesiones.leer(t2), null);
  await assert.rejects(c.cuentas.entrar({ nombre: 'Los Robles', clave: nueva }), /suspendida/);
  await c.cuentas.suspender(2, false);
  assert.equal(await c.sesiones.leer(t2), null);
  assert.equal((await c.cuentas.entrar({ nombre: 'Los Robles', clave: nueva })).id, 2);
});

test('los precios se guardan sin pisar los de otra copia', async () => {
  const a = copia(g, { traer: async () => { throw new Error('fuente caída'); } });
  await a.precios.estado();
  await copia(g).precios.fijarFlete({ arranque: 300000, km: 5500, dato: '2026-11-01', url: 'https://example.com/' });
  await a.precios.actualizar({ reintentar: true });
  const p = await copia(g).precios.estado();
  assert.deepEqual(p.flete.valor, { arranque: 300000, km: 5500 });
  assert.equal(p.maiz.error, 'fuente caída');
});

test('toma los datos que subió la computadora: el dueño los activa poniendo su contraseña', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nube-'));
  const local = abrirCuentas(join(dir, 'local'));
  try {
    const { id } = await local.crear({ nombre: 'Mi Campo S.A.', clave: 'la-de-la-computadora' });
    const ternero = local.rodeoDe(id).crear({ ...vaca('50'), kilos: 410 });
    local.rodeoDe(id).registrarProblema(ternero.id, { problema: 'Tratamiento especial', detalle: 'renguea | pata' });
    const h = githubSimulado(await escribirMarkdown(local));
    const a = copia(h);
    assert.equal(await a.cuentas.hayEmpresas(), false);
    await assert.rejects(a.cuentas.entrar({ nombre: 'Mi Campo S.A.', clave: '' }), /no son correctas/);
    await assert.rejects(a.cuentas.generarCodigo('Ana'), /Primero/);
    await assert.rejects(a.cuentas.crear({ nombre: 'Mi Campo S.A.', clave, codigo: 'x' }, true), /código/);
    const antes = h.archivos();
    assert.deepEqual(await a.cuentas.crear({ nombre: 'mi campo s.a.', clave }), { id, nombre: 'Mi Campo S.A.', rol: 'general' });
    for (const [c, t] of Object.entries(antes)) if (c.startsWith('empresas/')) assert.equal(h.archivos()[c], t, c);
    const b = copia(h);
    assert.equal((await b.cuentas.entrar({ nombre: 'Mi Campo S.A.', clave })).id, id);
    assert.deepEqual(await b.cuentas.usarRodeo(id, (r) => r.tablas()), local.rodeoDe(id).tablas());
    await assert.rejects(b.cuentas.crear({ nombre: 'Mi Campo S.A.', clave }), /Ya hay/);
    assert.ok(!JSON.stringify(h.archivos()).includes(clave));

    // Y todo se puede reconstruir en una computadora con lo que hay en GitHub.
    for (const [c, t] of Object.entries(h.archivos())) {
      mkdirSync(dirname(join(dir, 'bajado', c)), { recursive: true });
      writeFileSync(join(dir, 'bajado', c), t);
    }
    const otra = abrirCuentas(join(dir, 'otra'));
    assert.equal(await leerMarkdown(join(dir, 'bajado'), otra, async () => clave), 1);
    assert.deepEqual(otra.rodeoDe(1).tablas(), local.rodeoDe(id).tablas());
    otra.cerrar();
  } finally {
    local.cerrar();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('no funciona con un repositorio público, un permiso vencido ni datos incompletos', async () => {
  const h = githubSimulado({ 'README.md': '# x\n\n| id | nombre |\n| --- | --- |\n| 1 | Campo |\n' });
  await assert.rejects(copia(h).cuentas.usarRodeo(1, (r) => r.listar()), /Faltan los datos/);
  h.privado = false;
  await assert.rejects(copia(h).cuentas.hayEmpresas(), /público/);
  const vencida = crearNube(abrirRepositorio('x/y', 'otro', { traer: h.traer }), { secreto: CRON });
  await assert.rejects(vencida.cuentas.hayEmpresas(), /venció/);
  vencida.cerrar();
});

test('la entrada de Vercel atiende con dominio, código y secreto', async () => {
  Object.assign(process.env, { GITHUB_DATOS_TOKEN: 'permiso', CODIGO_ALTA: CODIGO, CRON_SECRET: CRON, DOMINIO: 'rodeo.example' });
  const real = globalThis.fetch;
  globalThis.fetch = (url, o) => g.traer(url.replace('brunocavallieri4-hash/sistema-ganadero-datos', 'x/y'), o);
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
  const post = async (path, dato) => JSON.parse((await pedir(path, { metodo: 'POST', dato })).cuerpo);
  try {
    assert.equal((await pedir('/api/sesion', { host: 'otro.example' })).estado, 403);
    assert.equal((await pedir('/api/animales')).estado, 401);
    assert.equal((await pedir('/api/diario')).estado, 401);
    assert.equal((await pedir('/api/diario', { Authorization: 'Bearer otro' })).estado, 401);
    assert.equal((await pedir('/api/empresas', { metodo: 'POST', dato: { nombre: 'Intrusa', clave } })).estado, 403);
    const entrada = await pedir('/api/sesion', { metodo: 'POST', dato: { nombre: 'Estancia Ñandú', clave } });
    assert.match(entrada.cookie, /HttpOnly; SameSite=Strict; Path=\/; Secure; Max-Age=2592000/); // 30 días: aguanta en el campo
    assert.equal((await pedir('/api/animales', { metodo: 'POST', dato: vaca('999') })).estado, 200);
    assert.ok(JSON.parse((await pedir('/api/animales')).cuerpo).some((x) => x.caravana === '999'));
    assert.equal(JSON.parse((await pedir('/api/calculadora')).cuerpo).precios.flete.valor.km, 5500);
    assert.equal((await pedir('/api/stock.xlsx?empresa=1')).cuerpo.subarray(0, 2).toString(), 'PK');
    const id = Date.now() * 1000, dia = new Date().toLocaleDateString('sv-SE');
    const operaciones = [{ id, dia, metodo: 'POST', camino: 'animales', dato: vaca('S1') }, { id: id + 1000, dia, metodo: 'POST', camino: 'animales', dato: vaca('999') }];
    for (let i = 0; i < 2; i++) assert.deepEqual((await post('/api/operaciones', { operaciones })).resultados.map((r) => r.ok), [true, false]);
    assert.equal(JSON.parse((await pedir('/api/animales')).cuerpo).filter((x) => x.caravana === 'S1').length, 1);
    assert.equal((await pedir('/api/base')).cuerpo.readUInt16BE(0), 0x1f8b); // comprimida
    const { codigo } = await post('/api/clientes', { maestro: CODIGO, cliente: 'Cliente' });
    // Dos copias a la vez: el código vale en todas, y una sola vez.
    const altas = await Promise.allSettled([copia(g), copia(g)].map((n, i) => n.cuentas.crear({ nombre: `Del cliente ${i}`, clave, codigo }, true)));
    assert.deepEqual(altas.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    const c = copia(g);
    assert.match((await c.cuentas.codigos())[0].empresa, /^Del cliente/);
    assert.deepEqual(await c.cuentas.usarRodeo(altas.find((x) => x.value).value.id, (x) => x.listar()), []);
    g.fallar = 'antes';
    assert.ok((await pedir('/api/animales', { metodo: 'POST', dato: vaca('1001') })).estado >= 500); // el dispositivo la guarda y reintenta
    assert.equal((await pedir('/salud')).estado, 200);
  } finally {
    g.fallar = null;
    globalThis.fetch = real;
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
  }
});

test('empleados en internet: quedan en GitHub para todas las copias y su sesión se corta al quitarlos', async () => {
  const a = copia(g);
  const empresa = await a.cuentas.entrar({ nombre: 'Estancia Ñandú', clave });
  const { id, clave: suya } = await a.cuentas.agregarUsuario(empresa.id, 'Juan');
  const b = copia(g);
  const juan = await b.cuentas.entrar({ nombre: 'Estancia Ñandú', clave: suya });
  assert.deepEqual(juan, { id: empresa.id, nombre: 'Estancia Ñandú', rol: 'simple', usuario: { id, nombre: 'Juan' } });
  const token = await b.sesiones.abrir(juan);
  assert.deepEqual(await copia(g).sesiones.leer(token), juan);
  // El dueño sigue entrando como dueño, y quien administra entra con todo el acceso.
  assert.equal((await copia(g).sesiones.leer(await a.sesiones.abrir(empresa))).rol, 'general');
  const admin = await a.cuentas.comoAdministrador(empresa.id);
  assert.deepEqual(await copia(g).sesiones.leer(await a.sesiones.abrir(admin)), { ...admin, rol: 'general', admin: true });
  // Quitarlo corta su sesión en todas las copias.
  await copia(g).cuentas.quitarUsuario(empresa.id, id);
  assert.equal(await copia(g).sesiones.leer(token), null);
  await assert.rejects(copia(g).cuentas.entrar({ nombre: 'Estancia Ñandú', clave: suya }), /no son correctas/);
});
