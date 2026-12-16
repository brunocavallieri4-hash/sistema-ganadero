const $ = (sel, raiz = document) => raiz.querySelector(sel);
const vista = $('#vista');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const normalizar = (v) => v.replace(/\s+/g, '').toUpperCase();
const fecha = (f) => (f ? f.split('-').reverse().join('/') : '');
const animales = (n) => (n === 1 ? 'animal' : 'animales');
const MAX_FILAS = 300;

let empresa;
let listas;
let filtros = {};
let ultimaCarga = {}; // se repite al cargar varios animales seguidos

async function api(camino, metodo = 'GET', dato) {
  let r;
  try {
    r = await fetch(`/api/${camino}`, {
      method: metodo,
      headers: {
        ...(dato && { 'Content-Type': 'application/json' }),
        ...(empresa && { 'X-Empresa': empresa.id }),
      },
      body: dato && JSON.stringify(dato),
    });
  } catch {
    throw new Error('El sistema no responde. Revisá que la ventana "Sistema ganadero" siga abierta.');
  }
  const respuesta = await r.json();
  if (r.status === 401) {
    // Se cerró la sesión, se reinició el sistema o se cambió de empresa en otra pestaña.
    location.reload();
    return new Promise(() => {});
  }
  if (!r.ok) throw new Error(respuesta.error);
  return respuesta;
}

let relojAviso;
function avisar(mensaje) {
  $('#aviso').textContent = mensaje;
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => { $('#aviso').textContent = ''; }, 4500);
}

const opciones = (lista, elegida, vacia) =>
  (vacia === undefined ? '' : `<option value="">${esc(vacia)}</option>`) +
  lista.map((o) => `<option${o === elegida ? ' selected' : ''}>${esc(o)}</option>`).join('');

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
const chapa = (a) => `<a class="chapa" href="#/animal/${a.id}">${esc(a.caravana)}</a>`;

