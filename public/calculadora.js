// Pantallas de la calculadora de engorde y de la lista de precios.
import { $, api, avisar, esc, fecha, num, vista } from './app.js';
import { armarValores, calcular, PARAMETROS, revisarValor } from './calculo.js';

const plata = (n) => `${Math.round(n) < 0 ? '-' : ''}$${num(Math.abs(Math.round(n)))}`;
const porciento = (n) => `${num(n * 100, 1)}%`;
const redondo = (n) => (n === null ? '' : Math.round(n * 100) / 100);
const PRINCIPALES = ['cantidad', 'pesoCompra', 'precioCompra', 'pesoVenta', 'precioVenta'];
const GRUPOS = {
  alimento: 'Precio del alimento', gastos: 'Gastos', flete: 'Flete', manejo: 'Manejo', dieta: 'Dieta por animal', escenarios: 'Escenarios',
};
const COSTOS = {
  compra: 'Compra de los animales', alimento: 'Alimento', manoDeObra: 'Mano de obra', comisionCompra: 'Comisión de compra',
  gasoil: 'Gasoil', flete: 'Flete', otros: 'Otros gastos', comisionVenta: 'Comisión de venta',
};
const delGrupo = (grupo) => Object.keys(PARAMETROS).filter((c) => PARAMETROS[c][5] === grupo);

