// Lo que se entiende de un audio y de una foto. Los textos salen del reconocimiento real, con sus errores.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elegirCaravanas, entenderAudio } from '../public/entender.js';

const DIA = '2026-12-28';
let n = 0;
const animal = (caravana, tipo = 'Vaca', color_caravana = 'Amarillo') => ({ id: ++n, caravana, tipo, color_caravana });
const animales = ['123', '47', 'A067', '218', '1502', '99', '31', '1234', '86', '62', '15', '7', '8', '19', '340'].map((c) => animal(c));
animales.push(animal('20', 'Vaca'), animal('20', 'Ternero'), animal('55', 'Vaca', 'Rojo'), animal('55', 'Vaca', 'Verde'));
const id = (c, f = () => true) => animales.find((a) => a.caravana === c && f(a)).id;
const oir = (texto) => entenderAudio(texto, { animales, productos: [], dia: DIA });
const corto = (texto) => oir(texto).map(({ que, ids, kilos, resultado, meses, tratamiento, producto, metodo, problema }) =>
  Object.fromEntries(Object.entries({ que, ids, kilos, resultado, meses, tratamiento, producto, metodo, problema }).filter(([, v]) => v !== undefined && v !== '')));

test('entiende pesajes dichos de distintas maneras', () => {
  assert.deepEqual(corto('caravana ciento veintitrés peso trescientos cuarenta y cinco kilos'), [{ que: 'peso', ids: [id('123')], kilos: 345 }]);
  assert.deepEqual(corto('caravana mil quinientos dos trescientos ochenta kilos'), [{ que: 'peso', ids: [id('1502')], kilos: 380 }]);
  assert.deepEqual(corto('caravana uno dos tres cuatro pesó cuatrocientos diez'), [{ que: 'peso', ids: [id('1234')], kilos: 410 }]);
  assert.deepEqual(corto('la dos dieciocho trescientos veinte'), [{ que: 'peso', ids: [id('218')], kilos: 320 }]);
  assert.deepEqual(corto('la siete doscientos kilos la ocho doscientos diez kilos'), [{ que: 'peso', ids: [id('7')], kilos: 200 }, { que: 'peso', ids: [id('8')], kilos: 210 }]);
});

test('entiende tactos, partos y pérdidas', () => {
  assert.deepEqual(corto('la cuarenta y siete esta preñada de cinco meses'), [{ que: 'tacto', ids: [id('47')], resultado: 'Preñada', meses: 5 }]);
  assert.deepEqual(corto('tacto de la ochenta y seis preñada de tres meses y medio'), [{ que: 'tacto', ids: [id('86')], resultado: 'Preñada', meses: 3.5 }]);
  assert.deepEqual(corto('la cero seis siete vacía'), [{ que: 'tacto', ids: [id('A067')], resultado: 'Vacía' }]);
  assert.deepEqual(corto('la siete preñada la ocho vacía'), [{ que: 'tacto', ids: [id('7')], resultado: 'Preñada' }, { que: 'tacto', ids: [id('8')], resultado: 'Vacía' }]);
  assert.deepEqual(corto('la siete y la ocho vacías'), [{ que: 'tacto', ids: [id('7')], resultado: 'Vacía' }, { que: 'tacto', ids: [id('8')], resultado: 'Vacía' }]);
  assert.deepEqual(corto('la vaca noventa y nueve perdió la preñez'), [{ que: 'aborto', ids: [id('99')] }]);
  assert.deepEqual(corto('parió la caravana quince cría viva'), [{ que: 'parto', ids: [id('15')], resultado: 'Cría viva' }]);
  assert.deepEqual(corto('parió la quince la cría nació muerta'), [{ que: 'parto', ids: [id('15')], resultado: 'Cría muerta' }]);
});

test('entiende sanidad y problemas, aun con nombres mal oídos', () => {
  assert.deepEqual(corto('vacuna actos a la caravana doscientos dieciocho'), [{ que: 'sanidad', ids: [id('218')], tratamiento: 'Vacuna', producto: 'Aftosa' }]);
  assert.deepEqual(corto('vacunas dos a la caravana doscientos dieciocho'), [{ que: 'sanidad', ids: [id('218')], tratamiento: 'Vacuna', producto: 'Aftosa' }]);
  assert.deepEqual(corto('vacunen contra bruce los islas siete la ocho y la diecinueve'), [{ que: 'sanidad', ids: [id('7'), id('8'), id('19')], tratamiento: 'Vacuna', producto: 'Brucelosis' }]);
  assert.deepEqual(corto('a la treinta y uno le puse anti parasitaria'), [{ que: 'sanidad', ids: [id('31')], tratamiento: 'Antiparasitario' }]);
  const [p] = oir('la sesenta y dos tiene un problema en la pata le puse antibiótico');
  assert.deepEqual([p.que, p.ids, p.problema, p.detalle], ['problema', [id('62')], 'Tratamiento especial', 'la sesenta y dos tiene un problema en la pata le puse antibiótico']);
});

test('ante la duda no elige: deja que decida la persona', () => {
  assert.deepEqual([oir('la cincuenta y cinco vacía')[0].ids, oir('la cincuenta y cinco vacía')[0].dudosas], [[], true]);
  assert.deepEqual(oir('la cincuenta y cinco verde vacía')[0].ids, [id('55', (a) => a.color_caravana === 'Verde')]);
  assert.deepEqual(oir('el ternero veinte pesó ochenta kilos')[0].ids, [id('20', (a) => a.tipo === 'Ternero')]);
  assert.deepEqual(oir('la vaca veinte está vacía')[0].ids, [id('20', (a) => a.tipo === 'Vaca')]);
  assert.deepEqual([oir('la setecientos vacía')[0].ids, oir('la setecientos vacía')[0].caravanas], [[], ['700']]);
  assert.deepEqual(oir('hola qué tal'), []);
  assert.deepEqual(oir(''), []);
  assert.equal(oir('la quince')[0].que, '');
});

test('la fecha es la del día en que se grabó, salvo que se diga otra', () => {
  assert.equal(oir('la siete vacía')[0].fecha, DIA);
  assert.equal(oir('ayer la siete vacía')[0].fecha, '2026-12-27');
  assert.equal(oir('anteayer parió la siete')[0].fecha, '2026-12-26');
});

test('de una foto elige el número de manejo y prefiere los del rodeo', () => {
  const t = (texto, confianza, tamano) => ({ texto, confianza, tamano });
  const de = (lista, conocidas) => elegirCaravanas(lista, conocidas).map((c) => c.caravana);
  assert.equal(de([t('LT 088', 1, 0.11), t('42753', 1, 0.35), t('ZUIKVC', 0.98, 0.12)], [])[0], '42753');
  assert.deepEqual(elegirCaravanas([t('AO67', 0.9, 0.3)], ['A067', '12'])[0], { caravana: 'A067', conocida: true });
  assert.equal(de([t('LS766', 1, 0.04), t('A1416', 1, 0.06)], ['LS766'])[0], 'LS766');
  assert.deepEqual(de([t('8', 0.3, 0.5), t('SR', 0.9, 0.2)], []), []); // dudosa o sin números
});