// Ejecuta el envío mostrando errores junto al formulario y evitando el doble clic.
function alEnviar(form, accion) {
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
const cajaError = '<p class="error" role="alert" hidden></p>';

/* ---------- Stock ---------- */

const faltanCampos = () => {
  if (Object.keys(listas.ubicaciones).length) return false;
  vista.innerHTML = `<h1>Stock</h1><div class="vacio"><p>Para empezar, cargá los campos y potreros de tu empresa.</p>
    <a class="boton principal" href="#/campos">Cargar campos</a></div>`;
  return true;
};

async function verStock() {
  if (faltanCampos()) return;
  const todos = await api('animales');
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
    <p class="solo-impresion">${esc(empresa.nombre)}, ${new Date().toLocaleDateString('es-AR')}</p>
    <div class="cabecera">
      <h1 class="total"><strong id="total"></strong> <span id="total-texto"></span></h1>
      <div class="acciones"><button id="limpiar">Quitar filtros</button><button id="imprimir">Imprimir</button><a class="boton principal" href="/api/stock.xlsx?empresa=${empresa.id}" download>Descargar stock completo</a></div>
    </div>
    <div class="filtros" role="group" aria-label="Filtros">
      ${select('ubicacion', 'Ubicación', ubicaciones)}
      ${select('tipo', 'Tipo', opciones(listas.tipos, null, 'Todos'))}
      ${select('color', 'Color', opciones(listas.colores, null, 'Todos'))}
      ${select('raza', 'Raza', opciones(listas.razas, null, 'Todas'))}
      ${select('problema', 'Problemas', `<option value="">Todos los animales</option><option value="*">Con algún problema</option>${opciones(listas.problemas)}`)}
    </div>
    <div id="resultado" class="seccion" style="gap:28px"></div>`;

  const pintar = () => {
    vista.querySelectorAll('[data-filtro]').forEach((s) => { s.value = filtros[s.dataset.filtro] ?? ''; });
    const { campo, potrero } = separarUbicacion(filtros.ubicacion ?? '');
    const lista = todos.filter((a) =>
      (!filtros.caravana || a.caravana.includes(filtros.caravana)) &&
      (!campo || a.campo === campo) && (!potrero || a.potrero === potrero) &&
      (!filtros.tipo || a.tipo === filtros.tipo) &&
      (!filtros.color || a.color === filtros.color) &&
      (!filtros.raza || a.raza === filtros.raza) &&
      (!filtros.problema || (filtros.problema === '*' ? a.problemas.length : a.problemas.includes(filtros.problema))));
    const hayFiltro = Object.values(filtros).some(Boolean);
    $('#total').textContent = lista.length.toLocaleString('es-AR');
    $('#total-texto').textContent = animales(lista.length) +
      (filtros.caravana ? ` con "${filtros.caravana}" en la caravana` : '') +
      (hayFiltro ? `, de ${todos.length.toLocaleString('es-AR')} en total` : ' en stock');
    $('#limpiar').hidden = !hayFiltro;
    $('#resultado').innerHTML = lista.length ? resultadoStock(lista) :
      `<div class="vacio"><p>Ningún animal coincide con ${filtros.caravana ? `la caravana ${esc(filtros.caravana)}` : 'estos filtros'}.</p>
      ${filtros.caravana ? `<a class="boton" href="#/alta/${encodeURIComponent(filtros.caravana)}">Cargar la caravana ${esc(filtros.caravana)}</a>` : ''}</div>`;
  };

  vista.querySelectorAll('[data-filtro]').forEach((s) => s.addEventListener('change', () => {
    filtros[s.dataset.filtro] = s.value;
    pintar();
  }));
  $('#limpiar').onclick = () => { filtros = {}; $('#buscar').value = ''; pintar(); };
  $('#imprimir').onclick = () => window.print();
  $('#resultado').onclick = (ev) => {
    const b = ev.target.closest('[data-ubicacion]');
    if (b) {
      filtros.ubicacion = b.dataset.ubicacion;
      pintar();
      $('#f-ubicacion').focus();
    }
  };
  pintar();
}

function resultadoStock(lista) {
  const celda = (n) => `<td${n ? '' : ' class="cero"'}>${n}</td>`;
  const fila = (grupo) => listas.tipos.map((t) => celda(grupo.filter((a) => a.tipo === t).length)).join('') + celda(grupo.length);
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
    <section class="seccion"><h2>Dónde están</h2>
      <div class="tabla"><table class="matriz">
        <thead><tr><th scope="col">Campo y potrero</th>${listas.tipos.map((t) => `<th scope="col">${esc(t)}</th>`).join('')}<th scope="col">Total</th></tr></thead>
        ${cuerpo}
        <tfoot><tr><th scope="row">Total</th>${fila(lista)}</tr></tfoot>
      </table></div>
    </section>
    <div class="resumenes">${resumen('Por color', listas.colores, 'color')}${resumen('Por raza', listas.razas, 'raza')}</div>
    <section class="seccion"><h2>Animales</h2>
      <div class="tabla"><table>
        <thead><tr><th scope="col">Caravana</th><th scope="col">Tipo</th><th scope="col">Ubicación</th><th scope="col">Color</th><th scope="col">Raza</th><th scope="col">Problemas</th></tr></thead>
        <tbody>${lista.slice(0, MAX_FILAS).map((a) => `<tr><td>${chapa(a)}</td>
          <td>${esc(a.tipo)}${a.tipo === 'Ternero' ? ` (${esc(a.sexo.toLowerCase())})` : ''}</td>
          <td>${esc(a.campo)} / ${esc(a.potrero)}</td><td>${esc(a.color)}</td><td>${esc(a.raza)}</td>
          <td class="problema">${a.problemas.map(esc).join(', ')}</td></tr>`).join('')}</tbody>
      </table></div>
      ${lista.length > MAX_FILAS ? `<p class="tenue">Se muestran los primeros ${MAX_FILAS}. Usá los filtros para achicar la lista; los totales cuentan todos.</p>` : ''}
    </section>`;
}

/* ---------- Ficha ---------- */

async function verFicha(id) {
  pintarFicha(await api(`animales/${id}`));
}

function pintarFicha(a) {
  const hoy = new Date().toLocaleDateString('sv-SE');
  const activos = a.problemas.filter((p) => !p.resuelto);
  const compra = [a.origen, fecha(a.fecha_compra)].filter(Boolean).join(', ');
  const dato = (n, v) => `<div><dt>${n}</dt><dd>${v}</dd></div>`;
  document.title = `Caravana ${a.caravana}`;

  vista.innerHTML = `
    <div class="ficha-cabecera">
      <div class="etiqueta"><h1><span class="oculto">Caravana </span>${esc(a.caravana)}</h1></div>
      <div>
        <p class="tipo">${esc(a.tipo)}</p>
        <p>${esc(a.campo)} / ${esc(a.potrero)}</p>
        ${activos.length ? `<p class="problema">${activos.map((p) => esc(p.problema)).join(', ')}</p>` : ''}
      </div>
      <div class="acciones">
        <a class="boton" href="#/editar/${a.id}">Editar datos</a>
        <button class="peligro" id="eliminar">Eliminar</button>
      </div>
    </div>
    <div class="ficha">
      <section class="seccion"><h2>Datos</h2><dl>
        ${dato('Sexo', esc(a.sexo))}
        ${dato('Color', esc(a.color))}
        ${dato('Raza', esc(a.raza))}
        ${dato('Compra', compra ? esc(compra) : '<span class="tenue">Sin datos de compra</span>')}
        ${dato('Madre', a.madre ? chapa(a.madre) : '<span class="tenue">Sin registrar</span>')}
        ${dato('Hijos', a.hijos.length ? a.hijos.map(chapa).join('') : '<span class="tenue">Ninguno registrado</span>')}
      </dl></section>
      <div class="seccion" style="gap:32px">
        <form class="seccion" id="mover"><h2>Mover</h2>
          <div class="linea-form">
            <div class="campo"><label for="destino">Campo y potrero</label><select id="destino" name="ubicacion">${opcionesUbicacion(`${a.campo}|${a.potrero}`)}</select></div>
            <button class="principal">Mover</button>
          </div>${cajaError}
        </form>
        <section class="seccion"><h2>Problemas</h2>
          ${a.problemas.length ? `<ul class="lista">${a.problemas.map((p) => `<li>
            <div><span class="${p.resuelto ? '' : 'problema'}">${esc(p.problema)}</span><br>
              <span class="tenue">Desde ${fecha(p.fecha)}${p.resuelto ? `, resuelto el ${fecha(p.resuelto)}` : ''}</span></div>
            <div class="acciones">${p.resuelto ? '' : `<button data-resolver="${p.id}" aria-label="Marcar como resuelto: ${esc(p.problema)}">Resuelto</button>`}
              <button class="enlace" data-quitar="${p.id}" aria-label="Borrar registro: ${esc(p.problema)}">Borrar</button></div></li>`).join('')}</ul>`
            : '<p class="tenue">Sin problemas registrados.</p>'}
          <form id="problema" class="seccion">
            <div class="linea-form">
              <div class="campo"><label for="p-tipo">Problema nuevo</label><select id="p-tipo" name="problema" required>${opciones(listas.problemas, null, 'Elegir…')}</select></div>
              <div class="campo"><label for="p-fecha">Fecha</label><input id="p-fecha" name="fecha" type="date" value="${hoy}" max="${hoy}" required></div>
              <button class="principal">Registrar</button>
            </div>${cajaError}
          </form>
        </section>
      </div>
    </div>
    <dialog aria-labelledby="dlg-titulo"><h2 id="dlg-titulo"></h2><p id="dlg-texto"></p>${cajaError}
      <div class="acciones"><button id="dlg-si" class="peligro"></button><button id="dlg-no">Cancelar</button></div></dialog>`;

  const dialogo = $('dialog', vista);
  const confirmar = (titulo, texto, boton, accion) => {
    $('#dlg-titulo').textContent = titulo;
    $('#dlg-texto').textContent = texto;
    $('#dlg-si').textContent = boton;
    $('.error', dialogo).hidden = true;
    $('#dlg-si').onclick = async () => {
      try { await accion(); } catch (e) {
        $('.error', dialogo).textContent = e.message;
        $('.error', dialogo).hidden = false;
      }
    };
    dialogo.showModal();
    $('#dlg-no').focus();
  };
  $('#dlg-no').onclick = () => dialogo.close();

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
    b.onclick = () => confirmar('¿Borrar este registro?',
      'Usalo solo si se cargó por error. Si el problema se solucionó, marcalo como resuelto y queda en la historia.',
      'Borrar registro', async () => {
        pintarFicha(await api(`problemas/${b.dataset.quitar}`, 'DELETE'));
        avisar('Registro borrado');
      });
  });
  $('#eliminar').onclick = () => confirmar(`¿Eliminar la caravana ${a.caravana}?`,
    `Sale del stock y se borra su ficha con toda su historia. No se puede deshacer.${
      a.hijos.length ? ` Sus hijos (${a.hijos.map((h) => h.caravana).join(', ')}) quedan sin madre registrada.` : ''}`,
    'Eliminar animal', async () => {
      await api(`animales/${a.id}`, 'DELETE');
      avisar(`Caravana ${a.caravana} eliminada`);
      location.hash = '#/';
    });
}

