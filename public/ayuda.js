// Ayuda corta: un recorrido por la página de verdad, marcando los botones reales.
// Sale solo la primera vez en cada dispositivo y se repite desde "Ayuda". Funciona sin señal.
import { $, esc, vista } from './app.js';
import { preparar } from './camara.js';
import { estaLista, PARTES } from './ia/ia.js';

// ir: pantalla que se abre. marca: botón que se resalta (si no está a la vista, el texto va al centro).
const recorrido = (simple) => [
  { ir: '#/', marca: simple ? '#buscar-grande > div' : '#buscador', titulo: 'Buscá por la caravana',
    texto: simple ? 'Escribí el número acá y se abre la ficha del animal. Desde la ficha lo pesás, lo vacunás o anotás un problema.' : 'Escribí el número acá y se abre la ficha del animal, con todo lo que le hiciste y lo que falta.' },
  { ir: '#/tacto', marca: '[data-camara="t-caravana"]', titulo: 'O leela con la cámara',
    texto: 'Este botón está al lado de cada caravana. Apuntás, lee el número y te pregunta si está bien.' },
  { ir: '#/audio', marca: '#grabar', titulo: 'También podés hablar',
    texto: 'Tocás y decís, por ejemplo: «la 47, preñada de cinco meses». Te muestra lo que entendió y no guarda nada sin tu confirmación.' },
  { ir: '#/', titulo: 'Funciona sin señal', muestra: 'Sin señal. 2 cargas por subir.',
    texto: 'Vas a ver este aviso arriba. Seguí cargando: se sube cuando vuelve la señal. En iPhone, abrí Rodeo con señal para que suba.' },
  ...(simple ? [] : [{ ir: '#/', marca: '#ir-historial', titulo: 'Mirá quién hizo cada cambio',
    texto: 'Acá queda todo lo que se carga, se corrige o se borra. Si algo está mal, se corrige desde la ficha del animal.' }]),
];
const clave = (simple) => `rodeo-recorrido-${simple ? 'simple' : 'general'}`;

// Recorre los pasos encima de la página. Al terminar vuelve a la pantalla indicada.
function recorrer(pasos, alCerrar) {
  const d = document.createElement('dialog');
  d.className = 'recorrido';
  d.innerHTML = `<div class="foco"></div><div class="globo"><p class="puntos" aria-hidden="true">${pasos.length > 1 ? pasos.map(() => '<i></i>').join('') : ''}</p>
    <div aria-live="polite"><h2></h2><p class="muestra"></p><p class="explica"></p></div>
    <div class="acciones"><button class="principal" data-sigue></button><button data-antes>Volver</button><button class="enlace" data-saltar>Saltar</button></div></div>`;
  document.body.append(d);
  const foco = $('.foco', d), globo = $('.globo', d);
  let i = 0, turno = 0;

  const buscado = () => {
    const el = pasos[i].marca && document.querySelector(pasos[i].marca), r = el?.getBoundingClientRect();
    return r?.width ? { el, r } : null;
  };
  // Se acomoda todo el tiempo: la página puede moverse mientras termina de cargar.
  const ubicar = () => {
    const b = buscado(), alto = innerHeight, ancho = innerWidth, g = globo.getBoundingClientRect();
    d.classList.toggle('sin-foco', !b);
    if (!b) {
      Object.assign(foco.style, { left: `${ancho / 2}px`, top: `${alto / 2}px`, width: '0px', height: '0px' });
      Object.assign(globo.style, { left: `${(ancho - g.width) / 2}px`, top: `${(alto - g.height) / 2}px` });
      return;
    }
    const { r } = b, aire = 8;
    Object.assign(foco.style, { left: `${r.left - aire}px`, top: `${r.top - aire}px`, width: `${r.width + aire * 2}px`, height: `${r.height + aire * 2}px`,
      borderRadius: getComputedStyle(b.el).borderRadius === '50%' ? '50%' : '' });
    const abajo = r.bottom + aire + 16, arriba = r.top - aire - 16 - g.height;
    const y = abajo + g.height <= alto - 8 ? abajo : arriba >= 8 ? arriba : alto - g.height - 8;
    Object.assign(globo.style, { left: `${Math.min(Math.max(12, r.left + r.width / 2 - g.width / 2), ancho - g.width - 12)}px`, top: `${Math.max(8, y)}px` });
  };
  const mostrar = async (n) => {
    i = n;
    const este = ++turno, p = pasos[n], ultimo = n === pasos.length - 1;
    globo.classList.add('cambia');
    if ((location.hash || '#/') !== p.ir) location.hash = p.ir;
    if (p.marca) for (let k = 0; k < 40 && !buscado(); k++) await new Promise((r) => setTimeout(r, 75));
    if (este !== turno || !d.open) return;
    buscado()?.el.scrollIntoView({ block: 'center' });
    $('h2', d).textContent = p.titulo;
    $('.explica', d).textContent = p.texto;
    $('.muestra', d).textContent = p.muestra ?? '';
    $('.muestra', d).hidden = !p.muestra;
    $('[data-sigue]', d).textContent = !ultimo ? 'Siguiente' : pasos.length > 1 ? 'Empezar a usar Rodeo' : 'Entendido';
    $('[data-antes]', d).hidden = !n;
    $('[data-saltar]', d).hidden = ultimo;
    d.querySelectorAll('.puntos i').forEach((x, k) => x.classList.toggle('va', k === n));
    ubicar();
    globo.classList.remove('cambia');
    $('[data-sigue]', d).focus({ preventScroll: true });
  };
  const sigue = () => (i === pasos.length - 1 ? d.close() : mostrar(i + 1));
  const reloj = setInterval(ubicar, 150);
  addEventListener('resize', ubicar);
  d.addEventListener('close', () => {
    clearInterval(reloj);
    removeEventListener('resize', ubicar);
    d.remove();
    alCerrar();
  });
  $('[data-sigue]', d).onclick = sigue;
  foco.onclick = sigue; // tocar el botón marcado también avanza
  $('[data-antes]', d).onclick = () => mostrar(i - 1);
  $('[data-saltar]', d).onclick = () => d.close();
  d.setAttribute('aria-label', 'Cómo se usa Rodeo');
  d.showModal();
  mostrar(0);
}
const irA = (hash) => { if (location.hash !== hash) location.hash = hash; };

