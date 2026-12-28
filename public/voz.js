// Cargar hablando. El audio se graba y se entiende en el dispositivo, sin señal: no sale de acá.
// Lo entendido se muestra para revisar; recién al guardar entra como cualquier otra carga (y a la cola, si no hay señal).
import { $, alEnviar, api, avisar, buscarEn, cajaError, esc, fecha as verFecha, listasActuales, nombrar, num, opciones, vista } from './app.js';
import { botonCamara, preparar } from './camara.js';
import { entenderAudio } from './entender.js';
import { abrirVoz, estaLista } from './ia/ia.js';

const MAXIMO = 60; // segundos
const diaDe = (ms) => new Date(ms).toLocaleDateString('sv-SE');

/* ---------- Audios guardados en el dispositivo ---------- */

let deposito;
async function usar(modo, accion) {
  const db = await (deposito ??= new Promise((ok, mal) => {
    const p = indexedDB.open('rodeo-audios', 1);
    p.onupgradeneeded = () => p.result.createObjectStore('audios', { keyPath: 'id' });
    p.onsuccess = () => ok(p.result);
    p.onerror = () => { deposito = null; mal(p.error); };
  }));
  return new Promise((ok, mal) => {
    const tx = db.transaction('audios', modo, { durability: 'strict' });
    const r = accion(tx.objectStore('audios'));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = tx.onabort = () => mal(tx.error);
  });
}
export const audiosDe = async (empresa) => {
  try { return (await usar('readonly', (a) => a.getAll())).filter((x) => x.empresa === empresa).sort((x, y) => x.id - y.id); } catch { return []; }
};
const guardarAudio = (x) => usar('readwrite', (a) => a.put(x));
const borrarAudio = (id) => usar('readwrite', (a) => a.delete(id));

/* ---------- Entender ---------- */

let modelo, reloj;
async function escribirLoDicho({ sonido }) {
  clearTimeout(reloj);
  const m = await (modelo ??= abrirVoz().catch((e) => { modelo = null; throw e; }));
  // Ocupa bastante memoria: si no se usa por un rato, se cierra.
  const soltar = () => { reloj = setTimeout(() => { m.terminate(); modelo = null; }, 120_000); };
  try {
    const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(sonido.slice(0));
    const cola = 8000, datos = new Float32Array(audio.length + cola); // un poco de silencio al final cierra la última palabra
    datos.set(audio.getChannelData(0));
    const r = new m.KaldiRecognizer(16000);
    const partes = [];
    const tramos = Math.ceil(datos.length / 4000);
    try {
      await new Promise((ok, mal) => {
        // Contesta una vez por tramo y una más al terminar.
        let faltan = tramos + 1;
        const una = () => { if (--faltan === 0) ok(); };
        r.on('partialresult', una);
        r.on('result', (x) => { if (x.result.text) partes.push(x.result.text); una(); });
        setTimeout(() => (partes.length ? ok() : mal(new Error('El reconocimiento no contestó.'))), 30_000 + audio.duration * 4000);
        for (let k = 0; k < datos.length; k += 4000) r.acceptWaveformFloat(datos.slice(k, k + 4000), 16000);
        r.retrieveFinalResult();
      });
    } finally { r.remove(); }
    return partes.join(' ');
  } finally { soltar(); }
}

/* ---------- Pantalla ---------- */

const QUE = [['peso', 'Pesaje'], ['tacto', 'Tacto'], ['sanidad', 'Vacuna o tratamiento'], ['problema', 'Problema'], ['parto', 'Parto'], ['aborto', 'Pérdida de preñez'], ['servicio', 'Servicio'], ['baja', 'Muerte']];

