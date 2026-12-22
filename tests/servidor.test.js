import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirCuentas } from '../cuentas.js';
import { crearServidor } from '../servidor.js';

let carpeta, cuentas, servidor, base;
before(async () => {
  carpeta = mkdtempSync(join(tmpdir(), 'servidor-'));
  cuentas = abrirCuentas(carpeta);
  servidor = crearServidor(cuentas);
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${servidor.address().port}/api/`;
});
after(async () => {
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  cuentas.cerrar();
  rmSync(carpeta, { recursive: true });
});

const clave = 'clave-de-prueba';
const vaca = (caravana) => ({ caravana, color_caravana: 'Amarillo', tipo: 'Vaca', color: 'Negro', raza: 'Bonsmara', campo: 'Montes', potrero: 'Río' });

function cliente() {
  let cookie = '', id = '';
  const pedir = async (camino, metodo = 'GET', dato, tipo = 'application/json', extra = {}) => {
    const r = await fetch(base + camino, { method: metodo, body: dato && JSON.stringify(dato),
      headers: { cookie, 'x-empresa': id, ...(dato && { 'content-type': tipo }), ...extra } });
    const nueva = r.headers.get('set-cookie');
    if (nueva) cookie = nueva.split(';')[0];
    const texto = await r.text();
    let cuerpo = null;
    try { cuerpo = JSON.parse(texto); } catch { /* Excel */ }
    if (cuerpo?.empresa) id = String(cuerpo.empresa.id);
    return { estado: r.status, cuerpo, encabezados: r.headers };
  };
  return Object.assign(pedir, { fingir: (otro) => { id = otro; }, usarCookie: (c) => { cookie = c; }, cookie: () => cookie });
}

test('sin entrar no se ve ni se escribe nada', async () => {
  const c = cliente();
  for (const [camino, metodo, dato] of [['animales'], ['animales/1'], ['stock.xlsx'], ['respaldo'], ['animales', 'POST', vaca('1')]]) {
    assert.equal((await c(camino, metodo, dato)).estado, 401);
  }
});

test('cada empresa ve solo su rodeo, aun con caravanas e ids iguales', async () => {
  const a = cliente(), b = cliente();
  assert.equal((await a('empresas', 'POST', { nombre: 'Estancia Ñandú', clave })).estado, 200);
  assert.equal((await b('empresas', 'POST', { nombre: 'Los Robles', clave })).estado, 200);
  await a('animales', 'POST', vaca('100'));
  await a('animales', 'POST', vaca('101'));
  assert.deepEqual((await b('animales')).cuerpo, []);
  assert.equal((await b('animales/1')).estado, 404);
  // La segunda empresa arranca sin campos y carga los suyos.
  assert.deepEqual((await b('listas')).cuerpo.ubicaciones, {});
  assert.equal((await b('animales', 'POST', vaca('100'))).estado, 400);
  await b('potreros', 'POST', { campo: 'Montes', potrero: 'Río' });
  assert.equal((await b('animales', 'POST', vaca('100'))).estado, 200);
  assert.equal(Object.keys((await a('listas')).cuerpo.ubicaciones).length, 3);
  await b('animales/1', 'DELETE');
  assert.equal((await a('animales')).cuerpo.length, 2);
});

test('entrar: tolera mayúsculas y acentos, rechaza repetidas y claves malas, y salir cierra la sesión', async () => {
  const c = cliente();
  assert.equal((await c('empresas', 'POST', { nombre: 'ESTANCIA NANDU', clave })).estado, 409);
  assert.equal((await c('empresas', 'POST', { nombre: 'Otra', clave: 'corta' })).estado, 400);
  assert.equal((await c('sesion', 'POST', { nombre: 'Estancia Ñandú', clave: 'equivocada' })).estado, 403);
  assert.equal((await c('sesion', 'POST', { nombre: ' estancia nandu ', clave })).estado, 200);
  const vieja = c.cookie();
  assert.equal((await c('animales')).cuerpo.length, 2);
  await c('sesion', 'DELETE');
  c.usarCookie(vieja);
  assert.equal((await c('animales')).estado, 401);
});

test('una pestaña abierta con otra empresa no puede operar', async () => {
  const c = cliente();
  await c('sesion', 'POST', { nombre: 'Los Robles', clave });
  c.fingir('1');
  assert.equal((await c('animales', 'POST', vaca('9'))).estado, 401);
});

test('bloquea tras varios intentos fallidos', async () => {
  const c = cliente();
  await cuentas.crear({ nombre: 'Bloqueada', clave });
  for (let i = 0; i < 5; i++) assert.equal((await c('sesion', 'POST', { nombre: 'Bloqueada', clave: 'x' })).estado, 403);
  assert.equal((await c('sesion', 'POST', { nombre: 'Bloqueada', clave })).estado, 429);
});

test('cambiar la contraseña invalida la anterior', async () => {
  await cuentas.crear({ nombre: 'Cambia', clave });
  await cuentas.cambiarClave('cambia', 'otra-clave-nueva');
  await assert.rejects(cuentas.entrar({ nombre: 'Cambia', clave }), /no son correctas/);
  assert.equal((await cuentas.entrar({ nombre: 'Cambia', clave: 'otra-clave-nueva' })).nombre, 'Cambia');
});

test('descarga el Excel con el nombre de la empresa', async () => {
  const c = cliente();
  await c('sesion', 'POST', { nombre: 'Estancia Ñandú', clave });
  const r = await c('stock.xlsx');
  assert.equal(r.estado, 200);
  assert.match(decodeURIComponent(r.encabezados.get('content-disposition')), /Stock Estancia Ñandú \d{4}-\d\d-\d\d\.xlsx/);
});

test('rechaza pedidos de otros sitios', async () => {
  const c = cliente();
  await c('sesion', 'POST', { nombre: 'Los Robles', clave });
  assert.equal((await c('animales', 'POST', vaca('7'), 'text/plain')).estado, 415);
  const estado = await new Promise((ok, mal) => {
    request(`${base}sesion`, { headers: { Host: 'malo.example' } }, (r) => { r.resume(); ok(r.statusCode); }).on('error', mal).end();
  });
  assert.equal(estado, 403);
});

test('en internet: exige dominio y código de alta, y la cookie viaja solo por HTTPS', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'internet-'));
  const otras = abrirCuentas(dir);
  const s = crearServidor(otras, { internet: { dominio: 'rodeo.example', codigoAlta: 'codigo-de-prueba' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const pedir = (path, host, dato) => new Promise((ok, mal) => {
    const r = request({ host: '127.0.0.1', port: s.address().port, path, method: dato ? 'POST' : 'GET',
      headers: { Host: host, 'Content-Type': 'application/json' } }, (res) => { res.resume(); ok(res); });
    r.on('error', mal).end(dato && JSON.stringify(dato));
  });
  try {
    assert.equal((await pedir('/salud', 'cualquiera')).statusCode, 200);
    assert.equal((await pedir('/', 'localhost')).statusCode, 403);
    assert.equal((await pedir('/', 'rodeo.example')).statusCode, 200);
    const alta = (codigo) => pedir('/api/empresas', 'rodeo.example', { nombre: 'Nueva', clave, codigo });
    assert.equal((await alta(undefined)).statusCode, 403);
    assert.equal((await alta('otro')).statusCode, 403);
    const bien = await alta('codigo-de-prueba');
    assert.equal(bien.statusCode, 200);
    assert.match(bien.headers['set-cookie'][0], /HttpOnly; SameSite=Strict; Path=\/; Secure/);
  } finally {
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
    otras.cerrar();
    rmSync(dir, { recursive: true });
  }
});

test('códigos de clientes: un solo uso, vencen, se anulan y los maneja solo quien tiene el maestro', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'codigos-'));
  const otras = abrirCuentas(dir);
  const maestro = 'codigo-de-prueba';
  const s = crearServidor(otras, { internet: { dominio: 'rodeo.example', codigoAlta: maestro } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const pedir = (path, dato) => new Promise((ok, mal) => {
    request({ host: '127.0.0.1', port: s.address().port, path: `/api/${path}`, method: 'POST',
      headers: { Host: 'rodeo.example', 'Content-Type': 'application/json' } }, async (res) => {
      let texto = '';
      for await (const p of res) texto += p;
      ok([res.statusCode, JSON.parse(texto)]);
    }).on('error', mal).end(JSON.stringify(dato));
  });
  const alta = async (nombre, codigo) => (await pedir('empresas', { nombre, clave, codigo }))[0];
  try {
    for (const path of ['clientes', 'clientes/lista', 'clientes/anular']) {
      assert.equal((await pedir(path, { cliente: 'Ana', id: 1 }))[0], 403);
      assert.equal((await pedir(path, { cliente: 'Ana', id: 1, maestro: 'otro' }))[0], 403);
    }
    // Sin la empresa del dueño no se generan: ocuparían la nube antes de pasar sus datos.
    assert.equal((await pedir('clientes', { maestro, cliente: 'Ana' }))[0], 409);
    assert.equal(await alta('Propia', maestro), 200);

    const [, { codigo }] = await pedir('clientes', { maestro, cliente: ' Ana  Paz ' });
    assert.match(codigo, /^[2-9A-Z]{4}(-[2-9A-Z]{4}){2}$/);
    assert.equal(await alta('Propia', codigo), 409); // un error al crear no gasta el código
    const r = await Promise.all([alta('Campo A', codigo.toLowerCase().replaceAll('-', ' ')), alta('Campo B', codigo)]);
    assert.deepEqual(r.sort(), [200, 403]);
    assert.equal(await alta('Campo C', codigo), 403);

    const [, { codigo: vencido }] = await pedir('clientes', { maestro, cliente: 'Beto' });
    const ahora = Date.now;
    Date.now = () => ahora() + 8 * 86400000;
    try { assert.equal(await alta('Campo D', vencido), 403); } finally { Date.now = ahora; }

    const [, { codigos }] = await pedir('clientes/lista', { maestro });
    assert.deepEqual(codigos.map((c) => [c.cliente, /^Campo [AB]$/.test(c.empresa ?? '')]), [['Beto', false], ['Ana Paz', true]]);
    assert.ok(!JSON.stringify(codigos).includes(vencido));
    assert.equal((await pedir('clientes/anular', { maestro, id: codigos[1].id }))[0], 409); // ya usado

    // Suspender corta las sesiones abiertas y el ingreso; reactivar devuelve todo como estaba.
    const [propia, cliente] = (await pedir('clientes/lista', { maestro }))[1].empresas;
    const suspender = async (id, si, m = maestro) => (await pedir('clientes/suspender', { maestro: m, id, si }))[0];
    const entrar = () => pedir('sesion', { nombre: cliente.nombre, clave });
    const galleta = await new Promise((ok) => {
      request({ host: '127.0.0.1', port: s.address().port, path: '/api/sesion', method: 'POST', headers: { Host: 'rodeo.example', 'Content-Type': 'application/json' } },
        (res) => { res.resume(); ok(res.headers['set-cookie'][0].split(';')[0]); }).end(JSON.stringify({ nombre: cliente.nombre, clave }));
    });
    const ver = () => new Promise((ok) => {
      request({ host: '127.0.0.1', port: s.address().port, path: '/api/animales', headers: { Host: 'rodeo.example', Cookie: galleta, 'X-Empresa': cliente.id } },
        (res) => { res.resume(); ok(res.statusCode); }).end();
    });
    assert.equal(await ver(), 200);
    assert.equal(await suspender(cliente.id, true, 'otro'), 403);
    assert.equal(await suspender(propia.id, true), 409);
    assert.equal(await suspender(999, true), 404);
    assert.equal(await suspender(cliente.id, true), 200);
    assert.equal(await ver(), 401);
    const [estado, { error }] = await entrar();
    assert.equal(estado, 403);
    assert.match(error, /suspendida/);
    assert.match((await pedir('sesion', { nombre: cliente.nombre, clave: 'otra-cosa' }))[1].error, /no son correctas/);
    assert.equal(await suspender(cliente.id, false), 200);
    assert.equal((await entrar())[0], 200);
    assert.equal((await pedir('clientes/anular', { maestro, id: codigos[0].id }))[0], 200);
    assert.equal(await alta('Campo E', vencido), 403);
  } finally {
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
    otras.cerrar();
    rmSync(dir, { recursive: true });
  }
});

test('perfiles: el empleado entra con la contraseña de la empresa y su nombre, solo carga, y todo queda en el historial', async () => {
  const duenio = cliente(), juan = cliente();
  assert.equal((await duenio('empresas', 'POST', { nombre: 'La Esperanza', clave })).estado, 200);
  assert.equal((await duenio('sesion')).cuerpo.empresa.rol, 'general');
  await duenio('potreros', 'POST', { campo: 'Montes', potrero: 'Río' });
  const op = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);
  // Como lo manda la página: cada cambio con su número de carga.
  const cargar = (c, camino, metodo, dato) => c(camino, metodo, dato, 'application/json', { 'x-operacion': String(op()), 'x-dia': new Date().toLocaleDateString('sv-SE') });
  const madre = (await cargar(duenio, 'animales', 'POST', vaca('M1'))).cuerpo;

  assert.equal((await juan('sesion', 'POST', { nombre: 'la esperanza', clave, perfil: 'simple' })).estado, 400); // falta el nombre
  assert.equal((await juan('sesion', 'POST', { nombre: 'la esperanza', clave: 'otra-clave', perfil: 'simple', empleado: 'Juan' })).estado, 403);
  const r = await juan('sesion', 'POST', { nombre: 'la esperanza', clave, perfil: 'simple', empleado: '  Juan   Pérez ' });
  assert.equal(r.estado, 200);
  assert.deepEqual(r.cuerpo.empresa, { id: r.cuerpo.empresa.id, nombre: 'La Esperanza', rol: 'simple', usuario: { nombre: 'Juan Pérez' } });
  assert.deepEqual((await juan('sesion')).cuerpo.empresa, r.cuerpo.empresa);

  // Puede ver y cargar...
  assert.equal((await juan(`animales/${madre.id}`)).estado, 200);
  const nuevo = await cargar(juan, 'animales', 'POST', vaca('E1'));
  assert.equal(nuevo.estado, 200);
  assert.equal((await cargar(juan, `animales/${madre.id}/pesajes`, 'POST', { kilos: 420, fecha: '2026-12-01' })).estado, 200);
  assert.equal((await cargar(juan, 'sanidad', 'POST', { ids: [madre.id, nuevo.cuerpo.id], tratamiento: 'Vacuna', producto: 'Aftosa', fecha: '2026-12-01' })).estado, 200);
  // ...pero no cambiar ni borrar nada, ni ver números del negocio ni el historial.
  for (const [camino, metodo, dato] of [[`animales/${madre.id}`, 'PUT', { raza: 'Criolla' }], [`animales/${madre.id}`, 'DELETE'],
    [`animales/${madre.id}/baja`, 'POST', { motivo: 'Muerte', fecha: '2026-12-01' }], ['pases', 'POST', { ids: [madre.id], etapa: 'Recría' }],
    ['potreros', 'POST', { campo: 'Otro', potrero: 'Uno' }], ['stock.xlsx'], ['calculadora'], ['historial']]) {
    assert.equal((await juan(camino, metodo, dato)).estado, 403, `${metodo ?? 'GET'} ${camino}`);
  }
  // Lo cargado sin señal pasa por el mismo control, y lleva quién lo cargó; un empleado no puede figurar como dueño.
  const hace = Date.now() - 3 * 3600_000;
  const { cuerpo: { resultados } } = await juan('operaciones', 'POST', { operaciones: [
    { id: hace * 1000 + 1, dia: '2026-12-01', metodo: 'POST', camino: `animales/${madre.id}/problemas`, dato: { problema: 'Tratamiento especial', detalle: 'Renguera', fecha: '2026-12-01' }, quien: { nombre: 'Pedro', perfil: 'simple' } },
    { id: hace * 1000 + 2, dia: '2026-12-01', metodo: 'DELETE', camino: `animales/${nuevo.cuerpo.id}` },
    { id: hace * 1000 + 3, dia: '2026-12-01', metodo: 'POST', camino: 'eventos', dato: { ids: [madre.id], tipo: 'Tacto', fecha: '2026-12-01', resultado: 'Vacía' }, quien: { nombre: 'Jefe', perfil: 'general' } }] });
  assert.deepEqual(resultados.map((x) => x.ok), [true, false, true], JSON.stringify(resultados));
  assert.match(resultados[1].error, /simplificado/);

  // El dueño ve el historial: quién, qué, sobre qué animal y cuándo.
  await cargar(duenio, `animales/${madre.id}`, 'PUT', { campo: 'Montes', potrero: 'Río', raza: 'Criolla' });
  const historial = (await duenio('historial')).cuerpo;
  assert.deepEqual(historial.map((h) => [h.quien, h.perfil, h.que, h.caravanas]), [
    ['General', 'general', 'Editó: raza', 'M1 (Amarillo)'],
    ['Juan Pérez', 'simple', 'Sanidad: Vacuna Aftosa a 2 animales', 'M1 (Amarillo), E1 (Amarillo)'],
    ['Juan Pérez', 'simple', 'Pesó: 420 kg', 'M1 (Amarillo)'],
    ['Juan Pérez', 'simple', 'Cargó una vaca', 'E1'],
    ['General', 'general', 'Cargó una vaca', 'M1'],
    ['Juan Pérez', 'simple', 'Tacto: Vacía', 'M1 (Amarillo)'],
    ['Pedro', 'simple', 'Anotó un problema: Tratamiento especial', 'M1 (Amarillo)'],
    ['General', 'general', 'Agregó el potrero Montes / Río', ''],
  ].filter(([, , que]) => que !== 'Agregó el potrero Montes / Río')); // el potrero se cargó sin número de carga
  const deTres = historial.find((h) => h.que === 'Tacto: Vacía');
  assert.ok(Math.abs(deTres.cuando - hace) < 5, 'la hora es la del momento de la carga, no la de la subida');
  assert.deepEqual((await duenio(`animales/${madre.id}`)).cuerpo.historial.map((h) => h.que).slice(0, 2), ['Editó: raza', 'Pesó: 420 kg']);
});

test('quien administra entra al campo de un cliente con el código maestro', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'admin-'));
  const otras = abrirCuentas(dir);
  const maestro = 'codigo-de-prueba';
  const s = crearServidor(otras, { internet: { dominio: 'rodeo.example', codigoAlta: maestro } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const pedir = (path, dato, metodo = 'POST', cookie = '') => new Promise((ok, mal) => {
    request({ host: '127.0.0.1', port: s.address().port, path: `/api/${path}`, method: metodo,
      headers: { Host: 'rodeo.example', 'Content-Type': 'application/json', Cookie: cookie } }, async (res) => {
      let texto = '';
      for await (const p of res) texto += p;
      ok({ estado: res.statusCode, cuerpo: JSON.parse(texto || 'null'), cookie: res.headers['set-cookie']?.[0].split(';')[0] });
    }).on('error', mal).end(dato && JSON.stringify(dato));
  });
  try {
    await pedir('empresas', { nombre: 'Propia', clave, codigo: maestro });
    const { cuerpo: { codigo } } = await pedir('clientes', { maestro, cliente: 'Ana' });
    const { cuerpo: { empresa: cliente } } = await pedir('empresas', { nombre: 'Campo de Ana', clave, codigo });
    assert.equal((await pedir('clientes/entrar', { maestro: 'otro', id: cliente.id })).estado, 403);
    const r = await pedir('clientes/entrar', { maestro, id: cliente.id });
    assert.equal(r.estado, 200);
    assert.deepEqual(r.cuerpo.empresa, { id: cliente.id, nombre: 'Campo de Ana', rol: 'general', admin: true });
    assert.deepEqual((await pedir('sesion', null, 'GET', r.cookie)).cuerpo.empresa, r.cuerpo.empresa);
    assert.equal((await pedir('clientes/entrar', { maestro, id: 999 })).estado, 404);
  } finally {
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
    otras.cerrar();
    rmSync(dir, { recursive: true });
  }
});