export async function verCalculadora() {
  const { precios, propios } = await api('calculadora');

  const campo = (clave) => {
    const [nombre, unidad, , minimo, maximo] = PARAMETROS[clave];
    return `<div class="campo"><label for="c-${clave}">${esc(nombre)} <span class="unidad">${esc(unidad)}</span></label>
      <input id="c-${clave}" data-clave="${clave}" type="number" inputmode="decimal" step="any" min="${minimo}" max="${maximo}" aria-describedby="n-${clave}">
      <small id="n-${clave}"></small></div>`;
  };
  const lugares = Object.keys(precios.gasoil?.valor ?? {});

  vista.innerHTML = `
    <div class="cabecera"><h1>Calculadora de engorde</h1>
      <div class="acciones"><a class="boton" href="#/precios">Lista de precios</a><button id="imprimir">Imprimir</button><a class="boton" href="#/stock/engorde">Volver a Engorde</a></div></div>
    <div class="calculadora">
      <section class="seccion" aria-label="Datos del lote"><div class="grilla">${PRINCIPALES.map(campo).join('')}</div></section>
      <section id="resultado" class="resultado" aria-live="polite"></section>
    </div>
    <div id="detalle" class="resumenes"></div>
    <details class="ajustes"><summary>Cambiar costos, dieta y manejo</summary>
      <p class="tenue">Ya vienen completos. Cambiá solo lo que en tu caso sea distinto: queda guardado para tu empresa. Si borrás un dato, vuelve el de referencia.</p>
      ${Object.entries(GRUPOS).map(([g, titulo]) => `<section class="seccion"><h2>${titulo}</h2><div class="grilla angosta">${
        g === 'gastos' && lugares.length > 1 ? `<div class="campo"><label for="c-provincia">Provincia para el gasoil</label>
          <select id="c-provincia">${lugares.map((l) => `<option${l === propios.provincia ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>` : ''
      }${delGrupo(g).map(campo).join('')}</div></section>`).join('')}
    </details>`;

  function pintar() {
    const { valores, refs } = armarValores(propios, precios);
    // El valor que se usaría si la empresa no lo hubiera cambiado.
    const originales = armarValores({ ...propios, ...Object.fromEntries(Object.keys(refs).map((c) => [c, undefined])) }, precios).valores;
    for (const input of vista.querySelectorAll('[data-clave]')) {
      const { clave } = input.dataset;
      const propio = propios[clave] !== undefined;
      const original = clave in refs ? originales[clave] : PARAMETROS[clave][2];
      const ref = refs[clave];
      if (input !== document.activeElement) input.value = redondo(valores[clave]);
      const nota = $(`#n-${clave}`);
      if (propio && original !== null && (ref || PARAMETROS[clave][5] !== 'lote')) {
        nota.innerHTML = `Lo cambiaste. <button type="button" class="enlace" data-volver="${clave}">Volver a ${esc(num(original, 2))}</button>`;
      } else if (ref) nota.textContent = `${ref.detalle}, al ${fecha(precios[ref.fuente].dato)}`;
      else nota.textContent = clave in refs && !propio ? 'Sin precio publicado para ese peso: escribilo vos.' : '';
    }

    const caja = $('#resultado'), detalle = $('#detalle');
    let r;
    try {
      for (const [clave, valor] of Object.entries(propios)) {
        const error = clave !== 'provincia' && revisarValor(clave, valor);
        if (error) throw new Error(error);
      }
      r = calcular(valores);
    } catch (e) {
      caja.innerHTML = `<p class="error">${esc(e.message)}</p>`;
      detalle.innerHTML = '';
      return;
    }
    const { base } = r;
    const total = Object.values(base.costos).reduce((s, x) => s + x, 0);
    const gana = base.resultado >= 0;
    caja.innerHTML = `
      <p>${gana ? 'Ganancia estimada' : 'Pérdida estimada'}</p>
      <p class="grande${gana ? '' : ' problema'}">${plata(Math.abs(base.resultado))}</p>
      <p>${plata(Math.abs(base.porCabeza))} por animal, en ${num(r.dias)} días.</p>
      <dl>
        <div><dt>Para no perder, vendé a</dt><dd><strong>${plata(Math.ceil(r.ventaEquilibrio))}/kg o más</strong></dd></div>
        <div><dt>O comprá a</dt><dd><strong>${r.compraEquilibrio > 0 ? `${plata(Math.floor(r.compraEquilibrio))}/kg o menos` : 'Ningún precio alcanza'}</strong></dd></div>
        <div><dt>Plata que necesitás</dt><dd><strong>${plata(total - base.costos.comisionVenta)}</strong></dd></div>
      </dl>`;
    const tres = [['baja', `Baja ${num(valores.baja, 1)}%`], ['base', 'Precio actual'], ['sube', `Sube ${num(valores.sube, 1)}%`]];
    const fila = (rotulo, dato) => `<tr><th scope="row">${rotulo}</th>${tres.map(([k]) => `<td class="${r[k].resultado < 0 ? 'problema' : ''}">${dato(r[k])}</td>`).join('')}</tr>`;
    detalle.innerHTML = `
      <section class="seccion"><h2>En qué se va la plata</h2><div class="tabla"><table>
        <thead><tr><th>Costo</th><th class="num">Total</th><th class="num">Por animal</th><th class="num">Parte</th></tr></thead>
        <tbody>${Object.entries(base.costos).filter(([, v]) => v > 0).map(([k, v]) => `<tr><td>${COSTOS[k]}</td><td class="num">${plata(v)}</td><td class="num">${plata(v / valores.cantidad)}</td><td class="num">${porciento(v / total)}</td></tr>`).join('')}
          <tr><th scope="row">Total de costos</th><th class="num">${plata(total)}</th><th class="num">${plata(total / valores.cantidad)}</th><th class="num">100%</th></tr>
          <tr><th scope="row">Venta de ${num(r.vendidos, 1)} animales</th><th class="num">${plata(base.venta)}</th><th class="num">${plata(base.venta / valores.cantidad)}</th><th></th></tr></tbody></table></div></section>
      <section class="seccion"><h2>Si cambia el precio de venta</h2><div class="tabla"><table class="matriz">
        <thead><tr><th></th>${tres.map(([, t]) => `<th>${t}</th>`).join('')}</tr></thead>
        <tbody>${fila('Precio por kg', (e) => plata(e.precioVenta))}${fila('Resultado', (e) => plata(e.resultado))}${fila('Por animal', (e) => plata(e.porCabeza))}
          ${fila('Sobre la venta', (e) => porciento(e.margen))}${fila('Sobre compra y alimento', (e) => porciento(e.roi))}${fila('Lo mismo, en un año', (e) => porciento(e.roiAnual))}</tbody></table></div>
        <p class="tenue">Es una estimación con precios de referencia. No incluye impuestos ni intereses.</p></section>`;
  }

  async function guardar(clave, valor) {
    if (valor === undefined) delete propios[clave];
    else propios[clave] = valor;
    pintar();
    try { await api('calculadora', 'PUT', { clave, valor: valor ?? null }); } catch (e) { avisar(e.message); }
  }

  vista.querySelectorAll('[data-clave]').forEach((input) => {
    const { clave } = input.dataset;
    input.addEventListener('input', () => {
      if (input.value === '') delete propios[clave];
      else propios[clave] = input.valueAsNumber;
      pintar();
    });
    input.addEventListener('change', () => {
      const valor = input.value === '' ? undefined : input.valueAsNumber;
      delete propios[clave];
      // Si quedó igual al de referencia, se lo sigue actualizando solo.
      const igual = redondo(armarValores(propios, precios).valores[clave]) === valor;
      if (valor !== undefined) propios[clave] = valor;
      if (valor !== undefined && revisarValor(clave, valor)) return pintar();
      guardar(clave, igual ? undefined : valor);
    });
    input.addEventListener('blur', pintar);
  });
  vista.querySelector('.ajustes').addEventListener('click', volver);
  vista.querySelector('.calculadora').addEventListener('click', volver);
  function volver(ev) {
    const boton = ev.target.closest('[data-volver]');
    if (!boton) return;
    const { volver: clave } = boton.dataset;
    $(`#c-${clave}`).focus();
    $(`#c-${clave}`).blur();
    guardar(clave, undefined);
  }
  $('#c-provincia')?.addEventListener('change', (ev) => guardar('provincia', ev.target.selectedIndex ? ev.target.value : undefined));
  $('#imprimir').onclick = () => print();
  pintar();
}

