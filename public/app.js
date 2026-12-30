import { mostrarPrimeraVez, verAyuda } from './ayuda.js';
import { verCalculadora, verPrecios } from './calculadora.js';
import { botonCamara, leerConCamara } from './camara.js';
import { abrir, api, cargasDelDispositivo, descartar, escuchar, reintentar, salir, sincronizar, situacion, subeCerrada } from './sincronia.js';
import { audiosDe, verAudios } from './voz.js';

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const vista = $('#vista');
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const normalizar = (v) => v.replace(/\s+/g, '').toUpperCase();
export const fecha = (f) => (f ? f.split('-').reverse().join('/') : '');
const animales = (n) => (n === 1 ? 'animal' : 'animales');
const MAX_FILAS = 300;

let empresa;
let listas;
let filtros = {};
let etapaActual = ''; // sistema en el que se está trabajando; vacío es todo el rodeo
let ultimaCarga = {}; // se repite al cargar varios animales seguidos
// El empleado (usuario simple) ve una versión corta: buscar, cargar, pesar, tacto, sanidad y problemas.
const esSimple = () => empresa?.rol === 'simple';
const SOLO_DUENIO = new Set(['stock', 'bajas', 'campos', 'costos', 'precios', 'editar', 'historial']);
const PERFIL_GUARDADO = 'rodeo-perfil'; // este dispositivo recuerda con qué perfil y nombre se entró la última vez

export { api };
export const listasActuales = () => listas;

let relojAviso;
export function avisar(mensaje) {
  $('#aviso').textContent = mensaje;
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => { $('#aviso').textContent = ''; }, 4500);
}

export const opciones = (lista, elegida, vacia) =>
  (vacia === undefined ? '' : `<option value="">${esc(vacia)}</option>`) +
  lista.map((o) => `<option${o === elegida ? ' selected' : ''}>${esc(o)}</option>`).join('');

// Pocas opciones: se eligen con un toque, todas a la vista, en vez de abrir un desplegable.
const botonera = (nombre, rotulo, lista, elegida, { requerido = true, muestra = false } = {}) =>
  `<fieldset class="botonera" id="c-${nombre}"><legend>${rotulo}</legend><div class="opciones">${lista.map((o) =>
    `<label${muestra ? ` data-caravana="${esc(o)}"` : ''}><input type="radio" name="${nombre}" value="${esc(o)}"${o === elegida ? ' checked' : ''}${requerido ? ' required' : ''}>${
      muestra ? '<span class="muestra"></span>' : ''}${esc(o)}</label>`).join('')}</div></fieldset>`;

// Campo y potrero van juntos en un solo desplegable: no se puede elegir un par imposible.
const opcionesUbicacion = (elegida, vacia) =>
  (vacia === undefined ? '' : `<option value="">${esc(vacia)}</option>`) +
  Object.entries(listas.ubicaciones).map(([campo, potreros]) =>
    `<optgroup label="${esc(campo)}">${potreros.map((p) => {
      const v = `${campo}|${p}`;
      return `<option value="${esc(v)}"${v === elegida ? ' selected' : ''}>${esc(campo)} / ${esc(p)}</option>`;
    }).join('')}</optgroup>`).join('');

const separarUbicacion = (v) => {
  const [campo = '', potrero = ''] = v.split('|');
  return { campo, potrero };
};
const chapa = (a) => `<a class="chapa" data-caravana="${esc(a.color_caravana)}" title="Caravana ${esc((a.color_caravana ?? 'sin color cargado').toLowerCase())}" href="#/animal/${a.id}">${esc(a.caravana)}</a>`;

// Ejecuta el envío mostrando errores junto al formulario y evitando el doble clic.
export function alEnviar(form, accion) {
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const error = $('.error', form);
    const botones = [...form.querySelectorAll('button')];
    error.hidden = true;
    botones.forEach((b) => { b.disabled = true; });
    try {
      await accion(new FormData(form), ev.submitter);
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    } finally {
      botones.forEach((b) => { b.disabled = false; });
    }
  });
}
export const cajaError = '<p class="error" role="alert" hidden></p>';