let numero = 0;
function tarjeta(c, dia, animales, simple) {
  const n = ++numero, listas = listasActuales();
  const de = (id) => animales.find((a) => a.id === id);
  const caravanas = c.ids?.length === c.caravanas?.length ? c.ids.map((id) => nombrar(de(id))).join(', ') : (c.caravanas ?? []).join(', ');
  const campo = (id, rotulo, control, clase = '') => `<div class="campo ${clase}"><label for="v${n}-${id}">${rotulo}</label>${control}</div>`;
  const elegir = (id, lista, elegida, vacia = 'Elegir…') => `<select id="v${n}-${id}" name="${id}">${opciones(lista, elegida, vacia)}</select>`;
  const extra = (que) => ({
    peso: () => campo('kilos', 'Kilos', `<input id="v${n}-kilos" name="kilos" type="number" min="5" max="2000" step="0.1" inputmode="decimal" value="${esc(c.kilos)}">`),
    tacto: () => campo('resultado', 'Resultado', elegir('resultado', ['Preñada', 'Vacía'], c.resultado))
      + campo('meses', 'Meses (opcional)', `<input id="v${n}-meses" name="meses" type="number" min="1" max="9" step="0.5" inputmode="decimal" value="${esc(c.meses)}">`),
    parto: () => campo('resultado', 'Cría', elegir('resultado', ['Cría viva', 'Cría muerta'], c.resultado)),
    servicio: () => campo('metodo', 'Cómo', elegir('metodo', listas.metodosServicio, c.metodo)),
    sanidad: () => campo('tratamiento', 'Tratamiento', elegir('tratamiento', listas.tratamientos, c.tratamiento))
      + campo('producto', 'Producto o vacuna', `<input id="v${n}-producto" name="producto" maxlength="80" autocomplete="off" value="${esc(c.producto)}">`)
      + campo('dosis', 'Dosis (opcional)', `<input id="v${n}-dosis" name="dosis" maxlength="80" autocomplete="off" value="${esc(c.dosis)}">`),
    problema: () => campo('problema', 'Problema', elegir('problema', listas.problemas, c.problema))
      + campo('detalle', 'Detalle', `<textarea id="v${n}-detalle" name="detalle" rows="2" maxlength="500">${esc(c.detalle)}</textarea>`, 'ancho'),
  }[que]?.() ?? '');
  const el = document.createElement('fieldset');
  el.className = 'dicho';
  el.innerHTML = `<legend class="oculto">Carga</legend>
    <div class="linea-form">
      ${campo('que', 'Qué se hizo', `<select id="v${n}-que" name="que"><option value="">Elegir…</option>${QUE.filter(([q]) => !(simple && q === 'baja')).map(([q, t]) => `<option value="${q}"${q === c.que ? ' selected' : ''}>${t}</option>`).join('')}</select>`)}
      ${campo('caravanas', 'Caravana', `<div class="con-camara"><input id="v${n}-caravanas" name="caravanas" list="v-lista" autocomplete="off" value="${esc(caravanas)}">${botonCamara(`v${n}-caravanas`)}</div>`)}
      ${campo('fecha', 'Fecha', `<input id="v${n}-fecha" name="fecha" type="date" value="${esc(c.fecha ?? dia)}" max="${diaDe(Date.now())}">`)}
    </div>
    <div class="linea-form" data-extra></div>
    <p class="aviso-dicho"></p>
    <p class="error" role="alert" hidden></p>
    <div class="acciones"><button type="button" class="enlace" data-sacar>Quitar esta</button></div>`;
  const e = (s) => el.querySelector(s);
  const ajustar = () => {
    const que = e('[name=que]').value;
    e('[data-extra]').innerHTML = extra(que);
    e('[data-extra]').hidden = !e('[data-extra]').innerHTML;
    e(`label[for="v${n}-caravanas"]`).textContent = que === 'sanidad' ? 'Caravanas, separadas con coma' : 'Caravana';
  };
  e('[name=que]').onchange = ajustar;
  ajustar();
  const faltan = [!c.que && 'qué se hizo', !caravanas && 'la caravana'].filter(Boolean);
  e('.aviso-dicho').textContent = c.manual ? '' : c.dudosas ? 'Hay más de un animal con ese número: elegilo de la lista, con su color.'
    : c.caravanas?.length && c.ids.length < c.caravanas.length ? 'Una caravana no está en el rodeo: revisá el número.'
      : faltan.length ? `No se entendió ${faltan.join(' ni ')}.` : '';
  e('.aviso-dicho').hidden = !e('.aviso-dicho').textContent;
  e('[name=caravanas]').addEventListener('input', () => { e('.aviso-dicho').hidden = true; });

  // Controla lo escrito y devuelve lo que se va a guardar, o null si falta algo (lo marca en la tarjeta).
  el.revisar = () => {
    const f = Object.fromEntries([...el.querySelectorAll('[name]')].map((x) => [x.name, x.value]));
    const error = e('.error');
    error.hidden = true;
    try {
      if (!f.que) throw new Error('Elegí qué se hizo.');
      const ids = [...new Set(f.caravanas.split(',').filter((x) => x.trim()).map((x) => buscarEn(animales, x, 'en el rodeo').id))];
      if (!ids.length) throw new Error('Escribí el número de caravana.');
      if (f.que !== 'sanidad' && ids.length > 1) throw new Error('Para esto, poné una sola caravana.');
      if (f.que === 'peso' && !f.kilos) throw new Error('Faltan los kilos.');
      if (f.que === 'tacto' && !f.resultado) throw new Error('Elegí si está preñada o vacía.');
      if (f.que === 'parto' && !f.resultado) throw new Error('Elegí si la cría nació viva o muerta.');
      if (f.que === 'servicio' && !f.metodo) throw new Error('Elegí cómo fue el servicio.');
      if (f.que === 'sanidad' && !f.tratamiento) throw new Error('Elegí el tratamiento.');
      if (f.que === 'sanidad' && f.tratamiento === 'Vacuna' && !f.producto.trim()) throw new Error('Falta decir qué vacuna.');
      if (f.que === 'problema' && !f.problema) throw new Error('Elegí el problema.');
      const detalle = { peso: `${num(Number(f.kilos), 1)} kilos`, tacto: [f.resultado, f.resultado === 'Preñada' && f.meses && `${num(Number(f.meses), 1)} ${Number(f.meses) === 1 ? 'mes' : 'meses'}`].filter(Boolean).join(', '),
        parto: f.resultado, servicio: f.metodo, sanidad: [f.tratamiento, f.producto, f.dosis && `dosis ${f.dosis}`].filter(Boolean).join(', '), problema: [f.problema, f.detalle].filter(Boolean).join(': ') }[f.que] ?? '';
      return { ids, caravanas: ids.map((id) => nombrar(de(id))), que: QUE.find(([q]) => q === f.que)[1], detalle, fecha: f.fecha || dia, f };
    } catch (x) {
      error.textContent = x.message;
      error.hidden = false;
      return null;
    }
  };
  // Guarda por el mismo camino que las demás pantallas.
  el.guardar = async ({ ids, fecha, f }) => {
    const error = e('.error');
    try {
      const uno = `animales/${ids[0]}`;
      if (f.que === 'peso') await api(`${uno}/pesajes`, 'POST', { kilos: f.kilos, fecha });
      else if (f.que === 'sanidad') await api('sanidad', 'POST', { ids, tratamiento: f.tratamiento, producto: f.producto, dosis: f.dosis, fecha });
      else if (f.que === 'problema') await api(`${uno}/problemas`, 'POST', { problema: f.problema, detalle: f.detalle, fecha });
      else if (f.que === 'baja') await api(`${uno}/baja`, 'POST', { motivo: 'Muerte', fecha });
      else await api('eventos', 'POST', { ids, tipo: { tacto: 'Tacto', parto: 'Parto', aborto: 'Aborto', servicio: 'Servicio' }[f.que], fecha,
        ...(f.resultado !== undefined && { resultado: f.resultado }), ...(f.que === 'tacto' && f.resultado === 'Preñada' && { meses: f.meses }), ...(f.metodo !== undefined && { metodo: f.metodo }) });
      el.remove();
      return true;
    } catch (x) {
      error.textContent = x.message;
      error.hidden = false;
      return false;
    }
  };
  return el;
}

