// Cálculo del engorde a corral. Lo usan la pantalla y las pruebas: sigue las fórmulas de Engorde_Simulador.xlsx.

// clave: [nombre, unidad, valor inicial, mínimo, máximo, grupo]. Sin valor inicial, sale de una fuente de precios.
export const PARAMETROS = {
  cantidad: ['Animales', 'cabezas', 300, 1, 100000, 'lote'],
  pesoCompra: ['Peso de compra', 'kg', 180, 50, 600, 'lote'],
  precioCompra: ['Precio de compra', '$/kg', null, 1, 1e6, 'lote'],
  pesoVenta: ['Peso de venta', 'kg', 340, 100, 900, 'lote'],
  precioVenta: ['Precio de venta', '$/kg', null, 1, 1e6, 'lote'],
  sube: ['Si el precio de venta sube', '%', 6, 0, 100, 'escenarios'],
  baja: ['Si el precio de venta baja', '%', 10, 0, 90, 'escenarios'],

  maiz: ['Maíz', '$/tonelada', null, 1, 1e8, 'alimento'],
  rollo: ['Rollo de heno', '$/rollo', null, 1, 1e8, 'alimento'],
  kgRollo: ['Peso del rollo', 'kg', 450, 50, 1500, 'alimento'],
  tk: ['Balanceado (TK Teknal)', '$/kg', 681.91, 1, 1e6, 'alimento'],

  gasoil: ['Gasoil', '$/litro', null, 1, 1e6, 'gastos'],
  gasoilLitros: ['Consumo de gasoil', 'litros/día', 10, 0, 1000, 'gastos'],
  cabGasoil: ['Animales por tractor o camioneta', 'cabezas', 300, 1, 100000, 'gastos'],
  sueldo: ['Sueldo del peón', '$/mes', null, 0, 1e9, 'gastos'],
  cargas: ['Cargas sociales y extras', '% del sueldo', 40, 0, 200, 'gastos'],
  cabEmpleado: ['Animales por empleado', 'cabezas', 300, 1, 100000, 'gastos'],
  comisionCompra: ['Comisión de compra', '%', 3, 0, 50, 'gastos'],
  comisionVenta: ['Comisión de venta', '%', 1, 0, 50, 'gastos'],
  otros: ['Otros gastos (sanidad, etc.)', '$/animal', 0, 0, 1e7, 'gastos'],

  distancia: ['Distancia', 'km', 50, 0, 5000, 'flete'],
  fleteArranque: ['Arranque por jaula', '$', null, 0, 1e9, 'flete'],
  kmIncluidos: ['Km incluidos en el arranque', 'km', 200, 0, 5000, 'flete'],
  kmExtra: ['Km extra', '$/km', null, 0, 1e7, 'flete'],
  cabJaula: ['Animales por jaula', 'cabezas', 35, 1, 200, 'flete'],
  viajes: ['Viajes a pagar (1: compra o venta, 2: los dos)', '', 1, 0, 5, 'flete'],

  // La planilla muestra dos decimales, pero calcula con estos.
  maizRecria: ['Maíz en recría', 'kg/día', 2.88442211055276, 0, 30, 'dieta'],
  fibraRecria: ['Heno en recría', 'kg/día', 3.2964824120603, 0, 30, 'dieta'],
  tkRecria: ['Balanceado en recría', 'kg/día', 0.686767169179229, 0, 30, 'dieta'],
  gananciaRecria: ['Engorde en recría', 'kg/día', 0.7, 0.05, 3, 'dieta'],
  maizAdaptacion: ['Maíz en adaptación', 'kg/día', 5.39871780452143, 0, 30, 'dieta'],
  fibraAdaptacion: ['Heno en adaptación', 'kg/día', 2.19322910808683, 0, 30, 'dieta'],
  tkAdaptacion: ['Balanceado en adaptación', 'kg/día', 0.843549656956473, 0, 30, 'dieta'],
  gananciaAdaptacion: ['Engorde en adaptación', 'kg/día', 0.9, 0.05, 3, 'dieta'],
  maizTerminacion: ['Maíz en terminación', 'kg/día', 7.76785714285714, 0, 30, 'dieta'],
  fibraTerminacion: ['Heno en terminación', 'kg/día', 1.08160036166365, 0, 30, 'dieta'],
  tkTerminacion: ['Balanceado en terminación', 'kg/día', 0.983273056057866, 0, 30, 'dieta'],
  gananciaTerminacion: ['Engorde en terminación', 'kg/día', 1.1, 0.05, 3, 'dieta'],

  finRecria: ['Peso en que termina la recría', 'kg', 180, 50, 600, 'manejo'],
  diasAdaptacion: ['Días de adaptación', 'días', 21, 0, 120, 'manejo'],
  diasExtra: ['Días extra por las dudas', 'días', 5, 0, 120, 'manejo'],
  mortandad: ['Mortandad', '%', 2, 0, 90, 'manejo'],
};

// Explica qué tiene de malo un valor; null si está bien.
export function revisarValor(clave, n) {
  const [nombre, , , minimo, maximo] = PARAMETROS[clave];
  return n >= minimo && n <= maximo ? null
    : `${nombre}: tiene que estar entre ${minimo.toLocaleString('es-AR')} y ${maximo.toLocaleString('es-AR')}.`;
}

// Precio del tramo de peso que corresponde. Tramos: { desde, hasta, precio }, con `hasta` incluido.
const delTramo = (tramos, peso) => tramos?.find((t) => peso > t.desde && (t.hasta === null || peso <= t.hasta)) ?? null;