// Pregunta antes de borrar, diciendo qué se pierde. Si la acción falla, lo muestra ahí mismo.
function confirmarBorrado({ titulo, pierde = [], nota = '', boton }, accion) {
  const d = document.createElement('dialog');
  d.setAttribute('aria-label', titulo);
  d.innerHTML = `<h2>${esc(titulo)}</h2>
    ${pierde.length ? `<div class="se-pierde"><p><strong>Se pierde:</strong></p><ul>${pierde.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
    <p>${esc(nota)}${nota ? ' ' : ''}<strong>No se puede deshacer.</strong></p>${cajaError}
    <div class="acciones"><button class="peligro" data-si>${esc(boton)}</button><button data-no>Cancelar</button></div>`;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  $('[data-no]', d).onclick = () => d.close();
  $('[data-si]', d).onclick = async (ev) => {
    ev.target.disabled = true;
    try {
      await accion();
      d.close();
    } catch (e) {
      $('.error', d).textContent = e.message;
      $('.error', d).hidden = false;
      ev.target.disabled = false;
    }
  };
  d.showModal();
  $('[data-no]', d).focus();
}

/* ---------- Stock ---------- */

const chapaYColor = (a) => `${chapa(a)}<span class="color-caravana">${esc(a.color_caravana ?? 'Sin color')}</span>`;
// Mismo formato que entiende el servidor para elegir entre números repetidos.
export const nombrar = (a) => (a ? a.caravana + (a.color_caravana ? ` (${a.color_caravana})` : '') + (a.tipo === 'Ternero' ? ' · ternero' : '') : '');
// El ternero al pie que usa la caravana de su madre. madre: { caravana, color_caravana }, o ya escrita "10 (Rojo)".
const usaLaDeLaMadre = (a) => Boolean(a.madre) && (typeof a.madre === 'string' ? a.madre : nombrar(a.madre)) === `${a.caravana} (${a.color_caravana})`;
const camposCaravanaNueva = (a, id) => `<div class="campo"><label for="${id}">Caravana nueva</label><div class="con-camara"><input id="${id}" name="caravana-${a.id}" required maxlength="30" autocomplete="off">${botonCamara(id)}</div></div>
  <div class="campo"><label for="${id}-color">Color de la caravana</label><select id="${id}-color" name="color-${a.id}" required>${opciones(listas.coloresCaravana, a.color_caravana)}</select></div>`;
const caravanasNuevas = (f, lista) => Object.fromEntries(lista.map((a) => [a.id, { caravana: f.get(`caravana-${a.id}`), color_caravana: f.get(`color-${a.id}`) }]));

// Al destetar varios, pide la caravana de cada uno que usa la de su madre. accion(caravanas) hace el pase.
function pedirCaravanas(lista, accion) {
  const d = document.createElement('dialog');
  d.className = 'caravanas-nuevas';
  d.setAttribute('aria-labelledby', 'cn-titulo');
  d.innerHTML = `<h2 id="cn-titulo">Poné la caravana nueva</h2>
    <p>${lista.length === 1 ? 'Este ternero usa' : `Estos ${num(lista.length)} terneros usan`} la caravana de su madre. Al destetar, cada uno necesita la suya. El vínculo con la madre se conserva.</p>
    <form>${lista.map((a) => `<fieldset class="linea-form"><legend>${esc(a.sexo === 'Macho' ? 'Ternero' : 'Ternera')} de la ${esc(a.madre)}</legend>${camposCaravanaNueva(a, `cn-${a.id}`)}</fieldset>`).join('')}${cajaError}
      <div class="acciones"><button class="principal">Destetar</button><button type="button" data-no>Cancelar</button></div></form>`;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  $('[data-no]', d).onclick = () => d.close();
  alEnviar($('form', d), async (f) => {
    await accion(caravanasNuevas(f, lista));
    d.close();
  });
  d.showModal();
}
const kilos = (k) => `${k.toLocaleString('es-AR')} kg`;

export const num = (n, decimales = 0) => n.toLocaleString('es-AR', { maximumFractionDigits: decimales });
const aSlug = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const linkStock = (etapa) => `#/stock${etapa ? `/${aSlug(etapa)}` : ''}`;
const conPesos = (etapa) => etapa === 'Recría' || etapa === 'Engorde';
const gramos = (g) => `${num(g * 1000)} g/día`;
const llegada = (a) => (a.listo ? '<span class="listo">Listo</span>'
  : a.fecha_meta ? (a.fecha_meta < new Date().toLocaleDateString('sv-SE') ? 'Volver a pesar' : fecha(a.fecha_meta)) : '');
const promedio = (lista, clave) => {
  const v = lista.map((a) => a[clave]).filter((x) => x !== null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};

const dentroDe = (dias) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return d.toLocaleDateString('sv-SE');
};
const esVientre = (a) => listas.tiposVientre.includes(a.tipo);
const porParir = (a) => Boolean(a.parto_fecha) && a.parto_fecha <= dentroDe(30);
const partoProbable = (a) => (!a.parto_fecha ? ''
  : a.parto_desde ? `Desde el ${fecha(a.parto_fecha)}`
    : a.parto_fecha < dentroDe(-15) ? `<span class="problema">Pasada: ${fecha(a.parto_fecha)}</span>` : fecha(a.parto_fecha));
const estadoTexto = (a) => [a.estado, a.con_cria && 'con cría al pie'].filter(Boolean).join(', ');
const tieneEstado = (a, filtro) => (filtro === '*parir' ? porParir(a) : filtro === '*cria' ? a.con_cria : a.estado === filtro);

// Sanidad que toca repetir. Cada vacuna va por separado; el resto, por tratamiento.
const claveSanidad = (p) => (p.tratamiento === 'Vacuna' ? `Vacuna|${p.producto}` : p.tratamiento);
const nombreSanidad = (p) => [p.tratamiento, p.producto].filter(Boolean).join(' ');
const nombreClave = (clave) => clave.replace('|', ' ');
const toca = (p) => p.proxima <= dentroDe(30);
const vence = (f) => `<span class="${f < dentroDe(0) ? 'problema' : ''}">${f < dentroDe(0) ? 'Atrasada' : 'Toca'}: ${fecha(f)}</span>`;
const tieneSanidad = (a, filtro) => a.pendientes.some((p) => (filtro === '*atrasada' ? p.proxima < dentroDe(0)
  : toca(p) && (filtro === '*30' || claveSanidad(p) === filtro)));

function sanidadPorHacer(lista) {
  const grupos = new Map();
  for (const a of lista) {
    for (const p of a.pendientes.filter(toca)) {
      const g = grupos.get(claveSanidad(p)) ?? { clave: claveSanidad(p), cuantos: 0, proxima: p.proxima };
      g.cuantos += 1;
      if (p.proxima < g.proxima) g.proxima = p.proxima;
      grupos.set(g.clave, g);
    }
  }
  return [...grupos.values()].sort((x, y) => x.proxima.localeCompare(y.proxima));
}

const camposSanidad = () => `
  <div class="linea-form">
    <div class="campo"><label for="h-tratamiento">Tratamiento</label><select id="h-tratamiento" name="tratamiento" required>${opciones(listas.tratamientos, null, 'Elegir…')}</select></div>
    <div class="campo"><label for="h-producto">Producto o vacuna</label><input id="h-producto" name="producto" list="h-productos" maxlength="80" autocomplete="off">
      <datalist id="h-productos">${listas.productos.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></div>
  </div>
  <div class="linea-form">
    <div class="campo"><label for="h-dosis">Dosis (opcional)</label><input id="h-dosis" name="dosis" maxlength="80" autocomplete="off"></div>
    <div class="campo"><label for="h-fecha">Fecha</label><input id="h-fecha" name="fecha" type="date" value="${dentroDe(0)}" max="${dentroDe(0)}" required></div>
    <div class="campo"><label for="h-proxima">Próxima (opcional)</label><input id="h-proxima" name="proxima" type="date" min="${dentroDe(1)}"></div>
  </div>`;

// Busca una caravana escrita a mano o elegida de la lista con su color.
export function buscarEn(lista, valor, donde) {
  const escrito = normalizar(valor);
  if (!escrito) throw new Error('Escribí el número de caravana.');
  const hallados = lista.filter((a) => a.caravana === escrito || normalizar(nombrar(a)) === escrito);
  if (!hallados.length) throw new Error(`No hay ninguna caravana ${escrito} ${donde}.`);
  if (hallados.length > 1) throw new Error(`Hay más de una caravana ${escrito}: ${hallados.map(nombrar).join(', ')}. Elegí de la lista con su color.`);
  return hallados[0];
}

// Lo que importa mirar en cada sistema.
function indicadores(etapa, lista) {
  const cuantos = (...tipos) => lista.filter((a) => tipos.includes(a.tipo)).length;
  if (!conPesos(etapa)) {
    const estan = (estado) => num(lista.filter((a) => a.estado === estado).length);
    return [['Vientres', num(cuantos(...listas.tiposVientre))], ['Preñadas', estan('Preñada')], ['Vacías', estan('Vacía')],
      ['Por parir en 30 días', num(lista.filter(porParir).length)], ['Terneros', num(cuantos('Ternero'))]];
  }
  const peso = promedio(lista, 'peso'), ganancia = promedio(lista, 'ganancia');
  return [['Peso promedio', peso === null ? 'Sin pesar' : kilos(Math.round(peso))],
    ['Ganancia promedio', ganancia === null ? 'Faltan pesajes' : gramos(ganancia)],
    [etapa === 'Recría' ? 'Listos para engorde' : 'Listos para vender', listas.metas[etapa] ? num(lista.filter((a) => a.listo).length) : 'Sin meta']];
}

const faltanCampos = () => {
  if (Object.keys(listas.ubicaciones).length) return false;
  vista.innerHTML = `<h1>${esc(empresa.nombre)}</h1><div class="vacio"><p>Para empezar, cargá los campos y potreros de tu empresa.</p>
    <a class="boton principal" href="#/campos">Cargar campos</a></div>`;
  return true;
};

async function verInicioSimple() {
  const pesar = listas.etapas.filter(conPesos);
  vista.innerHTML = `
    <h1>Hola, ${esc(empresa.usuario.nombre)}</h1>
    <form class="busqueda-grande" role="search" id="buscar-grande">
      <label for="caravana-grande">Buscar un animal por su caravana</label>
      <div><input id="caravana-grande" inputmode="text" autocomplete="off" maxlength="30" placeholder="N.º de caravana">${botonCamara('caravana-grande')}<button class="principal">Buscar</button></div>
    </form>
    <nav class="atajos atajos-grandes" aria-label="Qué vas a hacer">
      <a class="boton principal" href="#/alta">Cargar animal<small>Compra o nacimiento</small></a>
      <a class="boton" href="#/audio">Cargar hablando<small>Pesos, tactos, vacunas</small></a>
      <a class="boton" href="#/tacto">Tacto<small>Preñada o vacía</small></a>
      ${pesar.map((e) => `<a class="boton" href="#/pesar/${aSlug(e)}">Pesar<small>${esc(e)}</small></a>`).join('')}
    </nav>
    <p class="tenue">Para vacunar o anotar un problema, buscá el animal y usá los botones de su ficha.</p>`;
  $('#buscar-grande').onsubmit = (ev) => {
    ev.preventDefault();
    $('#buscar').value = $('#caravana-grande').value;
    $('#buscador').requestSubmit();
  };
}

async function verInicio() {
  if (faltanCampos()) return;
  if (esSimple()) return verInicioSimple();
  const todos = await api('animales');
  const porHacer = sanidadPorHacer(todos);
  const textos = {
    'Reproducción': 'Vacas, toros y terneros al pie',
    'Recría': 'Del destete al peso de engorde',
    'Engorde': 'Terminación hasta la venta',
  };
  // Lo pendiente primero: es lo que hay que resolver y lo que se recuerda.
  const pendientes = [
    ...porHacer.map((g) => ({ texto: `<strong>${esc(nombreClave(g.clave))}</strong><br>${num(g.cuantos)} ${animales(g.cuantos)}. ${vence(g.proxima)}`,
      filtro: { sanidad: g.clave }, etapa: '', boton: 'Ver animales', rotulo: nombreClave(g.clave) })),
  ];
  const parir = todos.filter(porParir).length;
  if (parir) pendientes.push({ texto: `<strong>Por parir</strong><br>${num(parir)} ${parir === 1 ? 'vientre pare' : 'vientres paren'} en los próximos 30 días`,
    filtro: { estado: '*parir' }, etapa: 'Reproducción', boton: 'Ver vientres', rotulo: 'por parir' });
  for (const e of listas.etapas.filter(conPesos)) {
    const listos = todos.filter((a) => a.etapa === e && a.listo).length;
    if (listos) pendientes.push({ texto: `<strong>${e === 'Recría' ? 'Listos para engorde' : 'Listos para vender'}</strong><br>${num(listos)} ${animales(listos)} llegaron a la meta de ${esc(e)}`,
      filtro: {}, etapa: e, boton: 'Ver animales', rotulo: `listos en ${e}` });
  }
  const pesar = listas.etapas.filter(conPesos);
  vista.innerHTML = `
    <div class="cabecera">
      <h1>${esc(empresa.nombre)}</h1>
      <div class="acciones"><a class="boton" href="#/stock">Ver todo el rodeo (${num(todos.length)})</a></div>
    </div>
    ${pendientes.length ? `<section class="para-hacer" aria-labelledby="t-para-hacer"><h2 id="t-para-hacer">Para hacer</h2><ul class="lista">${pendientes.map((p, i) => `<li>
      <div>${p.texto}</div>
      <button data-pendiente="${i}" aria-label="${esc(p.boton)}: ${esc(p.rotulo)}">${esc(p.boton)}</button></li>`).join('')}</ul></section>` : ''}
    <nav class="atajos" aria-label="Trabajo de hoy">
      <a class="boton principal" href="#/alta">Cargar animal<small>Compra o nacimiento</small></a>
      <a class="boton" href="#/audio">Cargar hablando<small>Pesos, tactos, vacunas</small></a>
      <a class="boton" href="#/tacto">Tacto<small>Preñada o vacía</small></a>
      ${pesar.map((e) => `<a class="boton" href="#/pesar/${aSlug(e)}">Pesar<small>${esc(e)}</small></a>`).join('')}
    </nav>
    <div class="sistemas">${listas.etapas.map((e) => {
      const lista = todos.filter((a) => a.etapa === e);
      return `<section class="sistema"><a href="${linkStock(e)}">
          <h2>${esc(e)}</h2><p class="tenue">${textos[e]}</p>
          <p><span class="cantidad">${num(lista.length)}</span> ${animales(lista.length)}</p>
          <ul>${indicadores(e, lista).map(([n, v]) => `<li>${n} <strong>${v}</strong></li>`).join('')}</ul></a>
        ${e === 'Engorde' ? '<div class="pie"><div class="acciones"><a class="boton" href="#/costos">Calcular costos</a></div></div>' : ''}</section>`;
    }).join('')}</div>`;
  vista.querySelectorAll('[data-pendiente]').forEach((b) => {
    b.onclick = () => {
      const p = pendientes[b.dataset.pendiente];
      filtros = { ...p.filtro };
      etapaActual = p.etapa;
      location.hash = linkStock(p.etapa);
    };
  });
  vista.querySelectorAll('.atajos [href="#/alta"]').forEach((l) => l.addEventListener('click', () => { etapaActual = ''; }));
}

async function verStock(slug) {
  if (faltanCampos()) return;
  const etapa = listas.etapas.find((e) => aSlug(e) === slug) ?? '';
  // Cada sistema tiene otros tipos de animales: un filtro anterior lo mostraría vacío.
  if (etapa && etapa !== etapaActual) filtros = {};
  if (etapa) delete filtros.caravana;
  etapaActual = etapa;
  const rodeo = await api('animales');
  const todos = rodeo.filter((a) => !etapa || a.etapa === etapa);
  const solapas = `<nav class="solapas" aria-label="Sistemas">${['', ...listas.etapas].map((e) =>
    `<a href="${linkStock(e)}"${e === etapa ? ' aria-current="page"' : ''}>${esc(e || 'Todo el rodeo')}</a>`).join('')}</nav>`;
  if (rodeo.length && !todos.length) {
    const previa = listas.etapas[listas.etapas.indexOf(etapa) - 1];
    vista.innerHTML = `${solapas}<div class="vacio"><p>No hay animales en ${esc(etapa)}. ${previa ? `Marcá animales en ${esc(previa)} y pasalos acá, o cargá uno comprado.` : ''}</p>
      <div class="acciones">${previa ? `<a class="boton principal" href="${linkStock(previa)}">Ir a ${esc(previa)}</a>` : ''}<a class="boton" href="#/alta">Cargar animal</a></div></div>`;
    return;
  }
  if (!todos.length) {
    vista.innerHTML = `<h1>Stock</h1>
      <div class="vacio"><p>Todavía no hay animales cargados. Empezá por las vacas: después vas a poder vincular cada ternero con su madre.</p>
      <a class="boton principal" href="#/alta">Cargar el primer animal</a></div>`;
    return;
  }

  const select = (id, rotulo, contenido) =>
    `<div class="campo"><label for="f-${id}">${rotulo}</label><select id="f-${id}" data-filtro="${id}">${contenido}</select></div>`;
  const ubicaciones = `<option value="">Todas</option>` + Object.entries(listas.ubicaciones).map(([c, ps]) =>
    `<optgroup label="${esc(c)}"><option value="${esc(c)}">${esc(c)} (todo)</option>${
      ps.map((p) => `<option value="${esc(`${c}|${p}`)}">${esc(c)} / ${esc(p)}</option>`).join('')}</optgroup>`).join('');

  vista.innerHTML = `
    ${solapas}
    <p class="solo-impresion">${esc(empresa.nombre)}${etapa ? `, ${esc(etapa)}` : ''}, ${new Date().toLocaleDateString('es-AR')}</p>
    <div class="cabecera">
      <h1 class="total"><strong id="total"></strong> <span id="total-texto"></span></h1>
      <div class="acciones"><button id="limpiar">Quitar filtros</button>${conPesos(etapa) ? `<a class="boton principal" href="#/pesar/${aSlug(etapa)}">Pesar</a>${etapa === 'Engorde' ? '<a class="boton" href="#/costos">Calcular costos</a>' : ''}` : etapa ? '<a class="boton principal" href="#/tacto">Tacto</a>' : ''}<button id="imprimir">Imprimir</button><a class="boton" href="/api/stock.xlsx?empresa=${empresa.id}" download>Descargar stock completo</a></div>
    </div>
    ${etapa ? `<div class="indicadores"><dl>${indicadores(etapa, todos).map(([n, v]) => `<div><dt>${n}</dt><dd>${v}</dd></div>`).join('')}</dl>
      ${conPesos(etapa) ? `<form id="meta"><div class="campo"><label for="m-kilos">${etapa === 'Recría' ? 'Kilos para pasar a engorde' : 'Kilos para vender'}</label>
        <input id="m-kilos" name="kilos" type="number" min="50" max="1500" step="1" inputmode="numeric" value="${esc(listas.metas[etapa])}"></div><button>Guardar meta</button>${cajaError}</form>` : ''}</div>` : ''}
    <details class="caja-filtros" id="caja-filtros"><summary>Filtrar <span class="cuantos" id="n-filtros"></span></summary>
    <div class="filtros" role="group" aria-label="Filtros">
      ${select('ubicacion', 'Ubicación', ubicaciones)}
      ${select('color_caravana', 'Caravana', opciones(listas.coloresCaravana, null, 'Todas'))}
      ${select('tipo', 'Tipo', opciones(listas.tipos, null, 'Todos'))}
      ${etapa === 'Reproducción' ? select('estado', 'Estado', `<option value="">Todos</option><option value="*parir">Por parir en 30 días</option><option value="*cria">Con cría al pie</option><optgroup label="Vientres">${opciones(listas.estadosVientre)}</optgroup><optgroup label="Toros">${opciones(listas.estadosToro)}</optgroup>`) : ''}
      ${select('color', 'Color', opciones(listas.colores, null, 'Todos'))}
      ${select('raza', 'Raza', opciones(listas.razas, null, 'Todas'))}
      ${select('problema', 'Problemas', `<option value="">Todos los animales</option><option value="*">Con algún problema</option>${opciones(listas.problemas)}`)}
      ${select('sanidad', 'Sanidad', `<option value="">Todos los animales</option><option value="*atrasada">Atrasada</option><option value="*30">Toca en 30 días</option>${
        sanidadPorHacer(rodeo).map((g) => `<option value="${esc(g.clave)}">${esc(nombreClave(g.clave))}</option>`).join('')}`)}
    </div></details>
    <div id="resultado" class="seccion" style="gap:28px"></div>
    <dialog id="dlg-sanidad" aria-labelledby="sanidad-titulo"><form class="seccion" style="gap:16px">
      <h2 id="sanidad-titulo"></h2>${camposSanidad()}${cajaError}
      <div class="acciones"><button class="principal">Registrar</button><button type="button" id="sanidad-no">Cancelar</button></div></form></dialog>
    <dialog id="dlg-servicio" aria-labelledby="servicio-titulo"><form class="seccion" style="gap:16px">
      <h2 id="servicio-titulo"></h2>${camposServicio(rodeo)}
      <div class="campo"><label for="s-fecha">Fecha</label><input id="s-fecha" name="fecha" type="date" value="${dentroDe(0)}" max="${dentroDe(0)}" required><small>Con toro a campo, el día que entró al lote.</small></div>
      ${cajaError}<div class="acciones"><button class="principal">Registrar servicio</button><button type="button" id="servicio-no">Cancelar</button></div></form></dialog>
    <dialog id="dlg-mover" aria-labelledby="mover-titulo"><form class="seccion" style="gap:16px">
      <h2 id="mover-titulo"></h2><p id="mover-desde"></p>
      <div class="campo"><label for="g-ubicacion">Campo y potrero</label><select id="g-ubicacion" name="ubicacion" required>${opcionesUbicacion('', 'Elegir…')}</select></div>
      <label class="tilde" id="c-al-pie"><input type="checkbox" name="alPie" checked> <span id="al-pie-texto"></span></label>
      ${cajaError}<div class="acciones"><button class="principal">Mover</button><button type="button" data-cerrar>Cancelar</button></div></form></dialog>
    <dialog id="dlg-modificar" class="modificar-grupo" aria-labelledby="modificar-titulo"><form class="seccion" style="gap:16px">
      <h2 id="modificar-titulo"></h2><p>Completá solo lo que quieras cambiar. Se aplica a todos los marcados.</p>
      <div class="grilla">
        ${[['tipo', 'Tipo', listas.tipos], ['raza', 'Raza', listas.razas], ['color', 'Color del animal', listas.colores], ['color_caravana', 'Color de la caravana', listas.coloresCaravana]].map(([c, r, l]) =>
    `<div class="campo"><label for="g-${c}">${r}</label><select id="g-${c}" name="${c}">${opciones(l, null, 'No cambiar')}</select></div>`).join('')}
        <div class="campo"><label for="g-padre">Caravana del padre</label><input id="g-padre" name="padre" list="g-toros" maxlength="45" autocomplete="off" placeholder="No cambiar">
          <datalist id="g-toros">${rodeo.filter((t) => t.tipo === 'Toro').map((t) => `<option value="${esc(nombrar(t))}">${esc(t.raza)}</option>`).join('')}</datalist></div>
        <div class="campo"><label for="g-nacimiento">Fecha de nacimiento</label><input id="g-nacimiento" name="fecha_nacimiento" type="date" max="${dentroDe(0)}"></div>
        <div class="campo"><label for="g-origen">Origen de compra</label><input id="g-origen" name="origen" maxlength="200" autocomplete="off" placeholder="No cambiar"></div>
        <div class="campo"><label for="g-compra">Fecha de compra</label><input id="g-compra" name="fecha_compra" type="date" max="${dentroDe(0)}"></div>
      </div>
      <div class="campo"><label for="g-detalles">Agregar a los detalles</label><textarea id="g-detalles" name="detalles" rows="2" maxlength="1000"></textarea><small>Se suma a lo que ya tenga anotado cada animal.</small></div>
      ${cajaError}<div class="acciones"><button class="principal">Guardar cambios</button><button type="button" data-cerrar>Cancelar</button></div></form></dialog>`;

  const marcados = new Set();
  let lista = [];
  const pintar = () => {
    marcados.clear();
    vista.querySelectorAll('[data-filtro]').forEach((s) => { s.value = filtros[s.dataset.filtro] ?? ''; });
    const { campo, potrero } = separarUbicacion(filtros.ubicacion ?? '');
    lista = todos.filter((a) =>
      (!filtros.caravana || a.caravana.includes(filtros.caravana)) &&
      (!campo || a.campo === campo) && (!potrero || a.potrero === potrero) &&
      (!filtros.color_caravana || a.color_caravana === filtros.color_caravana) &&
      (!filtros.tipo || a.tipo === filtros.tipo) &&
      (!filtros.estado || tieneEstado(a, filtros.estado)) &&
      (!filtros.sanidad || tieneSanidad(a, filtros.sanidad)) &&
      (!filtros.color || a.color === filtros.color) &&
      (!filtros.raza || a.raza === filtros.raza) &&
      (!filtros.problema || (filtros.problema === '*' ? a.problemas.length : a.problemas.includes(filtros.problema))));
    const hayFiltro = Object.values(filtros).some(Boolean);
    $('#total').textContent = lista.length.toLocaleString('es-AR');
    $('#total-texto').textContent = animales(lista.length) +
      (filtros.caravana ? ` con "${filtros.caravana}" en la caravana` : '') +
      (hayFiltro ? `, de ${todos.length.toLocaleString('es-AR')} en total` : etapa ? ` en ${etapa}` : ' en stock');
    $('#limpiar').hidden = !hayFiltro;
    const activos = Object.entries(filtros).filter(([c, v]) => v && c !== 'caravana').length;
    $('#n-filtros').textContent = activos ? num(activos) : '';
    if (activos) $('#caja-filtros').open = true;
    $('#resultado').innerHTML = lista.length ? resultadoStock(lista, etapa) :
      `<div class="vacio"><p>Ningún animal coincide con ${filtros.caravana ? `la caravana ${esc(filtros.caravana)}` : 'estos filtros'}.</p>
      ${filtros.caravana ? `<a class="boton" href="#/alta/${encodeURIComponent(filtros.caravana)}">Cargar la caravana ${esc(filtros.caravana)}</a>` : ''}</div>`;
  };

  vista.querySelectorAll('[data-filtro]').forEach((s) => s.addEventListener('change', () => {
    filtros[s.dataset.filtro] = s.value;
    pintar();
  }));
  $('#limpiar').onclick = () => { filtros = {}; $('#buscar').value = ''; pintar(); };
  $('#imprimir').onclick = () => window.print();
  const actualizarSeleccion = () => {
    $('#seleccion').hidden = !marcados.size;
    $('#cuantos').textContent = `${num(marcados.size)} ${marcados.size === 1 ? 'animal marcado' : 'animales marcados'}`;
    $('#marcar-todos').checked = marcados.size === lista.length;
    $('#marcar-todos').indeterminate = marcados.size > 0 && marcados.size < lista.length;
    const hayTerneros = lista.some((a) => marcados.has(a.id) && a.tipo === 'Ternero');
    $('#c-tipo-pase').hidden = !hayTerneros || $('#pase-etapa').value === 'Reproducción';
    $('#dar-servicio').hidden = etapa !== 'Reproducción' || !vientresMarcados().length;
  };
  const vientresMarcados = () => lista.filter((a) => marcados.has(a.id) && esVientre(a));
  const sanidad = $('#dlg-sanidad');
  $('#sanidad-no').onclick = () => sanidad.close();
  alEnviar($('form', sanidad), async (f) => {
    const { registrados, salteados } = await api('sanidad', 'POST', { ids: [...marcados], ...Object.fromEntries(f) });
    sanidad.close();
    listas = await api('listas');
    // Los que se acaban de tratar ya no cumplen el filtro de pendientes.
    delete filtros.sanidad;
    await verStock(slug);
    avisar(`${nombreSanidad(Object.fromEntries(f))} en ${num(registrados)} ${animales(registrados)}${salteados.length ? `. ${num(salteados.length)} sin registrar: ${salteados[0]}` : ''}`);
  });
  const servicio = $('#dlg-servicio');
  $('#servicio-no').onclick = () => servicio.close();
  alEnviar($('form', servicio), async (f) => {
    const { registrados, salteados } = await api('eventos', 'POST', { ids: vientresMarcados().map((a) => a.id), tipo: 'Servicio', ...Object.fromEntries(f) });
    servicio.close();
    await verStock(slug);
    avisar(`Servicio registrado en ${num(registrados)} ${animales(registrados)}${salteados.length ? `. ${num(salteados.length)} sin registrar: ${salteados[0]}` : ''}`);
  });
  // Mover y modificar por grupo.
  const losMarcados = () => lista.filter((a) => marcados.has(a.id));
  // Terneros al pie de las madres marcadas, que quedaron sin marcar.
  const terneroAlPie = () => {
    const madres = new Set(vientresMarcados().map(nombrar));
    return rodeo.filter((a) => a.tipo === 'Ternero' && a.etapa === 'Reproducción' && !marcados.has(a.id) && madres.has(a.madre));
  };
  const mover = $('#dlg-mover'), modificar = $('#dlg-modificar');
  for (const d of [mover, modificar]) $('[data-cerrar]', d).onclick = () => d.close();
  const abrirGrupo = (d) => {
    $('form', d).reset();
    $('.error', d).hidden = true;
    d.showModal();
  };
  const abrirMover = () => {
    const n = marcados.size, crias = terneroAlPie().length;
    const lugares = losMarcados().map((a) => `${a.campo} / ${a.potrero}`);
    const desde = [...new Set(lugares)].map((l) => `${l} (${num(lugares.filter((x) => x === l).length)})`);
    $('#mover-titulo').textContent = `Mover ${num(n)} ${animales(n)}`;
    $('#mover-desde').textContent = `Hoy: ${desde.join(', ')}.`;
    $('#c-al-pie').hidden = !crias;
    $('#al-pie-texto').textContent = crias === 1 ? 'Llevar también al ternero al pie, que no está marcado' : `Llevar también a los ${num(crias)} terneros al pie, que no están marcados`;
    abrirGrupo(mover);
  };
  const abrirModificar = () => {
    $('#modificar-titulo').textContent = `Modificar ${num(marcados.size)} ${animales(marcados.size)}`;
    abrirGrupo(modificar);
  };
  alEnviar($('form', mover), async (f) => {
    const cambios = separarUbicacion(f.get('ubicacion'));
    const ids = [...marcados, ...(f.has('alPie') ? terneroAlPie().map((a) => a.id) : [])];
    const { cambiados } = await api('grupo', 'POST', { ids, cambios });
    mover.close();
    await verStock(slug);
    avisar(cambiados ? `${num(cambiados)} ${animales(cambiados)} ${cambiados === 1 ? 'pasó' : 'pasaron'} a ${cambios.campo} / ${cambios.potrero}` : 'Ya estaban en ese potrero');
  });
  alEnviar($('form', modificar), async (f) => {
    const cambios = Object.fromEntries([...f].map(([c, v]) => [c, v.trim()]).filter(([, v]) => v));
    const { cambiados } = await api('grupo', 'POST', { ids: [...marcados], cambios });
    modificar.close();
    await verStock(slug);
    avisar(cambiados ? `${num(cambiados)} ${animales(cambiados)} con los datos nuevos` : 'Ya tenían esos datos');
  });
  $('#resultado').addEventListener('change', (ev) => {
    if (ev.target.id === 'marcar-todos') {
      marcados.clear();
      if (ev.target.checked) lista.forEach((a) => marcados.add(a.id));
      vista.querySelectorAll('[data-marcar]').forEach((c) => { c.checked = ev.target.checked; });
    } else if (ev.target.dataset.marcar) {
      const id = Number(ev.target.dataset.marcar);
      if (ev.target.checked) marcados.add(id); else marcados.delete(id);
    }
    actualizarSeleccion();
  });
  $('#resultado').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const boton = ev.target.querySelector('button');
    const destino = $('#pase-etapa').value, actualizarTipo = $('#pase-tipo').checked;
    const pasar = async (caravanas) => {
      const { pasados } = await api('pases', 'POST', { ids: [...marcados], etapa: destino, actualizarTipo, ...(caravanas && { caravanas }) });
      filtros = {};
      await verStock(slug);
      avisar(`${num(pasados)} ${animales(pasados)} ${pasados === 1 ? 'pasó' : 'pasaron'} a ${destino}`);
    };
    const sinPropia = destino === 'Reproducción' ? [] : lista.filter((a) => marcados.has(a.id) && a.etapa !== destino && usaLaDeLaMadre(a));
    if (sinPropia.length) return pedirCaravanas(sinPropia, pasar);
    boton.disabled = true;
    try {
      await pasar();
    } catch (e) {
      boton.disabled = false;
      avisar(e.message);
    }
  });
  if ($('#meta')) {
    alEnviar($('#meta'), async (f) => {
      listas.metas = await api('metas', 'PUT', { etapa, kilos: f.get('kilos') });
      await verStock(slug);
      avisar(listas.metas[etapa] ? 'Meta guardada' : 'Meta quitada');
    });
  }
  $('#resultado').onclick = (ev) => {
    if (ev.target.id === 'mover-grupo') return abrirMover();
    if (ev.target.id === 'modificar-grupo') return abrirModificar();
    if (ev.target.id === 'dar-sanidad') {
      $('#sanidad-titulo').textContent = `Sanidad para ${num(marcados.size)} ${animales(marcados.size)}`;
      // Si se llegó desde un aviso, ya se sabe qué se va a aplicar.
      if (filtros.sanidad && !filtros.sanidad.startsWith('*')) {
        const [tratamiento, producto = ''] = filtros.sanidad.split('|');
        $('#h-tratamiento').value = tratamiento;
        $('#h-producto').value = producto;
      }
      $('.error', sanidad).hidden = true;
      sanidad.showModal();
      return;
    }
    if (ev.target.id === 'dar-servicio') {
      const n = vientresMarcados().length;
      $('#servicio-titulo').textContent = `Servicio para ${num(n)} ${n === 1 ? 'vientre' : 'vientres'}`;
      $('.error', servicio).hidden = true;
      servicio.showModal();
      return;
    }
    const b = ev.target.closest('[data-ubicacion]');
    if (b) {
      filtros.ubicacion = b.dataset.ubicacion;
      pintar();
      $('#caja-filtros').open = true;
      $('#f-ubicacion').focus();
    }
  };
  pintar();
}

