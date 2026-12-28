// Leer una caravana con la cámara, sin señal. La foto no se guarda ni sale del dispositivo.
import { elegirCaravanas } from './entender.js';
import { bajar, estaLista, PARTES, traer } from './ia/ia.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Botón para poner al lado de un campo de caravana.
export const botonCamara = (campo) => `<button type="button" class="camara" data-camara="${campo}" aria-label="Leer la caravana con la cámara" title="Leer con la cámara"><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg></button>`;

// Pide permiso para bajar lo necesario. Devuelve true cuando quedó listo.
export function preparar(parte) {
  return new Promise((ok) => {
    const d = document.createElement('dialog');
    d.className = 'bajar';
    d.innerHTML = `<h2>${esc(PARTES[parte].nombre)}</h2>
      <p>Hace falta bajar ${PARTES[parte].megas} MB, una sola vez. Después funciona sin señal. Conviene hacerlo con wifi.</p>
      <progress max="1" hidden aria-label="Bajando"></progress><p class="error" role="alert" hidden></p>
      <div class="acciones"><button class="principal">Bajar ahora</button><button data-no>Ahora no</button></div>`;
    document.body.append(d);
    const [si, no] = d.querySelectorAll('button'), error = d.querySelector('.error'), barra = d.querySelector('progress');
    let listo = false;
    d.addEventListener('close', () => { d.remove(); ok(listo); });
    no.onclick = () => d.close();
    si.onclick = async () => {
      si.disabled = true;
      si.textContent = 'Bajando…';
      error.hidden = true;
      barra.hidden = false;
      try {
        await bajar(parte, (v) => { barra.value = v; });
        listo = true;
        d.close();
      } catch (e) {
        error.textContent = e.message;
        error.hidden = false;
        barra.hidden = true;
        si.disabled = false;
        si.textContent = 'Probar de nuevo';
      }
    };
    d.showModal();
  });
}

// conocidas: caravanas del rodeo. Devuelve la elegida, o null si se canceló.
export async function leerConCamara(conocidas) {
  if (!await estaLista('camara') && !await preparar('camara')) return null;
  const d = document.createElement('dialog');
  d.className = 'visor';
  d.innerHTML = `<div class="visor-foto"><video playsinline muted autoplay></video><div class="visor-marco" aria-hidden="true"></div></div>
    <div class="visor-pie"><p role="status">Poné la caravana adentro del marco.</p><div class="visor-opciones"></div>
      <div class="acciones"><button class="principal" data-leer>Leer</button><label class="boton" hidden>Sacar foto<input type="file" accept="image/*" capture="environment" class="oculto"></label><button data-cerrar>Cancelar</button></div></div>`;
  document.body.append(d);
  const $ = (s) => d.querySelector(s);
  const video = $('video'), estado = $('[role=status]'), leer = $('[data-leer]');
  let flujo;
  const elegida = new Promise((ok) => {
    let valor = null;
    d.addEventListener('close', () => {
      flujo?.getTracks().forEach((t) => t.stop());
      d.remove();
      ok(valor);
    });
    $('[data-cerrar]').onclick = () => d.close();
    $('.visor-opciones').onclick = (ev) => {
      const b = ev.target.closest('[data-caravana-leida]');
      if (b) { valor = b.dataset.caravanaLeida; d.close(); }
    };
  });

  const reconocer = async (foto) => {
    leer.disabled = true;
    estado.textContent = 'Leyendo…';
    $('.visor-opciones').innerHTML = '';
    await new Promise((r) => setTimeout(r, 30)); // deja que se vea el aviso antes de ponerse a leer
    try {
      const { leerTextos } = await import('./ia/lector.js');
      const opciones = elegirCaravanas(await leerTextos(foto, traer), conocidas);
      estado.textContent = opciones.length ? 'Tocá la correcta, o leé de nuevo.' : 'No se pudo leer. Acercate, limpiá la caravana o buscá mejor luz.';
      $('.visor-opciones').innerHTML = opciones.map((o) => `<button data-caravana-leida="${esc(o.caravana)}">${esc(o.caravana)}<small>${o.conocida ? 'Está en el rodeo' : 'No está cargada'}</small></button>`).join('');
      $('.visor-opciones button')?.focus();
    } catch (e) {
      console.error(e);
      estado.textContent = 'No se pudo leer en este dispositivo. Escribí el número a mano.';
    }
    leer.disabled = false;
    leer.textContent = 'Leer de nuevo';
  };

  d.showModal();
  try {
    flujo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (!d.open) flujo.getTracks().forEach((t) => t.stop());
    video.srcObject = flujo;
    leer.onclick = () => {
      if (!video.videoWidth) return;
      // Solo lo que está adentro del marco: así no lee otras caravanas ni el fondo.
      const v = video.getBoundingClientRect(), m = $('.visor-marco').getBoundingClientRect();
      const e = Math.max(v.width / video.videoWidth, v.height / video.videoHeight); // el video llena el cuadro (object-fit: cover)
      const c = document.createElement('canvas');
      c.width = Math.round(m.width / e);
      c.height = Math.round(m.height / e);
      c.getContext('2d').drawImage(video, video.videoWidth / 2 - c.width / 2, video.videoHeight / 2 - c.height / 2, c.width, c.height, 0, 0, c.width, c.height);
      reconocer(c);
    };
  } catch {
    // Sin permiso para el video: queda la cámara del teléfono.
    $('.visor-foto').hidden = true;
    leer.hidden = true;
    $('label').hidden = false;
    estado.textContent = 'Sacale una foto de cerca a la caravana.';
    $('input').onchange = async (ev) => {
      const archivo = ev.target.files[0];
      if (!archivo) return;
      ev.target.value = '';
      try { await reconocer(await createImageBitmap(archivo)); } catch { estado.textContent = 'No se pudo abrir esa foto.'; }
    };
  }
  return elegida;
}