/* ---------- Alta y edición ---------- */

async function verFormulario(id, caravana = '') {
  if (faltanCampos()) return;
  const [a, todos] = await Promise.all([id ? api(`animales/${id}`) : null, api('animales')]);
  const v = a ?? { ...ultimaCarga, caravana };
  const madres = todos.filter((m) => ['Vaca', 'Vaca vieja'].includes(m.tipo) && m.id !== a?.id);
  const ubicacion = v.campo ? `${v.campo}|${v.potrero}` : '';
  const hoy = new Date().toLocaleDateString('sv-SE');

  vista.innerHTML = `
    <h1>${a ? `Editar caravana ${esc(a.caravana)}` : 'Cargar animal'}</h1>
    <form class="formulario">
      <div class="grilla">
        <div class="campo"><label for="caravana">Número de caravana</label><input id="caravana" name="caravana" value="${esc(v.caravana)}" required maxlength="30" autocomplete="off"></div>
        <div class="campo"><label for="tipo">Tipo</label><select id="tipo" name="tipo" required>${opciones(listas.tipos, v.tipo, 'Elegir…')}</select></div>
        <div class="campo" id="c-sexo"><label for="sexo">Sexo</label><select id="sexo" name="sexo">${opciones(listas.sexos, v.sexo, 'Elegir…')}</select></div>
        <div class="campo" id="c-madre"><label for="madre">Caravana de la madre</label>
          <input id="madre" name="madre" list="madres" value="${esc(a?.madre?.caravana)}" maxlength="30" autocomplete="off">
          <small>Dejala vacía si no se conoce.</small>
          <datalist id="madres">${madres.map((m) => `<option value="${esc(m.caravana)}">${esc(m.campo)} / ${esc(m.potrero)}</option>`).join('')}</datalist></div>
        <div class="campo"><label for="color">Color</label><select id="color" name="color" required>${opciones(listas.colores, v.color, 'Elegir…')}</select></div>
        <div class="campo"><label for="raza">Raza</label><select id="raza" name="raza" required>${opciones(listas.razas, v.raza, 'Elegir…')}</select></div>
        <div class="campo"><label for="ubicacion">Campo y potrero</label><select id="ubicacion" name="ubicacion" required>${opcionesUbicacion(ubicacion, 'Elegir…')}</select></div>
        <div class="campo"><label for="origen">Origen de compra (opcional)</label><input id="origen" name="origen" value="${esc(v.origen)}" maxlength="200"></div>
        <div class="campo"><label for="fecha_compra">Fecha de compra (opcional)</label><input id="fecha_compra" name="fecha_compra" type="date" value="${esc(v.fecha_compra)}" max="${hoy}"></div>
      </div>
      ${cajaError}
      <div class="acciones">
        <button class="principal">${a ? 'Guardar cambios' : 'Guardar'}</button>
        ${a ? `<a class="boton" href="#/animal/${a.id}">Cancelar</a>` : '<button value="otro">Guardar y cargar otro</button>'}
      </div>
    </form>`;

  const tipo = $('#tipo');
  const ajustar = () => {
    const ternero = tipo.value === 'Ternero';
    $('#c-sexo').hidden = !ternero;
    $('#sexo').required = ternero;
    $('#c-madre').hidden = !ternero && !a?.madre;
  };
  tipo.onchange = ajustar;
  ajustar();

  alEnviar($('form', vista), async (f, boton) => {
    const { ubicacion: u, ...dato } = Object.fromEntries(f);
    Object.assign(dato, separarUbicacion(u));
    if (dato.tipo !== 'Ternero') delete dato.sexo;
    if ($('#c-madre').hidden) delete dato.madre;
    const guardado = await api(a ? `animales/${a.id}` : 'animales', a ? 'PUT' : 'POST', dato);
    avisar(a ? 'Cambios guardados' : `Caravana ${guardado.caravana} cargada`);
    if (boton?.value === 'otro') {
      const { tipo: t, color, raza, campo, potrero, origen, fecha_compra } = guardado;
      ultimaCarga = { tipo: t, color, raza, campo, potrero, origen, fecha_compra };
      await verFormulario();
      $('#caravana').focus();
    } else {
      ultimaCarga = {};
      location.hash = `#/animal/${guardado.id}`;
    }
  });
  if (!a) $('#caravana').focus();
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
    b.onclick = async () => {
      try {
        listas.ubicaciones = await api('potreros', 'DELETE', { campo: b.dataset.campo, potrero: b.dataset.potrero });
        verCampos();
        avisar('Potrero quitado');
      } catch (e) { verCampos(e.message); }
    };
  });
}