const camposServicio = (todos) => `
  <div class="campo"><label for="s-metodo">Cómo</label><select id="s-metodo" name="metodo" required>${opciones(listas.metodosServicio)}</select></div>
  <div class="campo"><label for="s-toro">Toro (opcional)</label><input id="s-toro" name="toro" list="s-toros" maxlength="45" autocomplete="off">
    <datalist id="s-toros">${todos.filter((t) => t.tipo === 'Toro').map((t) => `<option value="${esc(nombrar(t))}">${esc(t.raza)}${t.estado === 'No apto' ? ', no apto' : ''}</option>`).join('')}</datalist></div>`;

function resultadoStock(lista, etapa) {
  const repro = etapa === 'Reproducción';
  const tipos = listas.tipos.filter((t) => lista.some((a) => a.tipo === t));
  const pesos = conPesos(etapa);
  const destinos = listas.etapas.filter((e) => e !== etapa);
  const sugerida = listas.etapas[listas.etapas.indexOf(etapa) + 1] ?? destinos[0];
  const celda = (n) => `<td${n ? '' : ' class="cero"'}>${n}</td>`;
  const fila = (grupo) => tipos.map((t) => celda(grupo.filter((a) => a.tipo === t).length)).join('') + celda(grupo.length);
  const nombre = (texto, valor) => `<th scope="row"><button class="enlace" data-ubicacion="${esc(valor)}">${esc(texto)}</button></th>`;

  const cuerpo = Object.entries(listas.ubicaciones).map(([campo, potreros]) => {
    const delCampo = lista.filter((a) => a.campo === campo);
    return `<tbody><tr class="campo-fila">${nombre(campo, campo)}${fila(delCampo)}</tr>${potreros.map((p) =>
      `<tr class="potrero">${nombre(p, `${campo}|${p}`)}${fila(delCampo.filter((a) => a.potrero === p))}</tr>`).join('')}</tbody>`;
  }).join('');

  const resumen = (titulo, opcionesLista, clave) => `
    <section class="seccion"><h2>${titulo}</h2><div class="tabla"><table class="matriz"><tbody>${
      opcionesLista.map((o) => `<tr><th scope="row">${esc(o)}</th>${celda(lista.filter((a) => a[clave] === o).length)}</tr>`).join('')
    }</tbody></table></div></section>`;

  return `
    <section class="seccion"><h2>Animales</h2>
      <div class="tabla"><table>
        <thead><tr><th class="marca"><input type="checkbox" id="marcar-todos" aria-label="Marcar todos"></th><th scope="col">Caravana</th><th scope="col">Tipo</th>${
          pesos ? '<th scope="col" class="num">Peso</th><th scope="col" class="num">Ganancia</th><th scope="col">Llega a la meta</th>' : ''}${
          repro ? '<th scope="col">Estado</th><th scope="col">Parto probable</th>' : ''}${
          etapa ? '' : '<th scope="col">Sistema</th>'}<th scope="col">Ubicación</th><th scope="col">Color</th><th scope="col">Raza</th><th scope="col">Problemas</th></tr></thead>
        <tbody>${lista.slice(0, MAX_FILAS).map((a) => `<tr><td class="marca"><input type="checkbox" data-marcar="${a.id}" aria-label="Marcar ${esc(nombrar(a))}"></td><td>${chapaYColor(a)}</td>
          <td>${esc(a.tipo)}${a.tipo === 'Ternero' ? ` (${esc(a.sexo.toLowerCase())})` : ''}</td>${
            pesos ? `<td class="num">${a.peso === null ? '<span class="tenue">Sin pesar</span>' : kilos(a.peso)}</td><td class="num">${a.ganancia === null ? '' : gramos(a.ganancia)}</td><td>${llegada(a)}</td>` : ''}${
            repro ? `<td>${a.estado ? `<span class="estado" data-estado="${esc(a.estado)}">${esc(estadoTexto(a))}</span>` : ''}</td><td>${partoProbable(a)}</td>` : ''}${
            etapa ? '' : `<td>${esc(a.etapa)}</td>`}
          <td>${esc(a.campo)} / ${esc(a.potrero)}</td><td>${esc(a.color)}</td><td>${esc(a.raza)}</td>
          <td class="problema">${esc(a.problemasTexto)}</td></tr>`).join('')}</tbody>
      </table></div>
      ${lista.length > MAX_FILAS ? `<p class="tenue">Se muestran los primeros ${MAX_FILAS}. Usá los filtros para achicar la lista; los totales cuentan todos.</p>` : ''}
      <form class="seleccion" id="seleccion" hidden>
        <strong id="cuantos" aria-live="polite"></strong>
        <label for="pase-etapa">Pasar a</label><select id="pase-etapa">${opciones(destinos, sugerida)}</select>
        <label class="tilde" id="c-tipo-pase"><input type="checkbox" id="pase-tipo" checked> Terneros: machos a Novillito, hembras a Vaquillona</label>
        <button class="principal">Pasar</button>
        <button type="button" id="mover-grupo">Mover de potrero</button>
        <button type="button" id="modificar-grupo">Modificar datos</button>
        <button type="button" id="dar-sanidad">Registrar sanidad</button>
        <button type="button" id="dar-servicio" hidden>Registrar servicio</button>
      </form>
    </section>
    <section class="seccion"><h2>Dónde están</h2>
      <div class="tabla"><table class="matriz">
        <thead><tr><th scope="col">Campo y potrero</th>${tipos.map((t) => `<th scope="col">${esc(t)}</th>`).join('')}<th scope="col">Total</th></tr></thead>
        ${cuerpo}
        <tfoot><tr><th scope="row">Total</th>${fila(lista)}</tr></tfoot>
      </table></div>
    </section>
    <div class="resumenes">${resumen('Por color', listas.colores, 'color')}${resumen('Por raza', listas.razas, 'raza')}</div>
`;
}

