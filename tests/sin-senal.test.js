// Lo que hace el servidor con las cargas hechas sin señal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirCuentas } from '../cuentas.js';
import { hoy } from '../datos.js';
import { crearServidor } from '../servidor.js';

let carpeta, cuentas, servidor, base, encabezados, numero = Date.now() * 1000;
const vaca = (caravana, extra) => ({ caravana, color_caravana: 'Amarillo', tipo: 'Vaca', color: 'Negro', raza: 'Bonsmara', campo: 'Montes', potrero: 'Río', ...extra });
const ayer = new Date(Date.now() - 36 * 3600000).toLocaleDateString('sv-SE');
const carga = (metodo, camino, dato, dia = hoy()) => ({ id: (numero += 1000), dia, metodo, camino, dato });

async function pedir(camino, metodo = 'GET', dato, extra) {
  const r = await fetch(base + camino, { method: metodo, body: dato && JSON.stringify(dato), headers: { ...encabezados, ...extra, ...(dato && { 'Content-Type': 'application/json' }) } });
  return { estado: r.status, cuerpo: await r.json(), cookie: r.headers.get('set-cookie') };
}
const subir = async (...operaciones) => (await pedir('operaciones', 'POST', { operaciones })).cuerpo.resultados;

before(async () => {
  carpeta = mkdtempSync(join(tmpdir(), 'sin-senal-'));
  cuentas = abrirCuentas(carpeta);
  servidor = crearServidor(cuentas);
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${servidor.address().port}/api/`;
  const { cuerpo, cookie } = await pedir('empresas', 'POST', { nombre: 'Campo', clave: 'clave-de-prueba' });
  encabezados = { cookie: cookie.split(';')[0], 'X-Empresa': String(cuerpo.empresa.id) };
});
after(async () => {
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  cuentas.cerrar();
  rmSync(carpeta, { recursive: true });
});

test('una carga repetida se aplica una sola vez, por la cola o directa', async () => {
  const alta = carga('POST', 'animales', vaca('1'));
  assert.deepEqual(await subir(alta, alta), [{ ok: true }, { ok: true }]);
  assert.deepEqual(await subir(alta), [{ ok: true }]);
  const directa = carga('POST', 'animales', vaca('2'));
  const extra = { 'X-Operacion': String(directa.id), 'X-Dia': directa.dia };
  const creada = await pedir('animales', 'POST', directa.dato, extra);
  assert.equal(creada.cuerpo.id, directa.id);
  assert.equal((await pedir('animales', 'POST', directa.dato, extra)).estado, 200);
  assert.deepEqual(await subir(directa), [{ ok: true }]);
  assert.deepEqual((await pedir('animales')).cuerpo.map((a) => a.caravana), ['1', '2']);
});

test('el animal creado sin señal conserva su id, y lo cargado después lo encuentra', async () => {
  const alta = carga('POST', 'animales', vaca('3', { kilos: '300' }));
  const r = await subir(alta, carga('POST', `animales/${alta.id}/pesajes`, { kilos: '410', fecha: hoy() }), carga('POST', 'pases', { ids: [alta.id], etapa: 'Engorde' }, ayer));
  assert.ok(r.every((x) => x.ok));
  const f = (await pedir(`animales/${alta.id}`)).cuerpo;
  assert.deepEqual([f.etapa, f.peso, f.pases[0].fecha], ['Engorde', 410, ayer]); // el pase queda con el día en que se hizo
});

test('una carga rechazada no frena a las demás ni queda a medias', async () => {
  const [a, b] = (await pedir('animales')).cuerpo;
  const r = await subir(
    carga('POST', 'animales', vaca('1')),
    carga('POST', 'animales', vaca('4', { kilos: '99999' })),
    carga('POST', 'animales/999/pesajes', { kilos: '300' }),
    carga('POST', 'inventada', {}),
    carga('GET', 'animales'),
    null,
    carga('POST', `animales/${a.id}/pesajes`, { kilos: '350' }, '2999-01-01'),
    { ...carga('POST', `animales/${a.id}/pesajes`, { kilos: '350' }), id: 5 },
    carga('POST', `animales/${b.id}/pesajes`, { kilos: '355' }),
  );
  assert.deepEqual(r.map((x) => x.ok), [false, false, false, false, false, false, false, false, true]);
  assert.match(r[0].error, /Ya hay un animal/);
  assert.match(r[6].error, /adelantada/);
  assert.ok(!(await pedir('animales')).cuerpo.some((x) => x.caravana === '4'));
  // Una rechazada se puede corregir y volver a mandar con el mismo número.
  const x = carga('POST', 'animales/999/problemas', { problema: 'Tratamiento especial' });
  assert.equal((await subir(x))[0].ok, false);
  assert.equal((await subir({ ...x, camino: `animales/${a.id}/problemas` }))[0].ok, true);
});

test('en una carga para varios, cada registro tiene siempre el mismo número', async () => {
  const [a, b] = (await pedir('animales')).cuerpo;
  const s = carga('POST', 'sanidad', { ids: [999, a.id, b.id], tratamiento: 'Baño' });
  assert.equal((await subir(s))[0].ok, true);
  assert.equal((await pedir(`animales/${b.id}`)).cuerpo.sanidad[0].id, s.id + 2);
});

test('la copia para el dispositivo trae todo y avisa si no cambió', async () => {
  const { cuerpo } = await pedir('base');
  const animales = cuerpo.tablas.find(([t]) => t === 'animales');
  assert.equal(animales[2].length, 3);
  assert.deepEqual((await pedir(`base?version=${cuerpo.version}`)).cuerpo, { version: cuerpo.version, igual: true });
  await subir(carga('PUT', `animales/${animales[2][0][0]}`, { origen: 'Feria' }));
  assert.notEqual((await pedir(`base?version=${cuerpo.version}`)).cuerpo.version, cuerpo.version);
  assert.equal((await fetch(`${base}base`)).status, 401);
});

test('el servidor entrega todos los archivos que el dispositivo guarda', async () => {
  const lista = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8').match(/const ARCHIVOS = \[([^\]]+)\]/)[1].match(/'[^']+'/g).map((x) => x.slice(1, -1));
  for (const a of lista) assert.equal((await fetch(new URL(a, base))).status, 200, a);
  for (const f of readdirSync(new URL('../public', import.meta.url)).filter((n) => n.endsWith('.js') && n !== 'sw.js')) assert.ok(lista.includes(`/${f}`), `${f} falta en sw.js`);
});

test('un ternero nacido y destetado sin señal sube con su caravana nueva y su madre', async () => {
  const madre = carga('POST', 'animales', vaca('M50', { tipo: 'Vaquillona' }));
  const cria = carga('POST', 'animales', vaca('M50', { tipo: 'Ternero', sexo: 'Hembra', madre: 'M50' }));
  const destete = carga('POST', 'pases', { ids: [cria.id], etapa: 'Recría', actualizarTipo: true, caravanas: { [cria.id]: { caravana: '5790', color_caravana: 'Violeta' } } });
  assert.deepEqual(await subir(madre, cria, destete), [{ ok: true }, { ok: true }, { ok: true }]);
  const f = (await pedir(`animales/${cria.id}`)).cuerpo;
  assert.deepEqual([f.caravana, f.color_caravana, f.tipo, f.madre.id], ['5790', 'Violeta', 'Vaquillona', madre.id]);
});

test('mover y modificar por grupo sin señal se sube y queda en el historial', async () => {
  const x = carga('POST', 'animales', vaca('G1')), y = carga('POST', 'animales', vaca('G2', { detalles: 'Mansa' }));
  const ids = [x.id, y.id];
  const mover = carga('POST', 'grupo', { ids, cambios: { campo: 'Duraznito', potrero: 'Casa' } });
  assert.deepEqual(await subir(x, y, mover, mover, carga('POST', 'grupo', { ids, cambios: { raza: 'Hereford', detalles: 'Lote 5' } })), Array(5).fill({ ok: true }));
  const f = (await pedir(`animales/${y.id}`)).cuerpo;
  assert.deepEqual([f.campo, f.raza, f.detalles], ['Duraznito', 'Hereford', 'Mansa\nLote 5']);
  const notas = (await pedir('historial')).cuerpo.map((h) => h.que);
  assert.ok(notas.includes('Movió a 2 animales a Duraznito / Casa'));
  assert.ok(notas.includes('Modificó a 2 animales: raza Hereford, detalles Lote 5'));
});