/* ---------- Ingreso ---------- */

function verIngreso(crear, hayEmpresas, pideCodigo) {
  document.title = crear ? 'Crear empresa' : 'Entrar';
  vista.innerHTML = `
    <div class="ingreso">
      <h1>${crear ? 'Crear cuenta de empresa' : 'Entrar'}</h1>
      <form class="seccion" style="gap:18px">
        <div class="campo"><label for="nombre">Empresa</label><input id="nombre" name="nombre" required maxlength="60" autocomplete="username"></div>
        <div class="campo"><label for="clave">Contraseña</label>
          <input id="clave" name="clave" type="password" required maxlength="200" ${crear ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'}>
          ${crear ? '<small>Mínimo 8 caracteres.</small>' : ''}</div>
        ${crear ? '<div class="campo"><label for="repetida">Repetir contraseña</label><input id="repetida" type="password" required maxlength="200" autocomplete="new-password"></div>' : ''}
        ${crear && pideCodigo ? '<div class="campo"><label for="codigo">Código de alta</label><input id="codigo" name="codigo" type="password" required maxlength="200" autocomplete="off"><small>Te lo da quien administra el sistema.</small></div>' : ''}
        ${cajaError}
        <button class="principal" style="justify-content:center">${crear ? 'Crear empresa' : 'Entrar'}</button>
      </form>
      ${hayEmpresas ? `<button class="enlace" id="cambiar">${crear ? 'Ya tengo cuenta' : 'Crear cuenta para otra empresa'}</button>`
        : '<p class="tenue">Cada empresa tiene su propio rodeo y ve solamente sus animales.</p>'}
    </div>`;
  if (hayEmpresas) $('#cambiar').onclick = () => verIngreso(!crear, true, pideCodigo);
  alEnviar($('form', vista), async (f) => {
    if (crear && f.get('clave') !== $('#repetida').value) throw new Error('Las contraseñas no coinciden.');
    await api(crear ? 'empresas' : 'sesion', 'POST', Object.fromEntries(f));
    // Recargar deja la pantalla sin ningún dato de otra empresa.
    location.hash = '#/';
    location.reload();
  });
  $('#nombre').focus();
}