export function mostrarPrimeraVez(simple) {
  if (localStorage.getItem(clave(simple))) return;
  recorrer(recorrido(simple), () => { localStorage.setItem(clave(simple), '1'); irA('#/'); });
}

export async function verAyuda(simple) {
  const pasos = recorrido(simple);
  const listas = await Promise.all(Object.keys(PARTES).map(async (p) => [p, await estaLista(p)]));
  vista.innerHTML = `<h1>Ayuda</h1>
    <section class="seccion"><h2>Conocé Rodeo en un minuto</h2><p>Te llevamos por la página y te mostramos cada botón.</p>
      <div><button class="principal" id="recorrer">Ver el recorrido</button></div></section>
    <section class="seccion"><h2>Mostrame solo una cosa</h2>
      <ul class="lista">${pasos.map((p, i) => `<li><div><strong>${esc(p.titulo)}</strong></div><button data-paso="${i}" aria-label="Mostrame: ${esc(p.titulo)}">Mostrame</button></li>`).join('')}</ul></section>
    <section class="seccion"><h2>Preparar este dispositivo</h2>
      <p>La cámara y la voz necesitan una descarga, una sola vez. Hacela con wifi, antes de ir al campo.</p>
      <ul class="lista">${listas.map(([p, si]) => `<li><div><strong>${esc(PARTES[p].nombre)}</strong><br><span class="tenue">${si ? 'Listo: funciona sin señal' : `Falta bajar ${PARTES[p].megas} MB`}</span></div>${si ? '' : `<button data-bajar="${p}">Bajar</button>`}</li>`).join('')}</ul></section>`;
  $('#recorrer').onclick = () => recorrer(pasos, () => irA('#/'));
  vista.querySelectorAll('[data-paso]').forEach((b) => { b.onclick = () => recorrer([pasos[b.dataset.paso]], () => irA('#/ayuda')); });
  vista.querySelectorAll('[data-bajar]').forEach((b) => { b.onclick = async () => { if (await preparar(b.dataset.bajar)) verAyuda(simple); }; });
}