/* ---------- Pesar ---------- */

// Pensado para la manga: caravana, Enter, kilos, Enter, siguiente.
async function verPesar(slug) {
  const etapa = listas.etapas.find((e) => aSlug(e) === slug) ?? 'Engorde';
  etapaActual = etapa;
  const lista = (await api('animales')).filter((a) => a.etapa === etapa);
  const hoy = new Date().toLocaleDateString('sv-SE');
  const hechos = [];
  vista.innerHTML = `
    <h1>Pesar en ${esc(etapa)}</h1>
    <form class="seccion pesada" style="max-width:640px">
      <div class="linea-form">
        <div class="campo"><label for="p-caravana">Caravana</label><div class="con-camara"><input id="p-caravana" list="p-lista" autocomplete="off" maxlength="45" enterkeyhint="next">${botonCamara('p-caravana')}</div>
          <datalist id="p-lista">${lista.map((a) => `<option value="${esc(nombrar(a))}">`).join('')}</datalist></div>
        <div class="campo"><label for="p-kilos">Kilos</label><input id="p-kilos" type="number" min="5" max="2000" step="0.1" inputmode="decimal" enterkeyhint="done"></div>
        <div class="campo"><label for="p-dia">Fecha</label><input id="p-dia" type="date" value="${hoy}" max="${hoy}" required></div>
      </div>${cajaError}
      <div class="acciones"><button class="principal">Guardar peso</button><a class="boton" href="${linkStock(etapa)}">Terminar</a></div>
    </form>
    <section class="seccion" id="hechos" hidden></section>`;

  alEnviar($('form', vista), async () => {
    const a = buscarEn(lista, $('#p-caravana').value, `en ${etapa}`);
    if (!$('#p-kilos').value) {
      $('#p-kilos').focus();
      return;
    }
    const f = await api(`animales/${a.id}/pesajes`, 'POST', { kilos: $('#p-kilos').value, fecha: $('#p-dia').value });
    const previo = hechos.findIndex((h) => h.id === f.id);
    if (previo >= 0) hechos.splice(previo, 1);
    hechos.unshift(f);
    $('#hechos').hidden = false;
    $('#hechos').innerHTML = `<h2>${num(hechos.length)} ${hechos.length === 1 ? 'pesado' : 'pesados'}, promedio ${kilos(Math.round(promedio(hechos, 'peso')))}</h2>
      <div class="tabla"><table><thead><tr><th scope="col">Caravana</th><th scope="col" class="num">Peso</th><th scope="col" class="num">Ganancia</th><th scope="col">Llega a la meta</th></tr></thead>
      <tbody>${hechos.map((h) => `<tr><td>${chapaYColor(h)}</td><td class="num">${kilos(h.peso)}</td><td class="num">${h.ganancia === null ? '' : gramos(h.ganancia)}</td><td>${llegada(h)}</td></tr>`).join('')}</tbody></table></div>`;
    $('#p-caravana').value = '';
    $('#p-kilos').value = '';
    $('#p-caravana').focus();
  });
  $('#p-caravana').focus();
}

/* ---------- Tacto ---------- */

// En la manga: caravana, Enter, meses (0 si está vacía), Enter, siguiente.
async function verTacto() {
  etapaActual = 'Reproducción';
  const lista = (await api('animales')).filter((a) => a.etapa === 'Reproducción' && esVientre(a));
  const hoy = dentroDe(0);
  const hechos = new Map();
  vista.innerHTML = `
    <h1>Tacto</h1>
    <form class="seccion pesada" style="max-width:640px">
      <div class="linea-form">
        <div class="campo"><label for="t-caravana">Caravana</label><div class="con-camara"><input id="t-caravana" list="t-lista" autocomplete="off" maxlength="45" enterkeyhint="next">${botonCamara('t-caravana')}</div>
          <datalist id="t-lista">${lista.map((a) => `<option value="${esc(nombrar(a))}">${esc(estadoTexto(a))}</option>`).join('')}</datalist></div>
        <div class="campo"><label for="t-meses">Meses de preñez (0 si está vacía)</label><input id="t-meses" type="number" min="0" max="9" step="0.5" inputmode="decimal" enterkeyhint="done"></div>
        <div class="campo"><label for="t-dia">Fecha</label><input id="t-dia" type="date" value="${hoy}" max="${hoy}" required></div>
      </div>
      <p id="t-estado" class="tenue">Los meses son opcionales: sirven para calcular el parto.</p>${cajaError}
      <div class="acciones"><button class="principal" value="Preñada">Preñada</button><button value="Vacía">Vacía</button><a class="boton" href="${linkStock('Reproducción')}">Terminar</a></div>
    </form>
    <section class="seccion" id="hechos" hidden></section>`;
  const numero = $('#t-caravana'), meses = $('#t-meses'), error = $('.error', vista);

  numero.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    try {
      const a = buscarEn(lista, numero.value, 'entre los vientres de Reproducción');
      error.hidden = true;
      $('#t-estado').textContent = `${nombrar(a)}, ${a.tipo}. Antes: ${estadoTexto(a).toLowerCase()}.`;
      meses.focus();
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    }
  });
  alEnviar($('form', vista), async (_, boton) => {
    const a = buscarEn(lista, numero.value, 'entre los vientres de Reproducción');
    const resultado = boton?.value === 'Vacía' || Number(meses.value || 1) === 0 ? 'Vacía' : 'Preñada';
    await api('eventos', 'POST', { ids: [a.id], tipo: 'Tacto', fecha: $('#t-dia').value, resultado, meses: resultado === 'Preñada' ? meses.value : '' });
    const f = await api(`animales/${a.id}`);
    hechos.delete(a.id);
    hechos.set(a.id, { ...f, resultado });
    const todos = [...hechos.values()].reverse();
    const prenadas = todos.filter((h) => h.resultado === 'Preñada').length;
    $('#hechos').hidden = false;
    $('#hechos').innerHTML = `<h2>${num(todos.length)} ${todos.length === 1 ? 'tactada' : 'tactadas'}: ${num(prenadas)} preñadas (${num(prenadas / todos.length * 100)} %)</h2>
      <div class="tabla"><table><thead><tr><th scope="col">Caravana</th><th scope="col">Tacto</th><th scope="col">Parto probable</th></tr></thead>
      <tbody>${todos.map((h) => `<tr><td>${chapaYColor(h)}</td><td>${h.resultado}</td><td>${partoProbable(h)}</td></tr>`).join('')}</tbody></table></div>`;
    numero.value = '';
    meses.value = '';
    $('#t-estado').textContent = `${nombrar(a)} guardada.`;
    numero.focus();
  });
  numero.focus();
}

/* ---------- Ficha ---------- */

// Vientres y toros: estado, carga de eventos e historia.
function seccionReproductiva(a, hoy) {
  const toro = a.tipo === 'Toro';
  if (!a.eventos.length && !toro && !esVientre(a)) return '';
  const detalle = (e) => [e.resultado, e.metodo && (e.metodo === 'Toro' ? 'con toro' : 'por inseminación'), e.toro,
    e.meses && `${num(e.meses, 1)} ${e.meses === 1 ? 'mes' : 'meses'}`].filter(Boolean).join(', ');
  const carga = !a.baja_motivo && (toro || esVientre(a));
  return `<section class="seccion"><h2>${toro ? 'Aptitud' : 'Estado reproductivo'}</h2>
    ${a.estado ? `<p class="tipo"><span class="estado" data-estado="${esc(a.estado)}">${esc(estadoTexto(a))}</span></p>` : ''}
    ${a.parto_fecha ? `<p>Parto probable: ${partoProbable(a)}</p>` : ''}
    ${a.eventos.length ? `<ul class="lista">${a.eventos.toReversed().map((e) => `<li><div><strong>${esc(e.tipo === 'Aborto' ? 'Pérdida de preñez' : e.tipo)}</strong> <span class="tenue">${fecha(e.fecha)}</span>${
      detalle(e) ? `<br>${esc(detalle(e))}` : ''}${e.crias?.length ? `<br>${e.crias.map(chapa).join(' ')}` : ''}</div>
      ${a.baja_motivo ? '' : `<div class="acciones">${e.tipo === 'Parto' && e.resultado === 'Cría viva' && !e.crias.length ? `<button data-cria="${e.id}">Cargar la cría</button>` : ''}${
        e.id ? `<button class="enlace" data-quitar-evento="${e.id}" aria-label="Borrar ${esc(e.tipo)} del ${fecha(e.fecha)}">Borrar</button>` : ''}</div>`}</li>`).join('')}</ul>` : ''}
    ${carga ? `<form id="evento" class="seccion"><div class="linea-form">
        <div class="campo"><label for="r-tipo">Registrar</label><select id="r-tipo" name="tipo" required>${toro ? '<option>Revisación</option>'
          : '<option value="">Elegir…</option><option>Servicio</option><option>Tacto</option><option>Parto</option><option value="Aborto">Pérdida de preñez</option>'}</select></div>
        <div class="campo"><label for="r-fecha">Fecha</label><input id="r-fecha" name="fecha" type="date" value="${hoy}" max="${hoy}" required></div></div>
      <div class="linea-form" id="r-extra"></div>${cajaError}
      <div><button class="principal">Guardar</button></div></form>` : ''}
  </section>`;
}

async function prepararEvento(a) {
  const extra = $('#r-extra'), tipo = $('#r-tipo');
  const resultado = (rotulo, ...lista) => `<div class="campo"><label for="r-resultado">${rotulo}</label><select id="r-resultado" name="resultado" required>${opciones(lista, null, 'Elegir…')}</select></div>`;
  const toros = esVientre(a) ? await api('animales') : [];
  const ajustar = () => {
    extra.innerHTML = {
      Servicio: camposServicio(toros),
      Tacto: `${resultado('Resultado', 'Preñada', 'Vacía')}<div class="campo" id="c-meses" hidden><label for="r-meses">Meses de preñez (opcional)</label><input id="r-meses" name="meses" type="number" min="1" max="9" step="0.5" inputmode="decimal"></div>`,
      Parto: resultado('Cría', 'Cría viva', 'Cría muerta'),
      'Revisación': resultado('Resultado', 'Apto', 'No apto'),
    }[tipo.value] ?? '';
    extra.hidden = !extra.innerHTML;
    if (tipo.value === 'Tacto') $('#r-resultado').onchange = (ev) => { $('#c-meses').hidden = ev.target.value !== 'Preñada'; };
  };
  tipo.onchange = ajustar;
  ajustar();
}

async function verFicha(id) {
  pintarFicha(await api(`animales/${id}`));
}

