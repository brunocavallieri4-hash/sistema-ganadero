import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { armarValores, calcular, PARAMETROS } from '../public/calculo.js';
import { crearPrecios } from '../precios.js';

// Los mismos datos de Engorde_Simulador.xlsx.
const planilla = {
  precioCompra: 6000, precioVenta: 5000, maiz: 225100, rollo: 30000, gasoil: 2500, sueldo: 1800000, cargas: 0, fleteArranque: 250000, kmExtra: 0,
};
const con = (extra = {}) => calcular(armarValores({ ...planilla, ...extra }, {}).valores);
const cerca = (a, b, tolerancia = 0.51) => assert.ok(Math.abs(a - b) <= tolerancia, `${a} no es ${b}`);

test('da lo mismo que la planilla en los tres escenarios', () => {
  const r = con();
  cerca(r.base.resultado, 36882121);
  cerca(r.sube.resultado, 66570241);
  cerca(r.baja.resultado, -12598079);
  cerca(r.dias, 154.3, 0.05);
  cerca(r.base.costos.alimento, 108065333);
  cerca(r.base.costos.gasoil, 3856818);
  cerca(r.base.costos.manoDeObra, 10027727);
  cerca(r.base.costos.flete, 2250000);
  cerca(r.base.porCabeza, 122940);
  cerca(r.ventaEquilibrio, 4627);
  cerca(r.base.roiAnual, 0.202, 0.0005);
  cerca(r.base.margen, 0.074, 0.0005);
});

test('los precios de equilibrio dan resultado cero', () => {
  const r = con();
  cerca(con({ precioVenta: r.ventaEquilibrio }).base.resultado, 0, 1);
  cerca(con({ precioCompra: r.compraEquilibrio }).base.resultado, 0, 1);
});

test('con terneros livianos suma la recría y rechaza un peso de venta imposible', () => {
  cerca(con({ pesoCompra: 150 }).dias - con().dias, 30 / 0.7, 0.001);
  assert.throws(() => con({ pesoVenta: 190 }), /199 kg o más/);
  assert.throws(() => calcular({ ...armarValores(planilla, {}).valores, maiz: null }), /Falta completar: Maíz/);
});

// Recortes con la misma forma que publican las fuentes.
const tramos = [[100, 130], [130, 160], [160, 180], [180, 200], [200, 230]].map(([a, b], i) => `Terneros ${a}-${b} KG $ ${6600 - i * 100}`).join(' ');
const paginas = {
  'cac.bcr': '<h3>Precios Pizarra del día 15/12/2026</h3> Trigo $339.360,00 US$ 210,00 <h3>Maíz</h3><div>$291.700,00</div>',
  mercadoagro: 'DESDE EL MIÉRCOLES 09/12/2026 AL MIÉRCOLES 16/12/2026 <td>NOVILLITOS EyB M. 300/390</td><td>3400,000</td><td>5270,000</td><td>4534,688</td><td>4600,000</td>',
  monasterio: `${tramos} Terneros -100 KG $ 8870 Novillitos 260-300 KG $ 5172 Novillitos +400 KG $ 4242 Terneros/as 160-180 KG $ 1 Semana: 30/11/2026 al 07/12/2026`,
  'dataset/precios-en-surtidor': '<a href="https://datos.energia.gob.ar/dataset/x/download/precios_en_surtidor_1.csv">',
  todoalfalfa: 'Fecha de actualización: 17/11/2026 Rollo de 2da calidad <b>$</b> 85 por kg',
  contala: 'última escala del 01/12/2026 dic &#x27;26 (hoy) oct &#x27;26 Básico No rem Básico Peón general $ 1.269.519,86 $ 20.000,00 $ 1.235.833,53',
};
const reciente = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
const surtidor = (precio, fecha) => `2026,1,c,"LOS, SRL",dir,loc,SANTA FE,PAMPEANA,19,Gas Oil Grado 2,2,Diurno,${precio}.0,${fecha} 10:00:00,1,X,1,2,"{}"`;
const csv = [...Array(30).keys()].map((i) => surtidor(2400 + i, reciente)).concat(Array(50).fill(surtidor(200, '2023-01-01'))).join('\n');