// Última confirmación, con la caravana bien grande: es lo que más se puede oír mal.
function confirmarCargas(cargas) {
  return new Promise((ok) => {
    const d = document.createElement('dialog');
    d.className = 'confirmar-voz';
    d.setAttribute('aria-labelledby', 'cv-titulo');
    d.innerHTML = `<h2 id="cv-titulo">${cargas.length === 1 ? '¿Está bien esta carga?' : `¿Están bien estas ${cargas.length} cargas?`}</h2>
      <ul>${cargas.map((c) => `<li><strong>${c.caravanas.map(esc).join('<br>')}</strong><div><b>${esc(c.que)}</b>${c.detalle ? `<br>${esc(c.detalle)}` : ''}<br><span class="tenue">${verFecha(c.fecha)}</span></div></li>`).join('')}</ul>
      <div class="acciones"><button class="principal" data-si>Sí, guardar</button><button data-no>No, corregir</button></div>`;
    document.body.append(d);
    let si = false;
    d.addEventListener('close', () => { d.remove(); ok(si); });
    $('[data-si]', d).onclick = () => { si = true; d.close(); };
    $('[data-no]', d).onclick = () => d.close();
    d.showModal();
  });
}

export async function verAudios(empresa, simple) {
  const animales = await api('animales');
  let lista = await audiosDe(empresa.id);
  let hayVoz = await estaLista('voz');
  const aca = location.hash;
  vista.innerHTML = `<h1>Cargar hablando</h1>
    <section class="seccion grabador">
      <button class="principal" id="grabar" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5"/></svg><span>Tocá y hablá</span></button>
      <p id="v-estado" role="status" class="tenue">Decí la caravana y qué le hiciste. Funciona sin señal.</p>
      <details><summary>Qué se puede decir</summary><ul class="ejemplos">
        <li>«Caravana 123, pesó 345 kilos»</li><li>«La 47 está preñada de cinco meses. La 48, vacía»</li><li>«Vacuna aftosa a la 7, la 8 y la 19»</li>
        <li>«La 62 tiene un problema en la pata, le puse antibiótico»</li><li>«Ayer parió la 15, cría viva»</li></ul>
        <p class="tenue">Hablá cerca del teléfono y tapalo del viento. Para cargar un animal nuevo, usá «Cargar animal».</p></details>
    </section>
    <datalist id="v-lista">${animales.map((a) => `<option value="${esc(nombrar(a))}">${esc(a.tipo)}</option>`).join('')}</datalist>
    <div id="v-falta"></div><div id="v-audios"></div>`;
  const estado = $('#v-estado'), boton = $('#grabar');
  const seVe = () => location.hash === aca && boton.isConnected;

  const ofrecerVoz = () => {
    $('#v-falta').innerHTML = hayVoz ? '' : `<section class="seccion"><p>Para que Rodeo entienda lo que decís, hay que bajar la voz una sola vez, con wifi. Mientras tanto podés grabar igual: los audios quedan guardados acá.</p>
      <div><button id="bajar-voz">Bajar la voz</button></div></section>`;
    if ($('#bajar-voz')) $('#bajar-voz').onclick = async () => {
      if (!await preparar('voz')) return;
      hayVoz = true;
      ofrecerVoz();
      for (const x of lista) if (x.texto === undefined) await procesar(x);
    };
  };

  const poner = (x) => {
    const vieja = $(`#audio-${x.id}`);
    const caja = document.createElement('section');
    caja.id = `audio-${x.id}`;
    caja.className = 'seccion audio';
    const cuando = new Date(x.id).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    caja.innerHTML = `<h2>Audio del ${cuando}</h2><audio controls preload="metadata"></audio>
      ${x.texto === undefined ? '<p class="tenue">Todavía sin escuchar.</p>' : x.texto ? `<p class="se-entendio">Se entendió: «${esc(x.texto)}»</p>` : '<p>No se entendió ninguna palabra. Escuchalo y cargalo a mano, o grabá de nuevo.</p>'}
      <form><div class="dichos"></div>${cajaError}
        <div class="acciones"><button class="principal" data-guardar>Guardar</button><button type="button" data-otra>Agregar otra carga</button><button type="button" class="enlace" data-borrar>Borrar audio</button></div></form>`;
    const url = URL.createObjectURL(new Blob([x.sonido], { type: x.formato }));
    $('audio', caja).src = url;
    if (vieja) vieja.replaceWith(caja); else $('#v-audios').prepend(caja);
    const dichos = $('.dichos', caja), dia = diaDe(x.id);
    const sumar = (c) => {
      const t = tarjeta(c, dia, animales, simple);
      $('[data-sacar]', t).onclick = () => { t.remove(); mirar(); };
      dichos.append(t);
      mirar();
    };
    const mirar = () => { $('[data-guardar]', caja).hidden = !dichos.children.length; };
    if (x.texto !== undefined) {
      const cargas = entenderAudio(x.texto, { animales, productos: listasActuales().productos, dia });
      for (const c of cargas.length ? cargas : [{ manual: true }]) sumar(c);
    }
    mirar();
    $('[data-otra]', caja).onclick = () => sumar({ manual: true });
    $('[data-borrar]', caja).onclick = async () => {
      if (!confirm('¿Borrar este audio? Lo que se dijo y no se guardó se pierde.')) return;
      await terminar();
    };
    const terminar = async () => {
      await borrarAudio(x.id);
      lista = lista.filter((y) => y.id !== x.id);
      URL.revokeObjectURL(url);
      caja.remove();
    };
    alEnviar($('form', caja), async () => {
      const tarjetas = [...dichos.children], cargas = tarjetas.map((t) => t.revisar());
      if (cargas.includes(null)) throw new Error('Todavía no se guardó nada. Corregí lo marcado y probá de nuevo.');
      if (!await confirmarCargas(cargas)) return;
      let bien = 0;
      for (const [k, t] of tarjetas.entries()) if (await t.guardar(cargas[k])) bien++;
      if (dichos.children.length) throw new Error(bien ? 'Lo demás se guardó. Corregí lo que quedó y guardá de nuevo.' : 'Corregí lo marcado y guardá de nuevo.');
      await terminar();
      avisar(bien === 1 ? 'Guardado' : `${bien} cargas guardadas`);
      boton.focus();
    });
  };

  const procesar = async (x) => {
    if (!hayVoz || !seVe()) return;
    estado.textContent = 'Escuchando el audio…';
    try {
      x.texto = await escribirLoDicho(x);
      await guardarAudio(x);
      if (!seVe()) return;
      poner(x);
      estado.textContent = 'Revisá lo que se entendió y guardalo.';
      $(`#audio-${x.id}`).scrollIntoView({ block: 'nearest' });
    } catch (e) {
      console.error(e);
      if (seVe()) estado.textContent = 'No se pudo entender en este dispositivo. El audio quedó guardado: escuchalo y cargalo a mano.';
    }
  };

  ofrecerVoz();
  lista.forEach(poner);

  let parar = null;
  boton.onclick = async () => {
    if (parar) return parar();
    let flujo;
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: false, autoGainControl: true } });
    } catch {
      estado.textContent = 'Rodeo no puede usar el micrófono. Dale permiso en los ajustes del navegador y probá de nuevo.';
      return;
    }
    const g = new MediaRecorder(flujo), trozos = [], desde = Date.now();
    g.ondataavailable = (ev) => { if (ev.data.size) trozos.push(ev.data); };
    const contar = setInterval(() => {
      const s = Math.floor((Date.now() - desde) / 1000);
      estado.textContent = `Grabando… ${s} s. Tocá para terminar.`;
      if (s >= MAXIMO || !seVe()) parar?.(); // al salir de la pantalla no sigue grabando, y lo grabado queda
    }, 250);
    parar = () => { if (g.state !== 'inactive') g.stop(); };
    g.onstop = async () => {
      clearInterval(contar);
      parar = null;
      flujo.getTracks().forEach((t) => t.stop());
      boton.setAttribute('aria-pressed', 'false');
      $('span', boton).textContent = 'Tocá y hablá';
      const blob = new Blob(trozos, { type: g.mimeType });
      if (!blob.size || Date.now() - desde < 600) { estado.textContent = 'Muy corto: tocá, hablá y tocá de nuevo al terminar.'; return; }
      const x = { id: desde, empresa: empresa.id, sonido: await blob.arrayBuffer(), formato: g.mimeType };
      try { await guardarAudio(x); } catch {
        estado.textContent = 'No se pudo guardar el audio. Puede que el dispositivo no tenga espacio.';
        return;
      }
      lista.push(x);
      if (!seVe()) return;
      poner(x);
      estado.textContent = 'Audio guardado en este dispositivo.';
      await procesar(x);
    };
    g.start();
    boton.setAttribute('aria-pressed', 'true');
    $('span', boton).textContent = 'Terminar';
  };
  for (const x of lista) if (x.texto === undefined) await procesar(x);
}