function pintarFicha(a) {
  const hoy = new Date().toLocaleDateString('sv-SE');
  const activos = a.problemas.filter((p) => !p.resuelto);
  const deBaja = Boolean(a.baja_motivo);
  const nacimiento = [fecha(a.fecha_nacimiento), a.peso_nacer && kilos(a.peso_nacer)].filter(Boolean).join(', ');
  const sinDato = (t) => `<span class="tenue">${t}</span>`;
  const compra = [a.origen, fecha(a.fecha_compra)].filter(Boolean).join(', ');
  const dato = (n, v) => `<div><dt>${n}</dt><dd>${v}</dd></div>`;
  const porDestetar = a.tipo === 'Ternero' && a.etapa === 'Reproducción';
  document.title = `Caravana ${a.caravana}`;

  vista.innerHTML = `
    <div class="ficha-cabecera">
      <div class="etiqueta" data-caravana="${esc(a.color_caravana)}"><h1><span class="oculto">Caravana </span>${esc(a.caravana)}</h1></div>
      <div>
        <p class="tipo">${esc(a.tipo)}</p>
        <p>${deBaja ? 'Último sistema: ' : ''}${esc(a.etapa)}</p>
        <p>${deBaja ? 'Última ubicación: ' : ''}${esc(a.campo)} / ${esc(a.potrero)}</p>
        ${activos.length ? `<p class="problema">${activos.map((p) => esc(p.problema)).join(', ')}</p>` : ''}
      </div>
      ${deBaja ? '' : `<div class="acciones">
        <a class="boton" href="#/editar/${a.id}">Editar datos</a>
      </div>`}
    </div>
    ${deBaja ? '' : `<div class="rapidas" role="group" aria-label="Qué hacer con la caravana ${esc(a.caravana)}">
      <button class="principal" data-ir="pesaje">Pesar</button><button data-ir="sanidad">Sanidad</button>
      <button data-ir="mover">Mover</button><button data-ir="pasar">${porDestetar ? 'Destetar' : 'Pasar de sistema'}</button><button data-ir="problema">Problema</button>
    </div>`}
    ${deBaja ? `<div class="baja"><p><strong>${a.baja_motivo === 'Venta' ? `Vendido el ${fecha(a.baja_fecha)} con ${kilos(a.baja_kilos)}` : `Murió el ${fecha(a.baja_fecha)}`}</strong><br>Ya no cuenta en el stock.</p>
      <button id="deshacer-baja">Volver al stock</button></div>` : ''}
    <div class="ficha">
      <section class="seccion"><h2>Datos</h2><dl>
        ${dato('Caravana', a.color_caravana ? esc(a.color_caravana) : sinDato('Sin color cargado'))}
        ${dato('Sexo', esc(a.sexo))}
        ${dato('Color', esc(a.color))}
        ${dato('Raza', esc(a.raza))}
        ${a.detalles ? dato('Detalles', `<span class="detalles">${esc(a.detalles)}</span>`) : ''}
        ${dato('Compra', compra ? esc(compra) : '<span class="tenue">Sin datos de compra</span>')}
        ${a.pases.length ? dato('Recorrido', [a.pases[0].de, ...a.pases.map((p) => `${p.a} (${fecha(p.fecha)})`)].map(esc).join(' → ')) : ''}
        ${dato('Nacimiento', nacimiento ? esc(nacimiento) : sinDato('Sin registrar'))}
        ${dato('Padre', a.padre ? chapa(a.padre) : sinDato('Sin registrar'))}
        ${dato('Madre', a.madre ? chapa(a.madre) : '<span class="tenue">Sin registrar</span>')}
        ${dato('Hijos', a.hijos.length ? a.hijos.map(chapa).join('') : '<span class="tenue">Ninguno registrado</span>')}
      </dl></section>
      <div class="seccion" style="gap:32px">
        ${seccionReproductiva(a, hoy)}
        ${deBaja ? '' : `<form class="seccion" id="mover"><h2>Mover</h2>
          <div class="linea-form">
            <div class="campo"><label for="destino">Campo y potrero</label><select id="destino" name="ubicacion">${opcionesUbicacion(`${a.campo}|${a.potrero}`)}</select></div>
            <button class="principal">Mover</button>
          </div>${cajaError}
        </form>`}
        ${deBaja ? '' : `<form class="seccion" id="pasar"><h2>${porDestetar ? 'Destetar o pasar de sistema' : 'Pasar de sistema'}</h2>
          <div class="linea-form">
            <div class="campo"><label for="destino-etapa">Sistema</label><select id="destino-etapa" name="etapa">${opciones(listas.etapas.filter((e) => e !== a.etapa), listas.etapas[listas.etapas.indexOf(a.etapa) + 1])}</select></div>
            ${usaLaDeLaMadre(a) ? '' : '<button class="principal">Pasar</button>'}
          </div>
          ${usaLaDeLaMadre(a) ? `<div id="destete" class="seccion"><p>Hoy usa la caravana de su madre. Al destetar necesita la suya; el vínculo con la madre se conserva.</p>
            <div class="linea-form">${camposCaravanaNueva(a, 'caravana-nueva')}</div></div>` : ''}
          ${a.tipo === 'Ternero' ? `<label class="tilde"><input type="checkbox" name="actualizarTipo" checked> Cambiar el tipo a ${a.sexo === 'Macho' ? 'Novillito' : 'Vaquillona'}, salvo en Reproducción</label>` : ''}${cajaError}
          ${usaLaDeLaMadre(a) ? '<div><button class="principal">Destetar</button></div>' : ''}
        </form>`}
        <section class="seccion"><h2>Pesajes</h2>
          ${a.peso === null ? '<p class="tenue">Sin pesajes registrados.</p>' : `<p>${[a.ganancia === null ? '' : `Ganancia: ${gramos(a.ganancia)}`, a.listo ? '<span class="listo">Llegó a la meta</span>' : a.fecha_meta ? `Llega a la meta: ${fecha(a.fecha_meta)}` : ''].filter(Boolean).join('. ')}</p>
          <ul class="lista">${a.pesajes.toReversed().map((p) => `<li><span><strong>${kilos(p.kilos)}</strong> <span class="tenue">${fecha(p.fecha)}</span></span>${
            deBaja ? '' : `<button class="enlace" data-quitar-peso="${p.id}" aria-label="Borrar pesaje del ${fecha(p.fecha)}">Borrar</button>`}</li>`).join('')}</ul>`}
          ${deBaja ? '' : `<form id="pesaje" class="seccion"><div class="linea-form">
            <div class="campo"><label for="k-kilos">Kilos</label><input id="k-kilos" name="kilos" type="number" min="5" max="2000" step="0.1" inputmode="decimal" required></div>
            <div class="campo"><label for="k-fecha">Fecha</label><input id="k-fecha" name="fecha" type="date" value="${hoy}" max="${hoy}" required></div>
            <button class="principal">Guardar peso</button></div>${cajaError}</form>`}
        </section>
        <section class="seccion"><h2>Sanidad</h2>
          ${a.pendientes.length && !deBaja ? `<p>${a.pendientes.map((p) => `${esc(nombreSanidad(p))}. ${vence(p.proxima)}`).join('<br>')}</p>` : ''}
          ${a.sanidad.length ? `<ul class="lista">${a.sanidad.map((s) => `<li><div><strong>${esc(nombreSanidad(s))}</strong> <span class="tenue">${fecha(s.fecha)}</span>${s.dosis ? `<br>Dosis: ${esc(s.dosis)}` : ''}</div>${
            deBaja ? '' : `<button class="enlace" data-quitar-sanidad="${s.id}" aria-label="Borrar ${esc(nombreSanidad(s))} del ${fecha(s.fecha)}">Borrar</button>`}</li>`).join('')}</ul>` : '<p class="tenue">Sin tratamientos registrados.</p>'}
          ${deBaja ? '' : `<form id="sanidad" class="seccion">${camposSanidad()}${cajaError}<div><button class="principal">Registrar sanidad</button></div></form>`}
        </section>
        <section class="seccion"><h2>Problemas</h2>
          ${a.problemas.length ? `<ul class="lista">${a.problemas.map((p) => `<li>
            <div><span class="${p.resuelto ? '' : 'problema'}">${esc(p.problema)}</span><br>
              ${p.detalle ? `<span class="detalle">${esc(p.detalle)}</span><br>` : ''}
              <span class="tenue">Desde ${fecha(p.fecha)}${p.resuelto ? `, resuelto el ${fecha(p.resuelto)}` : ''}</span></div>
            ${deBaja ? '' : `<div class="acciones">${p.resuelto ? '' : `<button data-resolver="${p.id}" aria-label="Marcar como resuelto: ${esc(p.problema)}">Resuelto</button>`}
              <button class="enlace" data-quitar="${p.id}" aria-label="Borrar registro: ${esc(p.problema)}">Borrar</button></div>`}</li>`).join('')}</ul>`
            : '<p class="tenue">Sin problemas registrados.</p>'}
          ${deBaja ? '' : `<form id="problema" class="seccion">
            <div class="linea-form">
              <div class="campo"><label for="p-tipo">Problema nuevo</label><select id="p-tipo" name="problema" required>${opciones(listas.problemas, null, 'Elegir…')}</select></div>
              <div class="campo"><label for="p-fecha">Fecha</label><input id="p-fecha" name="fecha" type="date" value="${hoy}" max="${hoy}" required></div>
            </div>
            <div class="campo" id="c-detalle" hidden><label for="p-detalle">Detalle del tratamiento</label>
              <textarea id="p-detalle" name="detalle" rows="3" maxlength="500" placeholder="Qué tiene, medicamento, dosis, hasta cuándo"></textarea></div>
            ${cajaError}
            <div><button class="principal">Registrar problema</button></div>
          </form>`}
        </section>
      </div>
    </div>
    ${a.historial?.length ? `<section class="seccion" data-solo="general"><h2>Historial</h2><ul class="lista historial">${a.historial.map((h) => `<li><span class="hora">${new Date(h.cuando).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}<br>${horaDe(h.cuando)}</span><div>${etiquetaQuien(h)} ${esc(h.que)}</div></li>`).join('')}</ul></section>` : ''}
    ${deBaja ? '' : `<div class="zona-baja"><p class="tenue">¿Se vendió, murió o se cargó por error?</p><button class="peligro" id="abrir-baja">Dar de baja</button></div>`}
    <dialog id="dlg-baja" aria-labelledby="baja-titulo"><form class="seccion" style="gap:16px">
      <h2 id="baja-titulo">Dar de baja la caravana ${esc(a.caravana)}</h2>
      <div class="campo"><label for="b-motivo">Motivo</label><select id="b-motivo" name="motivo" required>${opciones(listas.motivosBaja, null, 'Elegir…')}<option value="error">Se cargó por error</option></select></div>
      <div class="campo" id="c-b-fecha"><label for="b-fecha">Fecha</label><input id="b-fecha" name="fecha" type="date" value="${hoy}" max="${hoy}" required></div>
      <div class="campo" id="c-b-kilos" hidden><label for="b-kilos">Kilos al momento de la venta</label><input id="b-kilos" name="kilos" type="number" min="20" max="2000" step="0.1" inputmode="decimal"></div>
      <p id="b-nota"></p><div id="b-pierde" class="se-pierde" hidden></div>
      <label class="tilde" id="c-b-entiendo" hidden><input type="checkbox" id="b-entiendo"> Entiendo que se borra todo esto</label>${cajaError}
      <div class="acciones"><button class="principal" id="b-si">Dar de baja</button><button type="button" id="b-no">Cancelar</button></div>
    </form></dialog>`;

  // Cada botón rápido lleva a su formulario, listo para escribir.
  vista.querySelectorAll('[data-ir]').forEach((b) => {
    b.onclick = () => {
      const form = $(`#${b.dataset.ir}`);
      const caja = form.closest('section') ?? form;
      caja.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      caja.classList.remove('resaltar'); void caja.offsetWidth; caja.classList.add('resaltar');
      form.querySelector('input:not([type=hidden]), select, textarea')?.focus({ preventScroll: true });
    };
  });
  if (deBaja) {
    $('#deshacer-baja').onclick = async () => {
      try {
        pintarFicha(await api(`animales/${a.id}/baja`, 'DELETE'));
        avisar(`${a.caravana} volvió al stock`);
      } catch (e) { avisar(e.message); }
    };
    return;
  }

  if ($('#evento')) {
    prepararEvento(a).catch((e) => avisar(e.message));
    alEnviar($('#evento'), async (f) => {
      await api('eventos', 'POST', { ids: [a.id], ...Object.fromEntries(f) });
      await verFicha(a.id);
      avisar('Registrado');
    });
  }
  alEnviar($('#sanidad'), async (f) => {
    await api('sanidad', 'POST', { ids: [a.id], ...Object.fromEntries(f) });
    listas = await api('listas');
    await verFicha(a.id);
    avisar('Sanidad registrada');
  });
  vista.querySelectorAll('[data-quitar-sanidad]').forEach((b) => {
    b.onclick = () => confirmarBorrado({ titulo: '¿Borrar este registro de sanidad?', pierde: a.sanidad.filter((s) => s.id === Number(b.dataset.quitarSanidad)).map((s) => `${nombreSanidad(s)} del ${fecha(s.fecha)}${s.dosis ? `, dosis ${s.dosis}` : ''}`),
      nota: 'Usalo solo si se cargó por error. La próxima fecha se vuelve a calcular con lo que queda.', boton: 'Borrar registro' }, async () => {
      pintarFicha(await api(`sanidad/${b.dataset.quitarSanidad}`, 'DELETE'));
      avisar('Registro borrado');
    });
  });
  vista.querySelectorAll('[data-quitar-evento]').forEach((b) => {
    b.onclick = () => confirmarBorrado({ titulo: '¿Borrar este registro?', pierde: a.eventos.filter((e) => e.id === Number(b.dataset.quitarEvento)).map((e) => `${e.tipo === 'Aborto' ? 'Pérdida de preñez' : e.tipo} del ${fecha(e.fecha)}${e.resultado ? `: ${e.resultado.toLowerCase()}` : ''}`),
      nota: 'El estado se vuelve a calcular con lo que queda. Usalo solo si se cargó por error.', boton: 'Borrar registro' }, async () => {
      pintarFicha(await api(`eventos/${b.dataset.quitarEvento}`, 'DELETE'));
      avisar('Registro borrado');
    });
  });
  vista.querySelectorAll('[data-cria]').forEach((b) => {
    b.onclick = () => {
      const parto = a.eventos.find((e) => e.id === Number(b.dataset.cria));
      // La ficha de la cría arranca con lo que ya se sabe.
      ultimaCarga = { tipo: 'Ternero', etapa: 'Reproducción', raza: a.raza, campo: a.campo, potrero: a.potrero,
        madre: a, padreTexto: parto.padre, fecha_nacimiento: parto.fecha };
      location.hash = '#/alta';
    };
  });
  const destete = $('#destete');
  if (destete) {
    $('#destino-etapa').onchange = (ev) => {
      destete.hidden = ev.target.value === 'Reproducción';
      destete.querySelectorAll('input, select').forEach((x) => { x.disabled = destete.hidden; });
    };
  }
  alEnviar($('#pasar'), async (f) => {
    const caravanas = destete && !destete.hidden ? caravanasNuevas(f, [a]) : null;
    await api('pases', 'POST', { ids: [a.id], etapa: f.get('etapa'), actualizarTipo: f.has('actualizarTipo'), ...(caravanas && { caravanas }) });
    await verFicha(a.id);
    avisar(caravanas ? `Destetado. Su caravana ahora es ${$('.etiqueta h1').lastChild.textContent}` : `${a.caravana} pasó a ${f.get('etapa')}`);
  });
  alEnviar($('#pesaje'), async (f) => {
    pintarFicha(await api(`animales/${a.id}/pesajes`, 'POST', Object.fromEntries(f)));
    avisar('Peso guardado');
  });
  vista.querySelectorAll('[data-quitar-peso]').forEach((b) => {
    b.onclick = () => confirmarBorrado({ titulo: '¿Borrar este pesaje?', pierde: a.pesajes.filter((p) => p.id === Number(b.dataset.quitarPeso)).map((p) => `${kilos(p.kilos)} del ${fecha(p.fecha)}`),
      nota: 'La ganancia diaria se vuelve a calcular con los que quedan.', boton: 'Borrar pesaje' }, async () => {
      pintarFicha(await api(`pesajes/${b.dataset.quitarPeso}`, 'DELETE'));
      avisar('Pesaje borrado');
    });
  });
  $('#p-tipo').onchange = (ev) => { $('#c-detalle').hidden = ev.target.value !== 'Tratamiento especial'; };
  alEnviar($('#mover'), async (f) => {
    const nuevo = await api(`animales/${a.id}`, 'PUT', separarUbicacion(f.get('ubicacion')));
    pintarFicha(nuevo);
    avisar(`${nuevo.caravana} está en ${nuevo.campo} / ${nuevo.potrero}`);
  });
  alEnviar($('#problema'), async (f) => {
    pintarFicha(await api(`animales/${a.id}/problemas`, 'POST', Object.fromEntries(f)));
    avisar('Problema registrado');
  });
  vista.querySelectorAll('[data-resolver]').forEach((b) => {
    b.onclick = async () => {
      try {
        pintarFicha(await api(`problemas/${b.dataset.resolver}/resolver`, 'PUT'));
        avisar('Problema resuelto');
      } catch (e) { avisar(e.message); }
    };
  });
  vista.querySelectorAll('[data-quitar]').forEach((b) => {
    b.onclick = () => confirmarBorrado({ titulo: '¿Borrar este problema?', pierde: a.problemas.filter((p) => p.id === Number(b.dataset.quitar)).map((p) => `${p.problema}${p.detalle ? `: ${p.detalle}` : ''}, desde el ${fecha(p.fecha)}`),
      nota: 'Si se solucionó, marcalo como resuelto y queda en la historia.', boton: 'Borrar registro' }, async () => {
        pintarFicha(await api(`problemas/${b.dataset.quitar}`, 'DELETE'));
        avisar('Registro borrado');
      });
  });

  const baja = $('#dlg-baja');
  const cuantos = (n, uno, varios) => n > 0 && `${num(n)} ${n === 1 ? uno : varios}`;
  const pierde = [`La ficha de la caravana ${a.caravana}`, cuantos(a.pesajes.length, 'pesaje', 'pesajes'), cuantos(a.eventos.filter((e) => e.id).length, 'tacto, servicio o parto', 'tactos, servicios o partos'),
    cuantos(a.sanidad.length, 'vacuna o tratamiento', 'vacunas o tratamientos'), cuantos(a.problemas.length, 'problema anotado', 'problemas anotados'),
    a.hijos.length > 0 && `El vínculo con ${a.hijos.length === 1 ? 'su cría' : 'sus crías'}: ${a.hijos.map((h) => h.caravana).join(', ')}`].filter(Boolean);
  const ajustarBaja = () => {
    const motivo = $('#b-motivo').value;
    const error = motivo === 'error';
    $('#c-b-fecha').hidden = error;
    $('#b-fecha').required = !error;
    $('#b-pierde').hidden = !error;
    $('#b-pierde').innerHTML = `<p><strong>Se pierde:</strong></p><ul>${pierde.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`;
    $('#c-b-entiendo').hidden = !error;
    $('#b-entiendo').required = error;
    $('#b-si').className = error ? 'peligro' : 'principal';
    $('#c-b-kilos').hidden = motivo !== 'Venta';
    $('#b-kilos').required = motivo === 'Venta';
    $('#b-si').textContent = error ? 'Borrar la ficha' : 'Dar de baja';
    $('#b-nota').textContent = error
      ? 'Se borra la ficha para siempre. Si el animal existió y se vendió o murió, elegí ese motivo: así queda guardado en Bajas.'
      : 'Sale del stock y la ficha queda guardada en Bajas.';
  };
  $('#b-motivo').onchange = ajustarBaja;
  $('#b-no').onclick = () => baja.close();
  $('#abrir-baja').onclick = () => { ajustarBaja(); baja.showModal(); };
  alEnviar($('form', baja), async (f) => {
    if (f.get('motivo') === 'error') {
      await api(`animales/${a.id}`, 'DELETE');
      avisar(`Ficha ${a.caravana} borrada`);
      location.hash = linkStock(etapaActual);
      return;
    }
    pintarFicha(await api(`animales/${a.id}/baja`, 'POST', Object.fromEntries(f)));
    avisar(`${a.caravana} dada de baja por ${f.get('motivo').toLowerCase()}`);
  });
}