$('#salir').onclick = async () => {
  try {
    await api('sesion', 'DELETE');
    location.hash = '#/';
    location.reload();
  } catch (e) { avisar(e.message); }
};

/* ---------- Navegación ---------- */

async function navegar() {
  const [, ruta = '', parametro] = location.hash.split('/');
  document.title = { alta: 'Cargar animal', editar: 'Editar animal', campos: 'Campos' }[ruta] ?? 'Stock';
  document.querySelectorAll('[data-nav]').forEach((n) => {
    if (n.dataset.nav === (ruta || 'stock')) n.setAttribute('aria-current', 'page');
    else n.removeAttribute('aria-current');
  });
  try {
    listas = await api('listas');
    window.scrollTo(0, 0);
    if (ruta === 'animal') await verFicha(parametro);
    else if (ruta === 'editar') await verFormulario(parametro);
    else if (ruta === 'alta') await verFormulario(null, parametro ? decodeURIComponent(parametro) : '');
    else if (ruta === 'campos') verCampos();
    else await verStock();
    if (!vista.contains(document.activeElement)) vista.focus({ preventScroll: true });
  } catch (e) {
    vista.innerHTML = `<div class="vacio"><p>${esc(e.message)}</p><a class="boton" href="#/">Ver stock</a></div>`;
  }
}

$('#buscador').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const c = normalizar($('#buscar').value);
  if (!c) return;
  try {
    const exacto = (await api('animales')).find((a) => a.caravana === c);
    const destino = exacto ? `#/animal/${exacto.id}` : '#/';
    if (exacto) $('#buscar').value = '';
    else filtros = { caravana: c };
    if (location.hash === destino) navegar();
    else location.hash = destino;
  } catch (e) { avisar(e.message); }
});

// Volver a Stock desde el menú muestra el rodeo completo, sin la búsqueda anterior.
$('[data-nav="stock"]').addEventListener('click', () => {
  $('#buscar').value = '';
  delete filtros.caravana;
  if (['', '#/'].includes(location.hash)) navegar();
});
async function verRespaldo() {
  const pie = $('#respaldo');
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
    sesion = await api('sesion');
  } catch (e) {
    vista.innerHTML = `<div class="vacio"><p>${esc(e.message)}</p></div>`;
    return;
  }
  if (!sesion.empresa) return verIngreso(!sesion.hayEmpresas, sesion.hayEmpresas, sesion.pideCodigo);
  empresa = sesion.empresa;
  $('#empresa').textContent = empresa.nombre;
  $('#empresa').title = empresa.nombre;
  $('.barra').hidden = false;
  window.addEventListener('hashchange', navegar);
  setTimeout(verRespaldo, 4000);
  setInterval(verRespaldo, 60 * 1000);
  navegar();
}
iniciar();
