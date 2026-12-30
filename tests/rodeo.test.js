import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { abrirRodeo, hoy, UBICACIONES_INICIALES } from '../datos.js';

let carpeta, rodeo;
beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'rodeo-'));
  rodeo = abrirRodeo(carpeta);
  for (const [campo, ps] of Object.entries(UBICACIONES_INICIALES)) for (const potrero of ps) rodeo.agregarPotrero({ campo, potrero });
});
afterEach(() => {
  rodeo.cerrar();
  rmSync(carpeta, { recursive: true });
});

const vaca = (caravana, extra = {}) => ({
  caravana, color_caravana: 'Amarillo', tipo: 'Vaca', color: 'Negro', raza: 'Bonsmara', campo: 'Montes', potrero: 'Río', ...extra,
});

test('la caravana es única, sin importar espacios ni mayúsculas', () => {
  assert.equal(rodeo.crear(vaca(' ab 12 ')).caravana, 'AB12');
  assert.throws(() => rodeo.crear(vaca('AB12')), /Ya hay un animal/);
  assert.equal(rodeo.crear(vaca('0012')).caravana, '0012');
});

test('solo acepta opciones de las listas y potreros del campo elegido', () => {
  assert.throws(() => rodeo.crear(vaca('1', { raza: 'Holando' })), /no es una opción/);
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

test('la madre tiene que existir y ser hembra adulta', () => {
  rodeo.crear(vaca('1', { tipo: 'Novillo' }));
  const ternero = (madre) => vaca('2', { tipo: 'Ternero', sexo: 'Hembra', madre });
  assert.throws(() => rodeo.crear(ternero('999')), /No hay ningún animal/);
  assert.throws(() => rodeo.crear(ternero('1')), /tiene que ser una vaca o una vaquillona/);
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
  rodeo.crear(vaca('77'));
  assert.equal(rodeo.respaldar(), true);
  assert.equal(rodeo.respaldar(), false);
  assert.ok(existsSync(join(carpeta, 'respaldos', `ganado-${hoy()}.db`)));
  rodeo.cerrar();
  rodeo = abrirRodeo(carpeta);
  assert.equal(rodeo.listar()[0].caravana, '77');
});

test('potreros: no se repiten y no se quitan con animales adentro', () => {
  assert.throws(() => rodeo.agregarPotrero({ campo: 'montes', potrero: 'rio' }), /ya está en Montes/);
  assert.deepEqual(rodeo.agregarPotrero({ campo: 'MONTES', potrero: 'Loma' }).Montes, ['U', 'Medio', 'Río', 'Loma']);
  const a = rodeo.crear(vaca('1', { potrero: 'Loma' }));
  assert.throws(() => rodeo.quitarPotrero({ campo: 'Montes', potrero: 'Loma' }), /Hay 1 animal/);
  rodeo.editar(a.id, { potrero: 'U' });
  assert.ok(!rodeo.quitarPotrero({ campo: 'Montes', potrero: 'Loma' }).Montes.includes('Loma'));
});

test('la caravana lleva color', () => {
  assert.throws(() => rodeo.crear(vaca('1', { color_caravana: '' })), /color de la caravana/);
  assert.equal(rodeo.crear(vaca('1', { color_caravana: 'Azul' })).color_caravana, 'Azul');
});

test('solo el tratamiento especial guarda detalle', () => {
  const a = rodeo.crear(vaca('1'));
  rodeo.registrarProblema(a.id, { problema: 'Tratamiento especial', detalle: ' Antibiótico, 5 días ' });
  rodeo.registrarProblema(a.id, { problema: 'Pérdida de preñez', detalle: 'x' });
  assert.equal(rodeo.listar()[0].problemasTexto, 'Tratamiento especial: Antibiótico, 5 días, Pérdida de preñez');
});

test('ternero con padre, nacimiento y peso, todos opcionales', () => {
  const toro = rodeo.crear(vaca('T1', { tipo: 'Toro' }));
  rodeo.crear(vaca('V1'));
  const ternero = (c, extra) => vaca(c, { tipo: 'Ternero', sexo: 'Macho', ...extra });
  const t = rodeo.crear(ternero('1', { padre: 't1', madre: 'V1', fecha_nacimiento: '2026-01-05', peso_nacer: '34,5' }));
  assert.deepEqual([t.padre.caravana, t.madre.caravana, t.fecha_nacimiento, t.peso_nacer], ['T1', 'V1', '2026-01-05', 34.5]);
  assert.equal(rodeo.crear(ternero('2')).padre, null);
  assert.throws(() => rodeo.crear(ternero('3', { padre: 'V1' })), /tiene que estar cargado como Toro/);
  assert.throws(() => rodeo.crear(ternero('3', { peso_nacer: '340' })), /entre 5 y 100/);
  assert.equal(rodeo.ficha(toro.id).hijos.length, 1);
  assert.throws(() => rodeo.editar(toro.id, { tipo: 'Vaca' }), /tiene hijos/);
  assert.equal(rodeo.editar(t.id, { tipo: 'Toro' }).peso_nacer, 34.5);
});

test('bajas: salen del stock con motivo, conservan la ficha y se pueden deshacer', () => {
  const a = rodeo.crear(vaca('1', { fecha_compra: '2026-02-01' }));
  const b = rodeo.crear(vaca('2'));
  const hijo = rodeo.crear(vaca('3', { tipo: 'Ternero', sexo: 'Hembra', madre: '1' }));
  assert.throws(() => rodeo.darDeBaja(a.id, { fecha: hoy() }), /Falta elegir el motivo/);
  assert.throws(() => rodeo.darDeBaja(a.id, { motivo: 'Venta', fecha: hoy() }), /peso de venta/);
  assert.throws(() => rodeo.darDeBaja(a.id, { motivo: 'Muerte', fecha: '2026-01-01' }), /anterior a la compra/);
  assert.equal(rodeo.darDeBaja(a.id, { motivo: 'Venta', fecha: '2026-03-01', kilos: '412.5' }).baja_kilos, 412.5);
  assert.equal(rodeo.darDeBaja(b.id, { motivo: 'Muerte', fecha: '2026-03-02', kilos: 300 }).baja_kilos, null);
  assert.deepEqual(rodeo.listar().map((x) => x.caravana), ['3']);
  assert.deepEqual(rodeo.listar({ deBaja: true }).map((x) => x.baja_motivo), ['Venta', 'Muerte']);
  assert.equal(rodeo.ficha(hijo.id).madre.caravana, '1');
  assert.throws(() => rodeo.editar(a.id, { potrero: 'U' }), /dada de baja/);
  assert.throws(() => rodeo.eliminar(a.id), /dada de baja/);
  assert.throws(() => rodeo.crear(vaca('1')), /dado de baja por venta/);
  rodeo.editar(hijo.id, { potrero: 'U' });
  rodeo.quitarPotrero({ campo: 'Montes', potrero: 'Río' });
  assert.throws(() => rodeo.deshacerBaja(a.id), /ya no existe/);
  rodeo.agregarPotrero({ campo: 'Montes', potrero: 'Río' });
  assert.equal(rodeo.deshacerBaja(a.id).baja_motivo, null);
  assert.equal(rodeo.listar().length, 2);
});

test('una base anterior se actualiza sin perder datos y deja una copia previa', () => {
  const dir = join(carpeta, 'vieja');
  mkdirSync(dir);
  const db = new DatabaseSync(join(dir, 'ganado.db'));
  db.exec(`CREATE TABLE animales (id INTEGER PRIMARY KEY, caravana TEXT NOT NULL UNIQUE, tipo TEXT NOT NULL, sexo TEXT NOT NULL,
      color TEXT NOT NULL, raza TEXT NOT NULL, campo TEXT NOT NULL, potrero TEXT NOT NULL, origen TEXT NOT NULL DEFAULT '',
      fecha_compra TEXT, madre_id INTEGER REFERENCES animales(id) ON DELETE SET NULL);
    CREATE TABLE problemas (id INTEGER PRIMARY KEY, animal_id INTEGER NOT NULL REFERENCES animales(id) ON DELETE CASCADE,
      problema TEXT NOT NULL, fecha TEXT NOT NULL, resuelto TEXT);
    INSERT INTO animales VALUES (1, '50', 'Vaca', 'Hembra', 'Negro', 'Criolla', 'Montes', 'Río', 'Remate', NULL, NULL);
    INSERT INTO animales VALUES (2, '51', 'Ternero', 'Macho', 'Negro', 'Criolla', 'Montes', 'Río', '', NULL, 1);
    INSERT INTO problemas VALUES (1, 1, 'Tratamiento especial', '2026-01-01', NULL);`);
  db.close();
  const viejo = abrirRodeo(dir);
  try {
    viejo.agregarPotrero({ campo: 'Montes', potrero: 'U' });
    assert.equal(viejo.ficha(1).origen, 'Remate');
    assert.equal(viejo.ficha(1).problemas[0].detalle, '');
    assert.equal(viejo.editar(1, { potrero: 'U' }).color_caravana, null);
    assert.equal(readdirSync(join(dir, 'respaldos')).filter((n) => n.startsWith('antes-de-actualizar')).length, 1);
    assert.equal(viejo.ficha(2).madre.caravana, '50');
    // Con la ficha vieja sin color no se puede repetir el número; una vez cargado, sí.
    assert.throws(() => viejo.crear(vaca('50', { potrero: 'U' })), /Cargale primero el color/);
    viejo.editar(1, { color_caravana: 'Rojo' });
    viejo.crear(vaca('50', { potrero: 'U' }));
    assert.equal(viejo.listar().length, 3);
  } finally { viejo.cerrar(); }
});

test('el mismo número con otro color es otro animal, también como madre', () => {
  const roja = rodeo.crear(vaca('9', { color_caravana: 'Rojo' }));
  const azul = rodeo.crear(vaca('9', { color_caravana: 'Azul' }));
  assert.throws(() => rodeo.crear(vaca('9', { color_caravana: 'Rojo' })), /9 \(Rojo\)/);
  assert.throws(() => rodeo.editar(azul.id, { color_caravana: 'Rojo' }), /Ya hay un animal/);
  const ternero = (c, madre) => vaca(c, { tipo: 'Ternero', sexo: 'Hembra', madre });
  assert.throws(() => rodeo.crear(ternero('10', '9')), /más de un animal/);
  assert.equal(rodeo.crear(ternero('10', '9 (azul)')).madre.id, azul.id);
  assert.throws(() => rodeo.crear(ternero('11', '9 (Verde)')), /No hay ningún animal/);
  // Si una sola puede ser madre, no hay duda.
  rodeo.editar(roja.id, { tipo: 'Novillo' });
  assert.equal(rodeo.crear(ternero('12', '9')).madre.id, azul.id);
  assert.equal(rodeo.listar().find((a) => a.caravana === '12').madre, '9 (Azul)');
});

const haceDias = (n) => {
  const d = new Date(`${hoy()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

test('sistemas: un pase conserva la ficha, queda en la historia y actualiza la categoría', () => {
  rodeo.crear(vaca('M'));
  const macho = rodeo.crear(vaca('1', { tipo: 'Ternero', sexo: 'Macho', madre: 'M' }));
  const hembra = rodeo.crear(vaca('2', { tipo: 'Ternero', sexo: 'Hembra' }));
  assert.equal(macho.etapa, 'Reproducción');
  assert.deepEqual(rodeo.pasar({ ids: [macho.id, hembra.id, macho.id], etapa: 'Recría', actualizarTipo: true }), { pasados: 2 });
  assert.deepEqual([rodeo.ficha(macho.id).tipo, rodeo.ficha(hembra.id).tipo], ['Novillito', 'Vaquillona']);
  assert.deepEqual(rodeo.pasar({ ids: [macho.id], etapa: 'Recría' }), { pasados: 0 });
  rodeo.editar(macho.id, { tipo: 'Novillo', etapa: 'Reproducción' });
  rodeo.pasar({ ids: [macho.id], etapa: 'Engorde' });
  const f = rodeo.ficha(macho.id);
  assert.deepEqual(f.pases.map((p) => `${p.de}>${p.a}`), ['Reproducción>Recría', 'Recría>Engorde']);
  assert.deepEqual([f.etapa, f.tipo, f.sexo, f.madre.caravana], ['Engorde', 'Novillo', 'Macho', 'M']);
});

test('un pase de varios es todo o nada', () => {
  const a = rodeo.crear(vaca('1'));
  const b = rodeo.crear(vaca('2'));
  rodeo.darDeBaja(b.id, { motivo: 'Muerte', fecha: hoy() });
  assert.throws(() => rodeo.pasar({ ids: [a.id, b.id], etapa: 'Engorde' }), /dada de baja/);
  assert.equal(rodeo.ficha(a.id).etapa, 'Reproducción');
  assert.throws(() => rodeo.pasar({ ids: [], etapa: 'Engorde' }), /al menos un animal/);
});

test('pesajes: ganancia diaria y proyección a la meta', () => {
  const a = rodeo.crear(vaca('1', { tipo: 'Novillo', etapa: 'Engorde' }));
  assert.equal(a.peso, null);
  rodeo.fijarMeta({ etapa: 'Engorde', kilos: 420 });
  rodeo.pesar(a.id, { kilos: 370, fecha: haceDias(30) });
  assert.equal(rodeo.ficha(a.id).ganancia, null);
  const f = rodeo.pesar(a.id, { kilos: 400, fecha: hoy() });
  assert.deepEqual([f.peso, f.ganancia, f.listo, f.fecha_meta], [400, 1, false, haceDias(-20)]);
  // Corregir el pesaje del día no agrega otro.
  const c = rodeo.pesar(a.id, { kilos: 430, fecha: hoy() });
  assert.deepEqual([c.pesajes.length, c.listo, c.fecha_meta], [2, true, null]);
  const q = rodeo.quitarPesaje(c.pesajes[1].id);
  assert.equal(q.peso, 370);
  // Si baja de peso no hay fecha estimada.
  assert.equal(rodeo.pesar(a.id, { kilos: 360 }).fecha_meta, null);
  assert.equal(rodeo.listar()[0].peso, 360);
  assert.deepEqual(rodeo.fijarMeta({ etapa: 'Engorde', kilos: '' }), {});
  assert.throws(() => rodeo.fijarMeta({ etapa: 'Reproducción', kilos: 100 }), /no es una opción/);
});

test('el peso al nacer es el punto de partida del primer pesaje', () => {
  const t = rodeo.crear(vaca('1', { tipo: 'Ternero', sexo: 'Macho', fecha_nacimiento: haceDias(100), peso_nacer: 35 }));
  assert.equal(rodeo.pesar(t.id, { kilos: 125 }).ganancia, 0.9);
  assert.throws(() => rodeo.pesar(t.id, { kilos: 50, fecha: haceDias(120) }), /anterior al nacimiento/);
});

test('un alta con kilos inválidos no deja el animal cargado', () => {
  assert.throws(() => rodeo.crear(vaca('1', { etapa: 'Recría', kilos: 9000 })), /entre 5 y 2000/);
  assert.equal(rodeo.listar().length, 0);
  assert.equal(rodeo.crear(vaca('1', { etapa: 'Recría', kilos: '180' })).peso, 180);
});

const evento = (a, tipo, dias, extra = {}) => rodeo.registrarEvento({ ids: [a.id], tipo, fecha: haceDias(dias), ...extra });

test('estado reproductivo: servicio, tacto, parto y cría, con fecha probable', () => {
  rodeo.crear(vaca('T1', { tipo: 'Toro' }));
  const v = rodeo.crear(vaca('1', { tipo: 'Vaquillona' }));
  assert.equal(v.estado, 'Sin datos');
  evento(v, 'Servicio', 280, { metodo: 'Inseminación', toro: 'T1' });
  assert.equal(rodeo.ficha(v.id).estado, 'Servida');
  evento(v, 'Tacto', 200, { resultado: 'Preñada' });
  let f = rodeo.ficha(v.id);
  assert.deepEqual([f.estado, f.parto_fecha, f.parto_desde], ['Preñada', haceDias(280 - 283), false]);
  // Los meses que dice el tacto mandan sobre la fecha de servicio.
  evento(v, 'Tacto', 200, { resultado: 'Preñada', meses: '3' });
  assert.equal(rodeo.ficha(v.id).parto_fecha, haceDias(200 - (283 - 91)));
  assert.throws(() => evento(v, 'Servicio', 100, { metodo: 'Toro' }), /figura preñada/);
  evento(v, 'Parto', 2, { resultado: 'Cría viva' });
  f = rodeo.ficha(v.id);
  assert.deepEqual([f.estado, f.tipo, f.parto_fecha, f.con_cria], ['Parida', 'Vaquillona', null, false]);
  assert.equal(f.eventos.at(-1).padre, 'T1 (Amarillo)');
  // La cría se suma al parto ya registrado, no crea otro.
  const c = rodeo.crear(vaca('2', { tipo: 'Ternero', sexo: 'Hembra', madre: '1', fecha_nacimiento: haceDias(1) }));
  f = rodeo.ficha(v.id);
  assert.deepEqual([f.eventos.filter((e) => e.tipo === 'Parto').length, f.eventos.at(-1).crias[0].caravana, f.con_cria], [1, '2', true]);
  assert.throws(() => evento(v, 'Parto', 30, { resultado: 'Cría viva' }), /ya tiene un parto/);
  rodeo.pasar({ ids: [c.id], etapa: 'Recría' });
  assert.equal(rodeo.listar().find((a) => a.id === v.id).con_cria, false);
});

test('el nacimiento de un ternero y la pérdida de preñez cuentan sin cargarlos dos veces', () => {
  const v = rodeo.crear(vaca('1'));
  rodeo.crear(vaca('2', { tipo: 'Ternero', sexo: 'Macho', madre: '1', fecha_nacimiento: haceDias(300) }));
  assert.equal(rodeo.ficha(v.id).estado, 'Parida');
  evento(v, 'Servicio', 200, { metodo: 'Toro' });
  evento(v, 'Tacto', 100, { resultado: 'Preñada' });
  assert.equal(rodeo.ficha(v.id).parto_desde, true);
  rodeo.registrarProblema(v.id, { problema: 'Pérdida de preñez', fecha: haceDias(10) });
  assert.equal(rodeo.listar().find((a) => a.id === v.id).estado, 'Vacía');
});

test('lo cargado el mismo día queda en un orden posible', () => {
  const v = rodeo.crear(vaca('1'));
  evento(v, 'Servicio', 0, { metodo: 'Toro' });
  evento(v, 'Tacto', 0, { resultado: 'Preñada' });
  assert.equal(rodeo.ficha(v.id).estado, 'Preñada');
  evento(v, 'Parto', 0, { resultado: 'Cría viva' });
  assert.equal(rodeo.ficha(v.id).estado, 'Parida');
});

test('un servicio a varios saltea los que no corresponden; uno solo explica el error', () => {
  const a = rodeo.crear(vaca('1'));
  const b = rodeo.crear(vaca('2'));
  const toro = rodeo.crear(vaca('T', { tipo: 'Toro' }));
  evento(b, 'Tacto', 5, { resultado: 'Preñada' });
  const r = rodeo.registrarEvento({ ids: [a.id, b.id, toro.id], tipo: 'Servicio', metodo: 'Toro', toro: 'T' });
  assert.deepEqual([r.registrados, r.salteados.length], [1, 2]);
  assert.throws(() => evento(toro, 'Tacto', 0, { resultado: 'Vacía' }), /figura como Toro/);
  assert.throws(() => evento(a, 'Tacto', 0, {}), /Falta elegir el resultado/);
  assert.throws(() => evento(a, 'Tacto', 0, { resultado: 'Preñada', meses: 12 }), /entre 1 y 9/);
  assert.equal(toro.estado, 'Sin revisar');
  evento(toro, 'Revisación', 0, { resultado: 'No apto' });
  assert.equal(rodeo.ficha(toro.id).estado, 'No apto');
  const e = rodeo.ficha(a.id).eventos[0];
  assert.equal(rodeo.quitarEvento(e.id).estado, 'Sin datos');
  // Borrar el toro no borra la historia de la vaca.
  evento(a, 'Servicio', 0, { metodo: 'Toro', toro: 'T' });
  rodeo.eliminar(toro.id);
  assert.deepEqual([rodeo.ficha(a.id).estado, rodeo.ficha(a.id).eventos[0].toro], ['Servida', null]);
});

test('sanidad: para varios, con próxima fecha y sin duplicar productos', () => {
  const a = rodeo.crear(vaca('1'));
  const b = rodeo.crear(vaca('2', { tipo: 'Ternero', sexo: 'Macho', fecha_nacimiento: haceDias(5) }));
  const aplicar = (ids, tratamiento, dias, extra = {}) => rodeo.registrarSanidad({ ids, tratamiento, fecha: haceDias(dias), ...extra });
  const r = aplicar([a.id, b.id], 'Vacuna', 30, { producto: 'Aftosa', dosis: '2 ml', proxima: haceDias(-10) });
  assert.deepEqual([r.registrados, r.salteados.length], [1, 1]);
  assert.match(r.salteados[0], /no había nacido/);
  assert.deepEqual(rodeo.listar()[0].pendientes, [{ tratamiento: 'Vacuna', producto: 'Aftosa', proxima: haceDias(-10) }]);
  // Otra vacuna no borra la pendiente; repetir la misma, sin próxima fecha, sí.
  aplicar([a.id], 'Vacuna', 3, { producto: 'Brucelosis' });
  assert.equal(rodeo.ficha(a.id).pendientes.length, 1);
  aplicar([a.id], 'Vacuna', 1, { producto: ' AFTOSA ' });
  assert.deepEqual(rodeo.ficha(a.id).pendientes, []);
  assert.deepEqual(rodeo.productos(), ['Aftosa', 'Brucelosis']);
  // Un antiparasitario distinto reemplaza al anterior.
  aplicar([a.id], 'Antiparasitario', 60, { producto: 'Uno', proxima: haceDias(5) });
  aplicar([a.id], 'Antiparasitario', 2, { producto: 'Otro', proxima: haceDias(-60) });
  const f = rodeo.ficha(a.id);
  assert.deepEqual(f.pendientes.map((p) => p.producto), ['Otro']);
  assert.equal(rodeo.quitarSanidad(f.sanidad.find((s) => s.producto === 'Otro').id).pendientes[0].producto, 'Uno');
  // Un registro atrasado no pisa al más nuevo.
  aplicar([a.id], 'Baño', 1);
  aplicar([a.id], 'Baño', 40, { proxima: haceDias(10) });
  assert.ok(!rodeo.ficha(a.id).pendientes.some((p) => p.tratamiento === 'Baño'));
  assert.throws(() => aplicar([a.id], 'Vacuna', 0), /qué vacuna/);
  assert.throws(() => aplicar([a.id], 'Baño', 0, { proxima: hoy() }), /posterior/);
  assert.throws(() => aplicar([a.id], 'Baño', -1), /futura/);
  assert.throws(() => aplicar([], 'Baño', 0), /al menos un animal/);
});

test('calculadora: guarda solo lo que cambia la empresa', () => {
  assert.deepEqual(rodeo.ajustes(), {});
  rodeo.ajustar({ clave: 'maiz', valor: 225100 });
  rodeo.ajustar({ clave: 'provincia', valor: 'Santa Fe' });
  assert.deepEqual(rodeo.ajustes(), { maiz: 225100, provincia: 'Santa Fe' });
  assert.deepEqual(rodeo.ajustar({ clave: 'maiz', valor: null }), { provincia: 'Santa Fe' });
  assert.throws(() => rodeo.ajustar({ clave: 'pesoVenta', valor: 5 }), /entre 100 y 900/);
  assert.throws(() => rodeo.ajustar({ clave: 'toString', valor: 5 }), /no es de la calculadora/);
});

test('el ternero al pie puede llevar la caravana de su madre, y solo él', () => {
  const madre = rodeo.crear(vaca('A10', { color_caravana: 'Rojo' }));
  const ternero = (extra) => vaca('A10', { color_caravana: 'Rojo', tipo: 'Ternero', sexo: 'Macho', ...extra });
  // Sin cargarla como madre, sigue siendo un repetido, con la ayuda para resolverlo.
  assert.throws(() => rodeo.crear(ternero()), /Si es la madre de este ternero, cargala como madre/);
  const hijo = rodeo.crear(ternero({ madre: 'A10' }));
  const mellizo = rodeo.crear(ternero({ madre: 'A10 (Rojo)', sexo: 'Hembra' }));
  assert.equal(hijo.madre.id, madre.id);
  assert.deepEqual(rodeo.ficha(madre.id).hijos.map((h) => h.id).sort(), [hijo.id, mellizo.id].sort());
  // Ningún otro animal puede repetirla.
  assert.throws(() => rodeo.crear(vaca('A10', { color_caravana: 'Rojo' })), /Ya hay un animal/);
  const otra = rodeo.crear(vaca('B5', { color_caravana: 'Rojo' }));
  assert.throws(() => rodeo.crear(ternero({ madre: 'B5' })), /Ya hay un animal con la caravana A10/);
  assert.throws(() => rodeo.editar(otra.id, { caravana: 'A10' }), /Ya hay un animal/);
  // La madre sigue siendo la única que se puede elegir como madre con ese número.
  assert.equal(rodeo.crear(vaca('C1', { tipo: 'Ternero', sexo: 'Macho', madre: 'A10' })).madre.id, madre.id);
  // Para dejar de ser ternero necesita su propia caravana; la madre no puede dejar de ser vientre.
  assert.throws(() => rodeo.editar(hijo.id, { tipo: 'Novillito' }), /cargale primero su propia caravana/);
  assert.throws(() => rodeo.editar(madre.id, { tipo: 'Novillo' }), /tiene hijos registrados|cambiale primero la caravana al ternero/);
  rodeo.editar(hijo.id, { caravana: 'A11', tipo: 'Novillito' });
  // Sin la madre, no puede tomar su número.
  assert.throws(() => rodeo.editar(mellizo.id, { madre: '' }), /Ya hay un animal/);
  // También al pasar de sistema, que cambia el tipo: el que comparte caravana no se deja pasar.
  rodeo.editar(mellizo.id, { madre: 'A10' });
  assert.throws(() => rodeo.pasar({ ids: [mellizo.id], etapa: 'Recría', actualizarTipo: true }), /poné su caravana nueva/);
  assert.equal(rodeo.ficha(mellizo.id).tipo, 'Ternero');
  assert.equal(rodeo.listar().filter((a) => a.caravana === 'A10').length, 2);
});

test('una base que no dejaba repetir la caravana de la madre se actualiza', () => {
  const dir = join(carpeta, 'con-unico');
  mkdirSync(dir);
  const db = new DatabaseSync(join(dir, 'ganado.db'));
  db.exec(`CREATE TABLE animales (id INTEGER PRIMARY KEY, caravana TEXT NOT NULL, color_caravana TEXT, tipo TEXT NOT NULL,
      sexo TEXT NOT NULL, color TEXT NOT NULL, raza TEXT NOT NULL, campo TEXT NOT NULL, potrero TEXT NOT NULL,
      origen TEXT NOT NULL DEFAULT '', fecha_compra TEXT, fecha_nacimiento TEXT, peso_nacer REAL,
      madre_id INTEGER REFERENCES animales(id) ON DELETE SET NULL, padre_id INTEGER REFERENCES animales(id) ON DELETE SET NULL,
      etapa TEXT NOT NULL DEFAULT 'Reproducción', baja_motivo TEXT, baja_fecha TEXT, baja_kilos REAL,
      UNIQUE (caravana, color_caravana));
    INSERT INTO animales (id, caravana, color_caravana, tipo, sexo, color, raza, campo, potrero) VALUES (1, '7', 'Azul', 'Vaca', 'Hembra', 'Negro', 'Criolla', 'Montes', 'Río');`);
  db.close();
  const viejo = abrirRodeo(dir);
  try {
    viejo.agregarPotrero({ campo: 'Montes', potrero: 'Río' });
    assert.equal(readdirSync(join(dir, 'respaldos')).filter((n) => n.startsWith('antes-de-actualizar')).length, 1);
    const t = viejo.crear(vaca('7', { color_caravana: 'Azul', tipo: 'Ternero', sexo: 'Hembra', madre: '7' }));
    assert.equal(t.madre.id, 1);
  } finally { viejo.cerrar(); }
});

test('al destetar se pone la caravana nueva y se conserva la madre', () => {
  const rojo = { color_caravana: 'Rojo' };
  const madre = rodeo.crear(vaca('A10', rojo)), otra = rodeo.crear(vaca('A20', rojo));
  const cria = (c, sexo) => rodeo.crear(vaca(c, { ...rojo, tipo: 'Ternero', sexo, madre: c }));
  const hembra = cria('A10', 'Hembra'), macho = cria('A20', 'Macho');
  // Aunque siga figurando como ternero, no puede irse con el número de la madre.
  assert.throws(() => rodeo.pasar({ ids: [hembra.id], etapa: 'Recría' }), /poné su caravana nueva/);
  const pasar = (n1, n2) => rodeo.pasar({ ids: [hembra.id, macho.id], etapa: 'Recría', actualizarTipo: true,
    caravanas: { [hembra.id]: { caravana: n1, color_caravana: 'Violeta' }, [macho.id]: { caravana: n2, color_caravana: 'Violeta' } } });
  // Dos iguales entre sí, o la misma de la madre: no cambia ninguno.
  assert.throws(() => pasar('70', '70'), /Ya hay un animal con la caravana 70/);
  assert.throws(() => rodeo.pasar({ ids: [hembra.id], etapa: 'Recría', caravanas: { [hembra.id]: { caravana: 'a10', color_caravana: 'Rojo' } } }), /poné su caravana nueva/);
  assert.equal(rodeo.ficha(hembra.id).caravana, 'A10');
  assert.deepEqual(pasar(' 7 0', '71'), { pasados: 2 });
  const [h, m] = [rodeo.ficha(hembra.id), rodeo.ficha(macho.id)];
  assert.deepEqual([h.caravana, h.color_caravana, h.tipo, h.madre.id], ['70', 'Violeta', 'Vaquillona', madre.id]);
  assert.deepEqual([m.caravana, m.tipo, m.madre.id], ['71', 'Novillito', otra.id]);
  assert.equal(rodeo.listar().filter((a) => a.caravana === 'A10').length, 1);
});

test('una vaquillona puede tener cría, y ella y el novillito pueden tener madre', () => {
  rodeo.crear(vaca('1'));
  const joven = rodeo.crear(vaca('2', { tipo: 'Vaquillona', madre: '1' }));
  assert.equal(joven.madre.caravana, '1');
  assert.equal(rodeo.crear(vaca('3', { tipo: 'Novillito', madre: '1' })).madre.caravana, '1');
  assert.equal(rodeo.editar(rodeo.crear(vaca('4', { tipo: 'Vaquillona' })).id, { madre: '1' }).madre.caravana, '1');
  // Su cría puede llevar su misma caravana, como con una vaca.
  const cria = rodeo.crear(vaca('2', { tipo: 'Ternero', sexo: 'Hembra', madre: '2', fecha_nacimiento: haceDias(10) }));
  const f = rodeo.ficha(joven.id);
  assert.deepEqual([f.tipo, f.estado, f.con_cria, f.hijos.map((x) => x.id)], ['Vaquillona', 'Parida', true, [cria.id]]);
  // Nadie puede ser cría de su propia descendencia.
  rodeo.editar(cria.id, { caravana: '5', tipo: 'Vaquillona' });
  assert.throws(() => rodeo.editar(joven.id, { madre: '5' }), /propios descendientes/);
  assert.throws(() => rodeo.editar(joven.id, { tipo: 'Novillo' }), /solo puede ser vaca o vaquillona/);
});

test('mover un grupo: van todos o ninguno, y se cuenta solo a los que cambiaron', () => {
  const [a, b, c] = ['1', '2', '3'].map((n) => rodeo.crear(vaca(n)));
  rodeo.editar(c.id, { campo: 'Duraznito', potrero: 'Casa' });
  const destino = { campo: 'Duraznito', potrero: 'Casa' };
  assert.deepEqual(rodeo.editarGrupo({ ids: [a.id, b.id, c.id, a.id], cambios: destino }), { cambiados: 2 });
  assert.ok(rodeo.listar().every((x) => x.campo === 'Duraznito' && x.potrero === 'Casa'));
  rodeo.darDeBaja(b.id, { motivo: 'Muerte', fecha: hoy() });
  assert.throws(() => rodeo.editarGrupo({ ids: [a.id, b.id], cambios: { campo: a.campo, potrero: a.potrero } }), /dada de baja/);
  assert.equal(rodeo.ficha(a.id).campo, 'Duraznito');
  assert.throws(() => rodeo.editarGrupo({ ids: [a.id], cambios: { campo: 'Montes' } }), /no es una opción/);
  assert.throws(() => rodeo.editarGrupo({ ids: [], cambios: destino }), /al menos un animal/);
});

test('modificar un grupo: cambia lo pedido, suma detalles y no toca lo propio de cada uno', () => {
  const a = rodeo.crear(vaca('1', { detalles: ' Mansa\r\nCuerno roto ' })), b = rodeo.crear(vaca('2'));
  assert.equal(a.detalles, 'Mansa\nCuerno roto');
  rodeo.editarGrupo({ ids: [a.id, b.id], cambios: { raza: 'Hereford', origen: '', detalles: 'Lote 5', caravana: '9', etapa: 'Engorde' } });
  const [x, y] = [rodeo.ficha(a.id), rodeo.ficha(b.id)];
  assert.deepEqual([x.caravana, x.raza, x.etapa, x.detalles], ['1', 'Hereford', 'Reproducción', 'Mansa\nCuerno roto\nLote 5']);
  assert.deepEqual([y.caravana, y.raza, y.detalles], ['2', 'Hereford', 'Lote 5']);
  assert.equal(rodeo.listar().find((z) => z.id === b.id).detalles, 'Lote 5');
  assert.throws(() => rodeo.editarGrupo({ ids: [a.id], cambios: { raza: '', caravana: '9' } }), /al menos un dato/);
  assert.throws(() => rodeo.editarGrupo({ ids: [a.id, b.id], cambios: { detalles: 'x'.repeat(985) } }), /ningún animal, por la caravana 1 .*demasiado largos/);
  assert.equal(rodeo.ficha(b.id).detalles, 'Lote 5');
});

test('modificar un grupo cuida las caravanas compartidas y los tipos', () => {
  const rojo = { color_caravana: 'Rojo' };
  const madre = rodeo.crear(vaca('10', rojo));
  const cria = rodeo.crear(vaca('10', { ...rojo, tipo: 'Ternero', sexo: 'Hembra', madre: '10' }));
  // Madre y cría cambian juntas; una sola dejaría a la cría con un número ajeno, y es válido porque ya es otro.
  assert.deepEqual(rodeo.editarGrupo({ ids: [madre.id, cria.id], cambios: { color_caravana: 'Azul' } }), { cambiados: 2 });
  assert.equal(rodeo.ficha(cria.id).color_caravana, 'Azul');
  // Pasar a vaquillona con la caravana de la madre sigue sin poderse.
  assert.throws(() => rodeo.editarGrupo({ ids: [cria.id], cambios: { tipo: 'Vaquillona' } }), /propia caravana/);
  assert.equal(rodeo.ficha(cria.id).tipo, 'Ternero');
  // Dos que quedarían iguales no cambian.
  const [p, q] = [rodeo.crear(vaca('7', rojo)), rodeo.crear(vaca('7', { color_caravana: 'Verde' }))];
  assert.throws(() => rodeo.editarGrupo({ ids: [p.id, q.id], cambios: { color_caravana: 'Rosa' } }), /Ya hay un animal/);
  assert.deepEqual([rodeo.ficha(p.id).color_caravana, rodeo.ficha(q.id).color_caravana], ['Rojo', 'Verde']);
});