/* ---------- Bajas ---------- */

async function verBajas() {
  const todas = (await api('bajas')).sort((x, y) => y.baja_fecha.localeCompare(x.baja_fecha) || y.id - x.id);
  if (!todas.length) {
    vista.innerHTML = '<h1>Bajas</h1><div class="vacio"><p>No hay bajas registradas. Para registrar una muerte o una venta, abrí la ficha del animal y tocá "Dar de baja".</p></div>';
    return;
  }
  const ventas = todas.filter((a) => a.baja_motivo === 'Venta');
  const total = ventas.reduce((s, a) => s + a.baja_kilos, 0);
  vista.innerHTML = `
    <h1>Bajas</h1>
    <div class="cabecera">
      <p>${todas.length - ventas.length} por muerte, ${ventas.length} por venta${ventas.length ? `. Vendidos: ${kilos(total)} en total, ${kilos(Math.round(total / ventas.length * 10) / 10)} de promedio` : ''}.</p>
      <div class="campo"><label for="motivo">Motivo</label><select id="motivo">${opciones(listas.motivosBaja, null, 'Todos')}</select></div>
    </div>
    <div class="tabla"><table>
      <thead><tr><th scope="col">Caravana</th><th scope="col">Tipo</th><th scope="col">Motivo</th><th scope="col">Fecha</th><th scope="col">Kilos</th><th scope="col">Última ubicación</th></tr></thead>
      <tbody></tbody></table></div>`;
  const pintar = () => {
    const motivo = $('#motivo').value;
    const lista = todas.filter((a) => !motivo || a.baja_motivo === motivo);
    $('tbody', vista).innerHTML = lista.map((a) => `<tr><td>${chapaYColor(a)}</td><td>${esc(a.tipo)}</td><td>${esc(a.baja_motivo)}</td>
      <td>${fecha(a.baja_fecha)}</td><td>${a.baja_kilos ? kilos(a.baja_kilos) : ''}</td><td>${esc(a.campo)} / ${esc(a.potrero)}</td></tr>`).join('')
      || '<tr><td colspan="6">No hay bajas por ese motivo.</td></tr>';
  };
  $('#motivo').onchange = pintar;
  pintar();
}

/* ---------- Alta y edición ---------- */

async function verFormulario(id, caravana = '') {
  if (faltanCampos()) return;
  const [a, todos] = await Promise.all([id ? api(`animales/${id}`) : null, api('animales')]);
  const v = a ?? { ...ultimaCarga, caravana };
  if (ultimaCarga.madre) ultimaCarga = {}; // los datos de un parto sirven para una sola cría
  const toros = todos.filter((t) => t.tipo === 'Toro' && t.id !== a?.id);
  const madres = todos.filter((m) => listas.tiposVientre.includes(m.tipo) && m.id !== a?.id);
  const ubicacion = v.campo ? `${v.campo}|${v.potrero}` : '';
  const hoy = new Date().toLocaleDateString('sv-SE');

  vista.innerHTML = `
    <h1>${a ? `Editar caravana ${esc(a.caravana)}` : 'Cargar animal'}</h1>
    <form class="formulario">
      <div class="grilla">
        <div class="campo"><label for="caravana">Número de caravana</label><div class="con-camara"><input id="caravana" name="caravana" value="${esc(v.caravana)}" required maxlength="30" autocomplete="off">${botonCamara('caravana')}</div><small id="pide-caravana" class="problema" hidden>Usa la caravana de su madre. Para cambiarle el tipo, escribí su caravana nueva.</small></div>
        ${botonera('color_caravana', 'Color de la caravana', listas.coloresCaravana, v.color_caravana, { muestra: true })}
        ${a ? '' : botonera('etapa', 'Sistema', listas.etapas, v.etapa ?? (etapaActual || listas.etapas[0]))}
        <div class="campo"><label for="tipo">Tipo</label><select id="tipo" name="tipo" required>${opciones(listas.tipos, v.tipo, 'Elegir…')}</select></div>
        ${botonera('sexo', 'Sexo', listas.sexos, v.sexo, { requerido: false })}
        <div class="campo" id="c-madre"><label for="madre">Caravana de la madre</label>
          <input id="madre" name="madre" list="madres" value="${esc(nombrar(v.madre))}" maxlength="45" autocomplete="off">
          <small>Dejala vacía si no se conoce. Si el número se repite, elegila de la lista con su color.</small>
          <datalist id="madres">${madres.map((m) => `<option value="${esc(nombrar(m))}">${esc(m.tipo)}, ${esc(m.campo)} / ${esc(m.potrero)}</option>`).join('')}</datalist></div>
        <div class="campo" id="c-padre"><label for="padre">Caravana del padre (opcional)</label>
          <input id="padre" name="padre" list="toros" value="${esc(v.padreTexto ?? nombrar(v.padre))}" maxlength="45" autocomplete="off">
          <datalist id="toros">${toros.map((t) => `<option value="${esc(nombrar(t))}">${esc(t.raza)}</option>`).join('')}</datalist></div>
        <div class="campo" id="c-nacimiento"><label for="fecha_nacimiento">Fecha de nacimiento (opcional)</label><input id="fecha_nacimiento" name="fecha_nacimiento" type="date" value="${esc(v.fecha_nacimiento)}" max="${hoy}"></div>
        <div class="campo" id="c-peso"><label for="peso_nacer">Kilos al nacer (opcional)</label><input id="peso_nacer" name="peso_nacer" type="number" min="5" max="100" step="0.1" inputmode="decimal" value="${esc(a?.peso_nacer)}"></div>
        ${botonera('color', 'Color del animal', listas.colores, v.color)}
        ${botonera('raza', 'Raza', listas.razas, v.raza)}
        <div class="campo"><label for="ubicacion">Campo y potrero</label><select id="ubicacion" name="ubicacion" required>${opcionesUbicacion(ubicacion, 'Elegir…')}</select></div>
        ${a ? '' : '<div class="campo"><label for="kilos">Kilos hoy (opcional)</label><input id="kilos" name="kilos" type="number" min="5" max="2000" step="0.1" inputmode="decimal"></div>'}
      </div>
      <div class="campo"><label for="detalles">Detalles (opcional)</label><textarea id="detalles" name="detalles" rows="3" maxlength="1000">${esc(a?.detalles)}</textarea>
        <small>Señas, carácter o lo que quieras recordar de este animal.</small></div>
      <details class="mas-datos"${v.origen || v.fecha_compra ? ' open' : ''}><summary>Datos de compra (opcional)</summary><div class="grilla">
        <div class="campo"><label for="origen">Origen de compra</label><input id="origen" name="origen" value="${esc(v.origen)}" maxlength="200"></div>
        <div class="campo"><label for="fecha_compra">Fecha de compra</label><input id="fecha_compra" name="fecha_compra" type="date" value="${esc(v.fecha_compra)}" max="${hoy}"></div>
      </div></details>
      ${cajaError}
      <div class="acciones">
        <button class="principal">${a ? 'Guardar cambios' : 'Guardar'}</button>
        ${a ? `<a class="boton" href="#/animal/${a.id}">Cancelar</a>` : '<button value="otro">Guardar y cargar otro</button>'}
      </div>
    </form>`;

  const tipo = $('#tipo');
  // Se piden para los jóvenes y se conservan a la vista cuando el animal crece.
  const datosDeCria = [['#c-madre', 'madre', a?.madre], ['#c-padre', 'padre', a?.padre],
    ['#c-nacimiento', 'fecha_nacimiento', a?.fecha_nacimiento], ['#c-peso', 'peso_nacer', a?.peso_nacer]];
  const ajustar = () => {
    const ternero = tipo.value === 'Ternero';
    $('#c-sexo').hidden = !ternero;
    vista.querySelectorAll('[name="sexo"]').forEach((r) => { r.required = ternero; });
    for (const [caja, , valor] of datosDeCria) $(caja).hidden = !listas.tiposCria.includes(tipo.value) && !valor;
    // Al dejar de ser ternero ya no puede seguir con la caravana de la madre.
    if (a?.tipo === 'Ternero' && usaLaDeLaMadre(a)) {
      const campo = $('#caravana'), cambia = !ternero;
      $('#pide-caravana').hidden = !cambia;
      if (cambia && campo.value === a.caravana) campo.value = '';
      else if (!cambia && !campo.value) campo.value = a.caravana;
    }
  };
  tipo.onchange = ajustar;
  ajustar();

  alEnviar($('form', vista), async (f, boton) => {
    const { ubicacion: u, ...dato } = Object.fromEntries(f);
    Object.assign(dato, separarUbicacion(u));
    dato.detalles = dato.detalles.replace(/\r\n/g, '\n').trim();
    if (dato.tipo !== 'Ternero') delete dato.sexo;
    for (const [caja, campo] of datosDeCria) if ($(caja).hidden) delete dato[campo];
    // Al editar se manda solo lo que cambió: así no se pisa lo que otro dispositivo haya cambiado mientras tanto.
    const cambios = a && Object.fromEntries(Object.entries(dato).filter(([c, valor]) =>
      valor !== String((['madre', 'padre'].includes(c) ? nombrar(a[c]) : a[c]) ?? '')));
    if (cambios && ('campo' in cambios || 'potrero' in cambios)) Object.assign(cambios, { campo: dato.campo, potrero: dato.potrero });
    const guardado = a && !Object.keys(cambios).length ? a
      : await api(a ? `animales/${a.id}` : 'animales', a ? 'PUT' : 'POST', cambios ?? dato);
    avisar(a ? 'Cambios guardados' : `Caravana ${guardado.caravana} cargada`);
    if (boton?.value === 'otro') {
      const { tipo: t, color_caravana, color, raza, campo, potrero, origen, fecha_compra, etapa } = guardado;
      ultimaCarga = { tipo: t, color_caravana, color, raza, campo, potrero, origen, fecha_compra, etapa };
      await verFormulario();
      $('#caravana').focus();
    } else {
      ultimaCarga = {};
      location.hash = `#/animal/${guardado.id}`;
    }
  });
  if (!a) $('#caravana').focus();
}

/* ---------- Números repetidos ---------- */

async function verRepetidas(caravana) {
  const lista = (await Promise.all([api('animales'), api('bajas')])).flat().filter((a) => a.caravana === caravana);
  vista.innerHTML = `
    <h1>${lista.length} ${animales(lista.length)} con la caravana ${esc(caravana)}</h1>
    <div class="tabla"><table>
      <thead><tr><th scope="col">Caravana</th><th scope="col">Tipo</th><th scope="col">Color</th><th scope="col">Raza</th><th scope="col">Ubicación</th></tr></thead>
      <tbody>${lista.map((a) => `<tr><td>${chapaYColor(a)}</td><td>${esc(a.tipo)}</td><td>${esc(a.color)}</td><td>${esc(a.raza)}</td>
        <td>${a.baja_motivo ? `De baja por ${esc(a.baja_motivo.toLowerCase())}` : `${esc(a.campo)} / ${esc(a.potrero)}`}</td></tr>`).join('')}</tbody>
    </table></div>`;
}

/* ---------- Campos ---------- */