// Pasa los precios publicados a los valores que necesita la cuenta, con su origen.
export function referencias(precios, { pesoCompra, pesoVenta, kgRollo, provincia }) {
  const de = (id, valor, detalle) => (precios[id] && valor > 0 ? { valor, detalle, fuente: id } : null);
  const compra = delTramo(precios.invernada?.valor, pesoCompra);
  const gorda = delTramo(precios.gorda?.valor, pesoVenta);
  // Cañuelas publica desde 300 kg; por debajo se usa la tabla de invernada.
  const venta = gorda ? ['gorda', gorda] : ['invernada', delTramo(precios.invernada?.valor, pesoVenta)];
  const lugar = precios.gasoil?.valor[provincia] ? provincia : 'Todo el país';
  return {
    precioCompra: compra && de('invernada', compra.precio, compra.nombre),
    precioVenta: venta[1] && de(venta[0], venta[1].precio, venta[1].nombre),
    maiz: de('maiz', precios.maiz?.valor, 'Pizarra Rosario'),
    rollo: de('rollo', Math.round(precios.rollo?.valor * kgRollo), `Alfalfa de 2da, $${precios.rollo?.valor} por kg`),
    gasoil: de('gasoil', precios.gasoil?.valor[lugar], `Grado 2, ${lugar}`),
    sueldo: de('sueldo', precios.sueldo?.valor, 'Peón general, mínimo de convenio'),
    fleteArranque: de('flete', precios.flete?.valor.arranque, 'Jaula simple, hasta 200 km'),
    kmExtra: de('flete', precios.flete?.valor.km, 'Jaula simple'),
  };
}

// Valores finales: lo que puso el usuario, si no la fuente, si no el valor inicial.
export function armarValores(propios, precios) {
  const valores = {};
  for (const [clave, [, , inicial]] of Object.entries(PARAMETROS)) valores[clave] = propios[clave] ?? inicial;
  const refs = referencias(precios, { ...valores, provincia: propios.provincia });
  for (const [clave, r] of Object.entries(refs)) valores[clave] ??= r?.valor ?? null;
  return { valores, refs };
}

export function calcular(v) {
  const falta = Object.keys(PARAMETROS).find((c) => typeof v[c] !== 'number' || !Number.isFinite(v[c]));
  if (falta) throw new Error(`Falta completar: ${PARAMETROS[falta][0]}.`);
  const fibra = v.rollo / v.kgRollo;
  const dieta = (etapa) => v[`maiz${etapa}`] * v.maiz / 1000 + v[`fibra${etapa}`] * fibra + v[`tk${etapa}`] * v.tk;

  const inicioAdaptacion = Math.max(v.pesoCompra, v.finRecria);
  const finAdaptacion = inicioAdaptacion + v.diasAdaptacion * v.gananciaAdaptacion;
  if (v.pesoVenta < finAdaptacion) {
    throw new Error(`El peso de venta tiene que ser de ${Math.ceil(finAdaptacion)} kg o más: es lo que pesa al terminar la adaptación.`);
  }
  const diasRecria = (inicioAdaptacion - v.pesoCompra) / v.gananciaRecria;
  const diasTerminacion = (v.pesoVenta - finAdaptacion) / v.gananciaTerminacion;
  const dias = diasRecria + v.diasAdaptacion + diasTerminacion + v.diasExtra;
  const alimentoCabeza = diasRecria * dieta('Recria') + v.diasAdaptacion * dieta('Adaptacion') + diasTerminacion * dieta('Terminacion');

  const vendidos = v.cantidad * (1 - v.mortandad / 100);
  const compra = v.precioCompra * v.pesoCompra * v.cantidad;
  const alimento = alimentoCabeza * v.cantidad;
  const sueldoConCargas = v.sueldo * (1 + v.cargas / 100);
  const sinComisionVenta = {
    compra,
    alimento,
    manoDeObra: Math.ceil(v.cantidad / v.cabEmpleado) * sueldoConCargas * 13 / 12 / 30 * dias, // con el aguinaldo: un doceavo por mes
    comisionCompra: compra * v.comisionCompra / 100,
    gasoil: Math.ceil(v.cantidad / v.cabGasoil) * v.gasoilLitros * dias * v.gasoil,
    flete: v.viajes * Math.ceil(v.cantidad / v.cabJaula) * (v.fleteArranque + Math.max(0, v.distancia - v.kmIncluidos) * v.kmExtra),
    otros: v.otros * v.cantidad,
  };
  const gastado = Object.values(sinComisionVenta).reduce((s, x) => s + x, 0);
  const inversion = compra + alimento;

  const escenario = (precioVenta) => {
    const venta = precioVenta * v.pesoVenta * vendidos;
    const comisionVenta = venta * v.comisionVenta / 100;
    const resultado = venta - gastado - comisionVenta;
    return {
      precioVenta, venta, resultado,
      costos: { ...sinComisionVenta, comisionVenta },
      porCabeza: resultado / v.cantidad,
      roi: resultado / inversion,
      roiAnual: resultado / inversion * 365 / dias,
      margen: resultado / venta,
    };
  };
  const base = escenario(v.precioVenta);
  return {
    dias, vendidos, inversion, base,
    sube: escenario(v.precioVenta * (1 + v.sube / 100)),
    baja: escenario(v.precioVenta * (1 - v.baja / 100)),
    ventaEquilibrio: gastado / ((1 - v.comisionVenta / 100) * v.pesoVenta * vendidos),
    // Lo máximo que se puede pagar el kilo de compra sin perder, con este precio de venta.
    compraEquilibrio: (base.resultado + compra + sinComisionVenta.comisionCompra) / ((1 + v.comisionCompra / 100) * v.pesoCompra * v.cantidad),
  };
}
