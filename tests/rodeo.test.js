import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirRodeo, hoy } from '../datos.js';
import { crearServidor } from '../servidor.js';

let carpeta, rodeo;
beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'rodeo-'));
  rodeo = abrirRodeo(carpeta);
});
afterEach(() => {
  rodeo.cerrar();
  rmSync(carpeta, { recursive: true });
});

const vaca = (caravana, extra = {}) => ({
  caravana, tipo: 'Vaca', color: 'Negro', raza: 'Bonsmara', campo: 'Montes', potrero: 'Río', ...extra,
});

test('la caravana es única, sin importar espacios ni mayúsculas', () => {
  assert.equal(rodeo.crear(vaca(' ab 12 ')).caravana, 'AB12');
  assert.throws(() => rodeo.crear(vaca('AB12')), /Ya hay un animal/);
  assert.equal(rodeo.crear(vaca('0012')).caravana, '0012');
});

test('solo acepta opciones de las listas y potreros del campo elegido', () => {
  assert.throws(() => rodeo.crear(vaca('1', { raza: 'Hereford' })), /no es una opción/);
  assert.throws(() => rodeo.crear(vaca('1', { potrero: 'Casa' })), /no es una opción/);
  assert.throws(() => rodeo.crear(vaca('1', { color: '' })), /Falta elegir el color/);
  assert.equal(rodeo.listar().length, 0);
});

test('el ternero necesita sexo y queda vinculado con la madre en ambas fichas', () => {
  const madre = rodeo.crear(vaca('100'));
  assert.throws(() => rodeo.crear(vaca('101', { tipo: 'Ternero', madre: '100' })), /Falta elegir el sexo/);
  const hijo = rodeo.crear(vaca('101', { tipo: 'Ternero', sexo: 'Macho', madre: '100' }));
  assert.equal(hijo.madre.caravana, '100');
  assert.deepEqual(rodeo.ficha(madre.id).hijos.map((h) => h.caravana), ['101']);
});

test('la madre tiene que existir y ser vaca', () => {
  rodeo.crear(vaca('1', { tipo: 'Vaquillona' }));
  const ternero = (madre) => vaca('2', { tipo: 'Ternero', sexo: 'Hembra', madre });
  assert.throws(() => rodeo.crear(ternero('999')), /No hay ningún animal/);
  assert.throws(() => rodeo.crear(ternero('1')), /cambiale primero el tipo a Vaca/);
});

test('cambiar tipo o mover conserva el resto de los datos y el vínculo', () => {
  const madre = rodeo.crear(vaca('1'));
  const t = rodeo.crear(vaca('2', { tipo: 'Ternero', sexo: 'Hembra', madre: '1', origen: 'Propio' }));
  const movida = rodeo.editar(t.id, { campo: 'Duraznito', potrero: 'Casa' });
  assert.deepEqual([movida.campo, movida.potrero, movida.origen], ['Duraznito', 'Casa', 'Propio']);
  const crecida = rodeo.editar(t.id, { tipo: 'Vaquillona' });
  assert.equal(crecida.madre.id, madre.id);
  assert.throws(() => rodeo.editar(t.id, { campo: 'Montes' }), /no es una opción/);
  assert.throws(() => rodeo.editar(madre.id, { tipo: 'Toro' }), /tiene hijos/);
});

test('un ternero macho no puede pasar a vaquillona', () => {
  const t = rodeo.crear(vaca('1', { tipo: 'Ternero', sexo: 'Macho' }));
  assert.throws(() => rodeo.editar(t.id, { tipo: 'Vaquillona' }), /no puede pasar/);
  assert.equal(rodeo.editar(t.id, { tipo: 'Toro' }).sexo, 'Macho');
});

test('problemas: varios a la vez, sin duplicar, y el resuelto queda en la historia', () => {
  const a = rodeo.crear(vaca('1'));
  rodeo.registrarProblema(a.id, { problema: 'Tratamiento especial' });
  const f = rodeo.registrarProblema(a.id, { problema: 'Pérdida de preñez', fecha: '2025-03-01' });
  assert.equal(rodeo.listar()[0].problemas.length, 2);
  assert.throws(() => rodeo.registrarProblema(a.id, { problema: 'Pérdida de preñez' }), /ya está en seguimiento/);
  const r = rodeo.resolverProblema(f.problemas.find((p) => p.problema === 'Pérdida de preñez').id);
  assert.equal(r.problemas.find((p) => p.problema === 'Pérdida de preñez').resuelto, hoy());
  assert.deepEqual(rodeo.listar()[0].problemas, ['Tratamiento especial']);
});

test('rechaza fechas inválidas o futuras', () => {
  assert.throws(() => rodeo.crear(vaca('1', { fecha_compra: '2025-02-30' })), /no es válida/);
  assert.throws(() => rodeo.crear(vaca('1', { fecha_compra: '2999-01-01' })), /futura/);
});

test('eliminar la madre conserva al hijo', () => {
  const m = rodeo.crear(vaca('1'));
  const t = rodeo.crear(vaca('2', { tipo: 'Ternero', sexo: 'Macho', madre: '1' }));
  rodeo.registrarProblema(m.id, { problema: 'Tratamiento especial' });
  rodeo.eliminar(m.id);
  assert.equal(rodeo.ficha(t.id).madre, null);
  assert.throws(() => rodeo.ficha(m.id), /no existe/);
});

test('los datos sobreviven al reinicio y el respaldo se puede abrir', () => {
  assert.equal(rodeo.respaldar(), false);
  rodeo.crear(vaca('77'));
  assert.equal(rodeo.respaldar(), true);
  assert.equal(rodeo.respaldar(), false);
  assert.ok(existsSync(join(carpeta, 'respaldos', `ganado-${hoy()}.db`)));
  rodeo.cerrar();
  rodeo = abrirRodeo(carpeta);
  assert.equal(rodeo.listar()[0].caravana, '77');
});

test('API: guarda, informa errores y rechaza pedidos de otros sitios', async () => {
  const servidor = crearServidor(rodeo);
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const { port } = servidor.address();
  const url = `http://127.0.0.1:${port}/api/animales`;
  const enviar = (tipo) => fetch(url, { method: 'POST', headers: { 'Content-Type': tipo }, body: JSON.stringify(vaca('1')) });
  try {
    assert.equal((await enviar('text/plain')).status, 415);
    assert.equal((await enviar('application/json')).status, 200);
    const repetido = await enviar('application/json');
    assert.equal(repetido.status, 409);
    assert.match((await repetido.json()).error, /Ya hay un animal/);
    const otroHost = await new Promise((ok, mal) => {
      request({ host: '127.0.0.1', port, path: '/api/animales', headers: { Host: 'malo.example' } },
        (r) => { r.resume(); ok(r.statusCode); }).on('error', mal).end();
    });
    assert.equal(otroHost, 403);
  } finally {
    servidor.closeAllConnections();
    await new Promise((ok) => servidor.close(ok));
  }
});