function verCampos(aviso = '', campo = '') {
  const campos = Object.entries(listas.ubicaciones);
  vista.innerHTML = `
    <h1>Campos y potreros</h1>
    <form class="seccion" style="max-width:760px">
      <div class="linea-form">
        <div class="campo"><label for="c-campo">Campo</label><input id="c-campo" name="campo" list="campos" value="${esc(campo)}" required maxlength="40" autocomplete="off">
          <datalist id="campos">${campos.map(([c]) => `<option value="${esc(c)}">`).join('')}</datalist></div>
        <div class="campo"><label for="c-potrero">Potrero</label><input id="c-potrero" name="potrero" required maxlength="40" autocomplete="off"></div>
        <button class="principal">Agregar</button>
      </div>${cajaError}
    </form>
    <p class="error" id="error-quitar" role="alert" ${aviso ? '' : 'hidden'}>${esc(aviso)}</p>
    <div class="resumenes">${campos.map(([c, potreros]) => `<section class="seccion"><h2>${esc(c)}</h2>
      <ul class="lista">${potreros.map((p) => `<li>${esc(p)}<button class="enlace" data-campo="${esc(c)}" data-potrero="${esc(p)}" aria-label="Quitar ${esc(c)} / ${esc(p)}">Quitar</button></li>`).join('')}</ul></section>`).join('')}</div>`;
  alEnviar($('form', vista), async (f) => {
    listas.ubicaciones = await api('potreros', 'POST', Object.fromEntries(f));
    avisar(`${f.get('campo')} / ${f.get('potrero')} agregado`);
    verCampos('', f.get('campo'));
    $('#c-potrero').focus();
  });
  vista.querySelectorAll('[data-potrero]').forEach((b) => {
    b.onclick = () => confirmarBorrado({ titulo: `¿Quitar el potrero ${b.dataset.potrero}?`, pierde: [`${b.dataset.campo} / ${b.dataset.potrero}, de la lista de potreros`],
      nota: 'Los animales no se tocan: si queda alguno adentro, no se puede quitar.', boton: 'Quitar potrero' }, async () => {
      listas.ubicaciones = await api('potreros', 'DELETE', { campo: b.dataset.campo, potrero: b.dataset.potrero });
      verCampos();
      avisar('Potrero quitado');
    });
  });
}

/* ---------- Ingreso ---------- */

// El enlace que recibe un cliente trae su código: #/invitacion/ABCD-EFGH-JKMN
const codigoDelEnlace = () => /^#\/invitacion\/([A-Z0-9-]{1,40})$/i.exec(location.hash)?.[1] ?? '';

function verIngreso(crear, hayEmpresas, pideCodigo) {
  document.title = crear ? 'Crear empresa' : 'Entrar';
  vista.innerHTML = `
    <div class="ingreso">
      <p class="sello sello-grande" aria-hidden="true"><span class="sello-chapa"></span>Rodeo</p>
      <h1>${crear ? 'Crear cuenta de empresa' : 'Entrar'}</h1>
      <form class="seccion" style="gap:18px">
        <div class="campo"><label for="nombre">Empresa</label><input id="nombre" name="nombre" required maxlength="60" autocomplete="username"></div>
        <div class="campo"><label for="clave">Contraseña</label>
          <input id="clave" name="clave" type="password" required maxlength="200" ${crear ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'}>
          ${crear ? '<small>Mínimo 8 caracteres.</small>' : ''}</div>
        ${crear ? '' : `<fieldset class="botonera" id="c-perfil"><legend>Entrar como</legend><div class="opciones">
          <label><input type="radio" name="perfil" value="general" required>General</label>
          <label><input type="radio" name="perfil" value="simple" required>Simplificado</label></div>
          <small id="perfil-ayuda" class="tenue"></small></fieldset>
        <div class="campo" id="c-empleado" hidden><label for="empleado">Tu nombre</label><input id="empleado" name="empleado" maxlength="40" autocomplete="nickname">
</div>`}
        ${crear ? '<div class="campo"><label for="repetida">Repetir contraseña</label><input id="repetida" type="password" required maxlength="200" autocomplete="new-password"></div>' : ''}
        ${crear && pideCodigo ? '<div class="campo"><label for="codigo">Código de alta</label><input id="codigo" name="codigo" type="password" required maxlength="200" autocomplete="off"><small>Te lo da quien administra el sistema. Sirve una sola vez.</small></div>' : ''}
        ${cajaError}
        <button class="principal" style="justify-content:center">${crear ? 'Crear empresa' : 'Entrar'}</button>
      </form>
      ${hayEmpresas ? `<button class="enlace" id="cambiar">${crear ? 'Ya tengo cuenta' : 'Crear cuenta para otra empresa'}</button>`
        : '<p class="tenue">Cada empresa tiene su propio rodeo y ve solamente sus animales.</p>'}
      ${pideCodigo ? '<a class="tenue" href="#/clientes" id="administrar">Administrar clientes</a>' : ''}
    </div>`;
  if ($('#codigo') && codigoDelEnlace()) Object.assign($('#codigo'), { type: 'text', value: codigoDelEnlace() });
  if ($('#administrar')) $('#administrar').onclick = () => verClientes();
  cargasDelDispositivo().then((lista) => {
    if (!lista.length) return;
    $('.ingreso form').insertAdjacentHTML('beforebegin', `<p class="problema">${lista.map(({ nombre, cuantas }) =>
      `${cargasTexto(cuantas)} de ${esc(nombre)} en este dispositivo`).join('. ')}. Entrá con esa empresa para subirlas.</p>`);
  });
  if (hayEmpresas) $('#cambiar').onclick = () => verIngreso(!crear, true, pideCodigo);
  if (!crear) {
    const previo = JSON.parse(localStorage.getItem(PERFIL_GUARDADO) ?? '{}');
    const ajustarPerfil = () => {
      const empleado = vista.querySelector('[name="perfil"][value="simple"]').checked;
      $('#c-empleado').hidden = !empleado;
      $('#empleado').required = empleado;
      $('#perfil-ayuda').textContent = empleado ? 'Para el día a día: buscar, cargar, pesar, tacto, sanidad y problemas.' : 'Todo el campo.';
    };
    vista.querySelector(`[name="perfil"][value="${previo.perfil === 'simple' ? 'simple' : 'general'}"]`).checked = true;
    $('#empleado').value = previo.empleado ?? '';
    vista.querySelectorAll('[name="perfil"]').forEach((r) => { r.onchange = ajustarPerfil; });
    ajustarPerfil();
  }
  alEnviar($('form', vista), async (f) => {
    if (crear && f.get('clave') !== $('#repetida').value) throw new Error('Las contraseñas no coinciden.');
    if (!crear) localStorage.setItem(PERFIL_GUARDADO, JSON.stringify({ perfil: f.get('perfil'), empleado: f.get('empleado') ?? '' }));
    await api(crear ? 'empresas' : 'sesion', 'POST', Object.fromEntries(f));
    // Recargar deja la pantalla sin ningún dato de otra empresa.
    location.hash = '#/';
    location.reload();
  });
  $('#nombre').focus();
}

$('#salir').onclick = async () => {
  try {
    const audios = (await audiosDe(empresa.id)).length;
    if (audios && !confirm(`Hay ${audios} ${audios === 1 ? 'audio' : 'audios'} sin guardar. Si salís, quedan en este dispositivo para cuando vuelvas a entrar con esta empresa. ¿Salir igual?`)) return;
    await salir();
    location.hash = '#/';
    location.reload();
  } catch (e) { avisar(e.message); }
};

/* ---------- Historial: quién hizo cada cambio, qué día y a qué hora ---------- */

const horaDe = (ms) => new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
const diaDe = (ms) => new Date(ms).toLocaleDateString('sv-SE');
const PERFILES = { general: 'General', simple: 'Simplificado', admin: 'Administrador' };
const etiquetaQuien = (h) => `<span class="quien" data-perfil="${esc(h.perfil)}">${esc(h.quien)}</span>`;

async function verHistorial() {
  const todo = await api('historial');
  const personas = [...new Set(todo.map((h) => h.quien))].sort((a, b) => a.localeCompare(b, 'es'));
  vista.innerHTML = `
    <div class="cabecera"><h1>Historial</h1></div>
    <p class="tenue">Cada cambio, con quién lo hizo, qué día y a qué hora. Lo cargado sin señal figura con la hora en que se cargó.</p>
    ${todo.length ? `<div class="filtros" role="group" aria-label="Filtros">
      <div class="campo"><label for="h-quien">Quién</label><select id="h-quien"><option value="">Todos</option>${personas.map((p) => `<option>${esc(p)}</option>`).join('')}</select></div>
      <div class="campo"><label for="h-dia">Día</label><input id="h-dia" type="date" max="${dentroDe(0)}"></div>
    </div><div id="h-lista" class="seccion"></div>` : '<div class="vacio"><p>Todavía no hay cambios registrados. Desde ahora, cada carga queda anotada acá.</p></div>'}`;
  if (!todo.length) return;
  const pintar = () => {
    const quien = $('#h-quien').value, dia = $('#h-dia').value;
    const lista = todo.filter((h) => (!quien || h.quien === quien) && (!dia || diaDe(h.cuando) === dia));
    const porDia = Map.groupBy(lista, (h) => diaDe(h.cuando));
    $('#h-lista').innerHTML = lista.length ? [...porDia].map(([d, hs]) => `<section class="seccion"><h2>${new Date(`${d}T12:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
      <ul class="lista historial">${hs.map((h) => `<li><span class="hora">${horaDe(h.cuando)}</span><div>${etiquetaQuien(h)} ${esc(h.que)}${
        h.caravanas ? `<br>${h.animal_id ? `<a href="#/animal/${h.animal_id}">${esc(h.caravanas)}</a>` : `<span class="tenue">${esc(h.caravanas)}</span>`}` : ''}</div></li>`).join('')}</ul></section>`).join('')
      : '<div class="vacio"><p>No hay cambios con esos filtros.</p></div>';
  };
  $('#h-quien').onchange = pintar;
  $('#h-dia').onchange = pintar;
  pintar();
}

/* ---------- Clientes ---------- */

// El código maestro queda solo en la memoria de esta página: al cerrarla hay que volver a ponerlo.
let maestro = '';

async function verClientes({ nuevo, renovada } = {}) {
  document.title = 'Clientes';
  const volver = empresa ? '' : '<button class="enlace" id="volver">Volver al ingreso</button>';
  const alVolver = () => { if ($('#volver')) $('#volver').onclick = () => { location.hash = '#/'; location.reload(); }; };
  if (!maestro) {
    vista.innerHTML = `<div class="ingreso"><h1>Clientes</h1>
      <p>Esta pantalla es solo para quien administra el sistema.</p>
      <form class="seccion" style="gap:18px">
        <div class="campo"><label for="maestro">Código maestro</label><input id="maestro" type="password" required maxlength="200" autocomplete="off">
          <small>Es el CODIGO_ALTA que cargaste en Vercel. No se lo des a nadie.</small></div>
        ${cajaError}
        <button class="principal" style="justify-content:center">Entrar</button>
      </form>${volver}</div>`;
    alVolver();
    alEnviar($('form', vista), async () => {
      const valor = $('#maestro').value;
      await api('clientes/lista', 'POST', { maestro: valor });
      maestro = valor;
      await verClientes();
    });
    $('#maestro').focus();
    return;
  }
  const { codigos, empresas } = await api('clientes/lista', 'POST', { maestro });
  const dia = (ms) => new Date(ms).toLocaleDateString('es-AR');
  const vencido = (c) => c.vence < Date.now();
  const mensaje = nuevo && `Hola. Para crear la cuenta de tu empresa en Rodeo, entrá a ${location.origin}/#/invitacion/${nuevo.codigo} y elegí una contraseña. Si te lo pide, tu código es ${nuevo.codigo}. Sirve una sola vez y vence en ${nuevo.dias} días.`;
  vista.innerHTML = `<h1>Clientes</h1>
    ${nuevo ? `<section class="seccion codigo-nuevo"><h2>Código para ${esc(nuevo.cliente)}</h2>
      <p class="codigo">${esc(nuevo.codigo)}</p>
      <p>Copialo ahora: no se vuelve a mostrar. Sirve una sola vez y vence en ${nuevo.dias} días.</p>
      <div class="acciones"><button class="principal" id="copiar">Copiar mensaje para enviar</button></div></section>` : ''}
    ${renovada ? `<section class="seccion codigo-nuevo"><h2>Contraseña nueva de ${esc(renovada.nombre)}</h2>
      <p class="codigo">${esc(renovada.clave)}</p>
      <p>Copiala ahora, con los guiones: no se vuelve a mostrar. La anterior ya no sirve.</p></section>` : ''}
    <section class="seccion"><h2>Cliente nuevo</h2>
      <form class="seccion" id="generar">
        <div class="campo"><label for="cliente">Nombre del cliente</label><input id="cliente" required minlength="2" maxlength="60" autocomplete="off"></div>
        ${cajaError}
        <div class="acciones"><button${nuevo ? '' : ' class="principal"'}>Generar código</button></div>
      </form></section>
    ${empresas.length ? `<section class="seccion"><h2>Empresas</h2>
      <ul class="lista">${empresas.map((e) => `<li><div><strong>${esc(e.nombre)}</strong><br>${
        e.suspendida ? `<span class="problema">Suspendida desde el ${dia(e.suspendida)}</span>` : `<span class="tenue">${e.sinActivar ? 'Sin activar' : e.propia ? 'Tu empresa' : 'Activa'}</span>`}</div><div class="acciones">${
        e.sinActivar ? '' : `<button class="enlace" data-renovar="${e.id}">Contraseña nueva</button>`}${
        e.propia || e.sinActivar ? '' : `<button data-suspender="${e.id}">${e.suspendida ? 'Reactivar' : 'Suspender'}</button>`}${
        e.sinActivar || e.suspendida ? '' : `<button class="principal" data-entrar="${e.id}" aria-label="Entrar al campo de ${esc(e.nombre)}">Entrar</button>`}</div></li>`).join('')}</ul></section>` : ''}
    <section class="seccion"><h2>Códigos generados</h2>
      ${codigos.length ? `<ul class="lista">${codigos.map((c) => `<li><div><strong>${esc(c.cliente)}</strong><br>${
        c.usado ? `<span>Creó la empresa ${esc(c.empresa ?? '')} el ${dia(c.usado)}</span>`
          : vencido(c) ? `<span class="problema">Venció el ${dia(c.vence)}</span>` : `<span class="tenue">Sin usar, vence el ${dia(c.vence)}</span>`}</div>${
        c.usado ? '' : `<button class="enlace" data-anular="${c.id}">${vencido(c) ? 'Quitar' : 'Anular'}</button>`}</li>`).join('')}</ul>`
        : '<p class="tenue">Todavía no generaste ninguno.</p>'}</section>
    ${volver}`;
  alVolver();
  window.scrollTo(0, 0);
  if (nuevo) $('#copiar').onclick = async () => {
    try {
      await navigator.clipboard.writeText(mensaje);
      avisar('Mensaje copiado');
    } catch { prompt('Copiá el mensaje:', mensaje); }
  };
  alEnviar($('#generar'), async () => verClientes({ nuevo: await api('clientes', 'POST', { maestro, cliente: $('#cliente').value }) }));
  // Quien administra entra al campo del cliente con todo el acceso, como si fuera el dueño.
  vista.querySelectorAll('[data-entrar]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        await api('clientes/entrar', 'POST', { maestro, id: Number(b.dataset.entrar) });
        location.hash = '#/';
        location.reload();
      } catch (x) { avisar(x.message); b.disabled = false; }
    };
  });
  vista.querySelectorAll('[data-suspender]').forEach((b) => {
    b.onclick = async () => {
      const e = empresas.find((x) => x.id === Number(b.dataset.suspender));
      const si = !e.suspendida;
      if (si && !confirm(`¿Suspender a ${e.nombre}? No va a poder entrar hasta que la reactives. Sus datos no se borran.`)) return;
      b.disabled = true;
      try {
        await api('clientes/suspender', 'POST', { maestro, id: e.id, si });
        avisar(si ? `${e.nombre} quedó suspendida` : `${e.nombre} ya puede entrar`);
      } catch (x) { avisar(x.message); }
      verClientes().catch((x) => avisar(x.message));
    };
  });
  vista.querySelectorAll('[data-renovar]').forEach((b) => {
    b.onclick = async () => {
      const e = empresas.find((x) => x.id === Number(b.dataset.renovar));
      if (!confirm(`¿Generar una contraseña nueva para ${e.nombre}? La actual deja de servir y hay que entrar de nuevo en todos sus dispositivos.`)) return;
      b.disabled = true;
      try { await verClientes({ renovada: await api('clientes/clave', 'POST', { maestro, id: e.id }) }); } catch (x) { avisar(x.message); b.disabled = false; }
    };
  });
  vista.querySelectorAll('[data-anular]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('¿Anular este código? Quien lo tenga ya no va a poder usarlo.')) return;
      try {
        await api('clientes/anular', 'POST', { maestro, id: Number(b.dataset.anular) });
        avisar('Código anulado');
      } catch (e) { avisar(e.message); }
      verClientes().catch((e) => avisar(e.message));
    };
  });
}