const ORIGEN_PROPIO = {
  cargas: 'Estimado: con el sueldo mínimo da cerca del costo de la planilla original',
  otros: 'En cero: no estaba en la planilla original',
};

export async function verPrecios() {
  const { precios, propios } = await api('calculadora');
  const { valores, refs } = armarValores(propios, precios);
  const cuando = (p) => {
    if (p.manual) return p.frecuencia;
    const visto = p.consultado ? new Date(p.consultado) : null;
    const hoy = visto?.toDateString() === new Date().toDateString();
    return `${visto ? `Consultado ${hoy ? 'hoy' : `el ${visto.toLocaleDateString('es-AR')}`}` : 'Verificado a mano el 16/12/2026'}. ${p.frecuencia}.`;
  };
  const valor = (clave, n) => `${PARAMETROS[clave][1].startsWith('$') ? `$${num(n, 2)}${PARAMETROS[clave][1].slice(1)}` : `${num(n, 2)} ${PARAMETROS[clave][1]}`}`;
  const fuente = (p) => `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.origen)}</a>`;
  const aviso = (p) => (p.error ? `<br><span class="problema">Se usa el último precio conocido. ${esc(p.error)}</span>`
    : p.viejo ? '<br><span class="problema">Es un dato viejo: confirmalo antes de usarlo.</span>' : '');
  const usado = (clave) => (propios[clave] === undefined ? '' : `<br><strong>Vos usás ${esc(valor(clave, propios[clave]))}</strong>`);

  const lista = (titulo, p, filas) => `<section class="seccion"><h2>${titulo}</h2><p class="tenue">${fuente(p)}. Al ${fecha(p.dato)}.</p>
    <div class="tabla"><table><tbody>${filas.map(([n, v]) => `<tr><td>${esc(n)}</td><td class="num">$${num(v)}</td></tr>`).join('')}</tbody></table></div></section>`;
  const tramos = (p) => p.valor.map((t) => [t.nombre, t.precio]);
  const sinFuente = Object.keys(PARAMETROS).filter((c) => !(c in refs) && PARAMETROS[c][5] !== 'lote');

  vista.innerHTML = `
    <div class="cabecera"><h1>Lista de precios</h1>
      <div class="acciones"><a class="boton principal" href="#/costos">Ir a la calculadora</a><button id="imprimir">Imprimir</button></div></div>
    <p>El sistema consulta estas fuentes una vez por día, mientras está abierto. Cada precio cambia cuando la fuente publica uno nuevo.</p>
    <section class="seccion"><h2>Precios que usa la calculadora</h2><div class="tabla"><table class="precios">
      <thead><tr><th>Concepto</th><th class="num">Precio</th><th>De dónde sale</th><th>Fecha del precio</th></tr></thead>
      <tbody>${Object.entries(refs).map(([clave, r]) => {
        if (!r) return `<tr><td>${esc(PARAMETROS[clave][0])}</td><td class="num">${valores[clave] === null ? 'Sin dato' : esc(valor(clave, valores[clave]))}</td><td>No hay precio publicado para ese peso.</td><td></td></tr>`;
        const p = precios[r.fuente];
        return `<tr><td><strong>${esc(PARAMETROS[clave][0])}</strong><br><span class="tenue">${esc(r.detalle)}</span></td>
          <td class="num">${esc(valor(clave, r.valor))}${usado(clave)}</td>
          <td>${fuente(p)}<br><span class="tenue">${esc(cuando(p))}</span>${aviso(p)}</td><td>${fecha(p.dato)}</td></tr>`;
      }).join('')}</tbody></table></div></section>
    <div class="resumenes">
      ${precios.invernada ? lista('Invernada, $ por kg', precios.invernada, tramos(precios.invernada)) : ''}
      ${precios.gorda ? lista('Hacienda gorda, $ por kg', precios.gorda, tramos(precios.gorda)) : ''}
      ${precios.gasoil ? lista('Gasoil grado 2, $ por litro', precios.gasoil, Object.entries(precios.gasoil.valor)) : ''}
    </div>
    <section class="seccion"><h2>Datos sin fuente pública</h2>
      <p class="tenue">No se actualizan solos. Salen de la planilla original, salvo donde se aclara, y se cambian en la calculadora.</p>
      <div class="tabla"><table><thead><tr><th>Concepto</th><th class="num">Valor</th><th>Aclaración</th></tr></thead>
      <tbody>${sinFuente.map((c) => `<tr><td>${esc(PARAMETROS[c][0])}</td><td class="num">${esc(valor(c, valores[c]))}</td><td>${
        propios[c] !== undefined ? `Lo cambiaste. Original: ${esc(num(PARAMETROS[c][2], 2))}` : ORIGEN_PROPIO[c] ?? ''}</td></tr>`).join('')}</tbody></table></div></section>`;
  $('#imprimir').onclick = () => print();
}