async function conPrecios(cambios, prueba) {
  const carpeta = mkdtempSync(join(tmpdir(), 'precios-'));
  const todas = { ...paginas, ...cambios };
  let pedidos = 0;
  // 5 h UTC: dentro del horario que pide la fuente del rollo.
  let reloj = new Date().setUTCHours(5, 0, 0, 0);
  const traer = async (url) => {
    pedidos += 1;
    if (url.endsWith('.csv')) return csv;
    const clave = Object.keys(todas).find((k) => url.includes(k));
    if (todas[clave] === null) throw new Error('fetch failed');
    return todas[clave];
  };
  const crear = () => crearPrecios(carpeta, { traer, ahora: () => reloj });
  try {
    await prueba({ crear, pedidos: () => pedidos, avanzar: (horas) => { reloj += horas * 3600000; } });
  } finally {
    rmSync(carpeta, { recursive: true });
  }
}

test('lee cada fuente, guarda el resultado y consulta una sola vez por día', () => conPrecios({}, async ({ crear, pedidos }) => {
  const p = crear();
  await p.actualizar();
  const e = p.estado();
  assert.deepEqual(Object.values(e).map((x) => x.error).filter(Boolean), []);
  assert.deepEqual([e.maiz.valor, e.maiz.dato, e.rollo.valor, e.sueldo.valor], [291700, '2026-12-15', 85, 1289520]);
  // Los precios viejos del archivo oficial no cuentan.
  assert.deepEqual(e.gasoil.valor, { 'Todo el país': 2415, 'Santa Fe': 2415 });
  const { valores, refs } = armarValores({}, e);
  assert.deepEqual([valores.precioCompra, valores.precioVenta, valores.rollo], [6400, 4535, 38250]);
  assert.equal(refs.precioCompra.detalle, 'Terneros 160 a 180 kg');
  assert.equal(armarValores({ pesoVenta: 290 }, e).valores.precioVenta, 5172);
  assert.equal(armarValores({ precioVenta: 5000 }, e).valores.precioVenta, 5000);
  const antes = pedidos();
  await p.actualizar();
  assert.equal(pedidos(), antes);
  assert.equal(crear().estado().maiz.consultado, e.maiz.consultado);
}));

test('si una fuente falla o publica un disparate, conserva el precio anterior y avisa', () => conPrecios({
  'cac.bcr': null, todoalfalfa: 'Fecha de actualización: 18/11/2026 Rollo de 2da calidad $ 850 por kg', contala: 'otra cosa',
}, async ({ crear, pedidos, avanzar }) => {
  const p = crear();
  await p.actualizar();
  const e = p.estado();
  assert.deepEqual([e.maiz.valor, e.rollo.valor, e.sueldo.valor], [291700, 85, 1289520]);
  assert.match(e.maiz.error, /conectar/);
  assert.match(e.rollo.error, /cambió demasiado/);
  assert.match(e.sueldo.error, /cambió o no publicó/);
  assert.equal(e.gorda.error, null);
  const antes = pedidos();
  await p.actualizar();
  assert.equal(pedidos(), antes);
  avanzar(3.1);
  await p.actualizar();
  assert.equal(pedidos(), antes + 3);
}));

test('la jornada empieza a las 8, y dos procesos comparten los precios', () => conPrecios({}, async ({ crear, pedidos, avanzar }) => {
  const sistema = crear(), tarea = crear();
  await tarea.actualizar();
  const antes = pedidos();
  await sistema.actualizar();
  assert.equal(pedidos(), antes);
  assert.ok(sistema.estado().maiz.consultado);
  avanzar(24);
  await sistema.actualizar();
  assert.ok(pedidos() > antes);

  const flete = { arranque: 280000, km: 5400, dato: new Date().toLocaleDateString('sv-SE'), url: 'https://ejemplo.com/aatha' };
  assert.throws(() => tarea.fijarFlete({ ...flete, dato: '2026-01-01' }), /más nueva/);
  assert.throws(() => tarea.fijarFlete({ ...flete, url: 'javascript:1' }), /https/);
  assert.throws(() => tarea.fijarFlete({ ...flete, arranque: 99000000 }), /fuera de lo posible/);
  tarea.fijarFlete(flete);
  assert.deepEqual(sistema.estado().flete.valor, { arranque: 280000, km: 5400 });
  assert.equal(sistema.estado().flete.url, flete.url);
}));

test('los valores iniciales están dentro de sus límites', () => {
  for (const [clave, [, , inicial, minimo, maximo]] of Object.entries(PARAMETROS)) {
    if (inicial !== null) assert.ok(inicial >= minimo && inicial <= maximo, clave);
  }
});