/* ---------- Sin señal ---------- */

const hora = (ms) => new Date(ms).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const cargasTexto = (n) => `${num(n)} ${n === 1 ? 'carga' : 'cargas'}`;

function verConexion() {
  const { conSenal, vencida, subiendo, cuando, pendientes, rechazadas } = situacion();
  const franja = $('#conexion');
  const n = pendientes.length;
  const porSubir = n ? ` <a href="#/pendientes">${cargasTexto(n)} por subir</a>.${subeCerrada ? '' : ' Cuando tengas señal, abrí Rodeo para que suban.'}` : '';
  let texto = '';
  if (vencida) texto = `${n ? `Para subir ${cargasTexto(n)}, entrá` : 'Entrá'} de nuevo con tu contraseña. <button class="enlace" id="reingresar">Entrar</button>`;
  else if (subiendo && n) texto = `Subiendo ${cargasTexto(n)}…`;
  else if (!conSenal) texto = `Sin señal.${cuando ? ` Trabajás con los datos del ${hora(cuando)}.` : ''}${porSubir}`;
  else if (n) texto = `Guardado en este dispositivo.${porSubir}`;
  if (rechazadas.length) texto += ` <a class="problema" href="#/pendientes">${cargasTexto(rechazadas.length)} sin aceptar: revisá</a>`;
  if (franja.innerHTML !== texto) franja.innerHTML = texto;
  franja.hidden = !texto;
  if ($('#reingresar')) $('#reingresar').onclick = () => location.reload();
  if (location.hash === '#/pendientes') verPendientes();
}

function verPendientes() {
  const { conSenal, pendientes, rechazadas } = situacion();
  const item = (c, botones) => `<li><div>${esc(c.texto ?? 'Carga')}<br><span class="tenue">Cargado el ${hora(c.id / 1000)}</span>${
    c.error ? `<br><span class="problema">${esc(c.error)}</span>` : ''}</div>${botones}</li>`;
  vista.innerHTML = `<h1>Cargas por subir</h1>
    ${!pendientes.length && !rechazadas.length ? '<div class="vacio"><p>Está todo subido.</p><a class="boton" href="#/">Ir al inicio</a></div>' : ''}
    ${rechazadas.length ? `<section class="seccion"><h2>El sistema no las aceptó</h2>
      <p>Suele pasar cuando otro dispositivo cambió antes ese animal. Corregí lo que haga falta y reintentá, o descartala y cargala de nuevo.</p>
      <ul class="lista">${rechazadas.map((c) => item(c, `<div class="acciones"><button data-reintentar="${c.id}">Reintentar</button><button class="enlace" data-descartar="${c.id}">Descartar</button></div>`)).join('')}</ul></section>` : ''}
    ${pendientes.length ? `<section class="seccion"><h2>Esperando señal</h2>
      <p>${subeCerrada ? 'Están guardadas en este dispositivo y se suben solas.' : 'Están guardadas en este dispositivo. El iPhone no permite subirlas con la app cerrada: cuando tengas señal, abrí Rodeo y dejalo abierto hasta que este aviso desaparezca.'} No borres los datos del navegador hasta que suban.</p>
      <div class="acciones"><button id="subir-ya">${conSenal ? 'Subir ahora' : 'Probar ahora'}</button></div>
      <ul class="lista">${pendientes.map((c) => item(c, '')).join('')}</ul></section>` : ''}`;
  if ($('#subir-ya')) $('#subir-ya').onclick = async (ev) => {
    ev.target.disabled = true;
    await sincronizar();
    if (!situacion().conSenal) avisar('Todavía no hay señal');
  };
  vista.querySelectorAll('[data-reintentar]').forEach((b) => { b.onclick = () => { b.disabled = true; reintentar([Number(b.dataset.reintentar)]); }; });
  vista.querySelectorAll('[data-descartar]').forEach((b) => {
    b.onclick = () => {
      const c = rechazadas.find((x) => x.id === Number(b.dataset.descartar));
      confirmarBorrado({ titulo: '¿Descartar esta carga?', pierde: [c.texto ?? 'La carga'], nota: 'El sistema no la aceptó y no está guardada en otro lado.', boton: 'Descartar' }, () => descartar(c.id));
    };
  });
}

document.addEventListener('click', (ev) => {
  if (situacion().conSenal || !ev.target.closest('a[download]')) return;
  ev.preventDefault();
  avisar('Para descargar el Excel hace falta señal');
});

/* ---------- Navegación ---------- */

async function navegar() {
  const [, ruta = '', parametro] = location.hash.split('/');
  document.title = { audio: 'Cargar hablando', ayuda: 'Ayuda', historial: 'Historial', alta: 'Cargar animal', editar: 'Editar animal', stock: 'Stock', pesar: 'Pesar', tacto: 'Tacto', costos: 'Calculadora de engorde', precios: 'Lista de precios', campos: 'Campos', bajas: 'Bajas', caravana: 'Buscar', pendientes: 'Cargas por subir', clientes: 'Clientes' }[ruta] ?? 'Inicio';
  // La ficha de un animal es parte del rodeo; pesar y tacto se abren desde el inicio.
  const seccion = { audio: 'inicio', animal: 'stock', caravana: 'stock', editar: 'stock', pesar: 'inicio', tacto: 'inicio', costos: 'inicio', precios: 'inicio' }[ruta] ?? (ruta || 'inicio');
  document.querySelectorAll('[data-nav]').forEach((n) => {
    if (n.dataset.nav === seccion) n.setAttribute('aria-current', 'page');
    else n.removeAttribute('aria-current');
  });
  try {
    if (ruta === 'pendientes') return verPendientes();
    if (ruta === 'clientes') return await verClientes();
    listas = await api('listas');
    window.scrollTo(0, 0);
    if (esSimple() && SOLO_DUENIO.has(ruta)) await verInicio();
    else if (ruta === 'historial') await verHistorial();
    else if (ruta === 'audio') await verAudios(empresa, esSimple());
    else if (ruta === 'ayuda') await verAyuda(esSimple());
    else if (ruta === 'animal') await verFicha(parametro);
    else if (ruta === 'editar') await verFormulario(parametro);
    else if (ruta === 'alta') await verFormulario(null, parametro ? decodeURIComponent(parametro) : '');
    else if (ruta === 'caravana') await verRepetidas(decodeURIComponent(parametro));
    else if (ruta === 'campos') verCampos();
    else if (ruta === 'bajas') await verBajas();
    else if (ruta === 'stock') await verStock(parametro);
    else if (ruta === 'tacto') await verTacto();
    else if (ruta === 'costos') await verCalculadora();
    else if (ruta === 'precios') await verPrecios();
    else if (ruta === 'pesar') await verPesar(parametro);
    else await verInicio();
    if (!vista.contains(document.activeElement)) vista.focus({ preventScroll: true });
  } catch (e) {
    vista.innerHTML = `<div class="vacio"><p>${esc(e.message)}</p><a class="boton" href="#/">Ir al inicio</a></div>`;
  }
}

$('#buscador').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const c = normalizar($('#buscar').value);
  if (!c) return;
  try {
    // También encuentra animales vendidos o muertos.
    const exactos = (await Promise.all([api('animales'), api('bajas')])).flat().filter((a) => a.caravana === c);
    if (!exactos.length && esSimple()) {
      // El empleado no tiene la lista del rodeo: se le ofrece cargarlo.
      $('#buscar').value = '';
      vista.innerHTML = `<div class="vacio"><p>No hay ningún animal con la caravana <strong>${esc(c)}</strong>.</p>
        <div class="acciones"><a class="boton principal" href="#/alta/${encodeURIComponent(c)}">Cargar la caravana ${esc(c)}</a><a class="boton" href="#/">Volver</a></div></div>`;
      return;
    }
    const destino = exactos.length > 1 ? `#/caravana/${encodeURIComponent(c)}` : exactos.length ? `#/animal/${exactos[0].id}` : '#/stock';
    if (exactos.length) $('#buscar').value = '';
    else filtros = { caravana: c };
    if (location.hash === destino) navegar();
    else location.hash = destino;
  } catch (e) { avisar(e.message); }
});

// Volver al inicio descarta la búsqueda y los filtros.
$('[data-nav="inicio"]').addEventListener('click', () => {
  $('#buscar').value = '';
  filtros = {};
  etapaActual = '';
});
async function verRespaldo() {
  const pie = $('#respaldo');
  if (!situacion().conSenal) return;
  try {
    const r = await api('respaldo');
    pie.className = r?.error ? 'problema' : '';
    pie.textContent = !r ? '' : r.error ?? (r.ultimo
      ? `Último respaldo en GitHub: ${new Date(r.ultimo).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}`
      : 'Subiendo respaldo a GitHub…');
  } catch { pie.textContent = ''; }
}

async function iniciar() {
  let sesion;
  try {
    sesion = await abrir();
  } catch (e) {
    vista.innerHTML = `<div class="vacio"><p>${esc(e.message)}</p><button onclick="location.reload()">Probar de nuevo</button></div>`;
    return;
  }
  if (!sesion.empresa) {
    if (sesion.pideCodigo && location.hash === '#/clientes') return verClientes();
    return verIngreso(!sesion.hayEmpresas || Boolean(sesion.pideCodigo && codigoDelEnlace()), sesion.hayEmpresas, sesion.pideCodigo);
  }
  empresa = sesion.empresa;
  document.body.dataset.rol = esSimple() ? 'simple' : 'general';
  const quien = esSimple() ? `${empresa.usuario.nombre} · ${empresa.nombre}` : empresa.nombre;
  $('#empresa').textContent = quien;
  $('#empresa').title = empresa.admin ? `${quien}: entraste como administrador` : quien;
  if (empresa.admin) $('#empresa').insertAdjacentHTML('beforebegin', '<span class="admin" title="Entraste con el código maestro">Admin</span>');
  $('.barra').hidden = false;
  window.addEventListener('hashchange', navegar);
  let faltaban = 0;
  escuchar(() => {
    verConexion();
    const { pendientes, conSenal } = situacion();
    if (conSenal && faltaban && !pendientes.length) avisar('Todo subido');
    faltaban = pendientes.length;
  });
  verConexion();
  setTimeout(verRespaldo, 4000);
  setInterval(verRespaldo, 60 * 1000);
  navegar();
  mostrarPrimeraVez(esSimple());
}
iniciar();

// Los botones de cámara: leen la caravana y la escriben en su campo.
document.addEventListener('click', async (ev) => {
  const boton = ev.target.closest('[data-camara]');
  if (!boton) return;
  const campo = document.getElementById(boton.dataset.camara);
  try {
    const leida = await leerConCamara(await api('animales'));
    if (leida === null || !campo.isConnected) return;
    // En una vacunación hay varias, separadas con coma.
    const varias = campo.name === 'caravanas' && campo.closest('.dicho')?.querySelector('[name=que]').value === 'sanidad' && campo.value.trim();
    campo.value = varias ? `${campo.value.trim().replace(/,$/, '')}, ${leida}` : leida;
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    if (campo.id === 'caravana-grande') campo.form.requestSubmit();
    else if (campo.id === 'p-caravana') $('#p-kilos').focus();
    else if (campo.id === 't-caravana') campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    else campo.focus();
  } catch (e) { avisar(e.message); }
});

// Instalar como aplicación. Android y la computadora ofrecen una ventana propia; en iPhone solo se puede explicar cómo.
let ventanaDeInstalar = null;
function ofrecerInstalar() {
  const caja = $('#instalar');
  const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(navigator.userAgent);
  caja.hidden = Boolean(instalada || localStorage.getItem('sin-instalar') || !(ventanaDeInstalar || apple || android));
  if (caja.hidden) return;
  const pasos = ventanaDeInstalar ? 'Queda con su ícono y se abre aunque no haya señal.'
    : apple ? 'En Safari, tocá Compartir y elegí «Agregar a inicio». Después abrí Rodeo desde el ícono nuevo y entrá ahí una vez, con señal.'
      : 'En Chrome, abrí el menú ⋮ y elegí «Instalar» o «Agregar a la pantalla principal».';
  caja.innerHTML = `<p><strong>Instalá Rodeo en este dispositivo.</strong> ${pasos}</p>
    ${ventanaDeInstalar ? '<button class="principal" id="instalar-si">Instalar</button>' : ''}<button id="instalar-no">Ahora no</button>`;
  $('#instalar-si')?.addEventListener('click', async () => {
    const ventana = ventanaDeInstalar;
    ventanaDeInstalar = null; // cada ventana sirve una sola vez
    caja.hidden = true;
    await ventana.prompt();
  });
  $('#instalar-no').addEventListener('click', () => { localStorage.setItem('sin-instalar', '1'); caja.hidden = true; });
}
window.addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); ventanaDeInstalar = ev; ofrecerInstalar(); });
window.addEventListener('appinstalled', () => { ventanaDeInstalar = null; $('#instalar').hidden = true; });
ofrecerInstalar();

// Deja las pantallas guardadas en el dispositivo, para abrir sin señal.
navigator.serviceWorker?.register('/sw.js').catch((e) => console.error('No se pudo preparar para trabajar sin señal:', e));
