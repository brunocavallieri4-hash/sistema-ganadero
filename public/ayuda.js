// Ayuda corta: se muestra sola la primera vez en cada dispositivo y se puede volver a ver desde "Ayuda". Funciona sin señal.
import { $, esc, vista } from './app.js';
import { preparar } from './camara.js';
import { estaLista, PARTES } from './ia/ia.js';

const svg = (dibujo) => `<svg aria-hidden="true" viewBox="0 0 120 80" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${dibujo}</svg>`;
const CHAPA = '<path fill="#ffc916" d="M52 12h16l5 16h7a5 5 0 0 1 5 5v28a6 6 0 0 1-6 6H41a6 6 0 0 1-6-6V33a5 5 0 0 1 5-5h7z"/><circle cx="60" cy="20" r="3" fill="#fdfdfb"/>';
const DIBUJOS = {
  buscar: svg(`${CHAPA}<text x="60" y="56" text-anchor="middle" font-size="20" font-weight="700" fill="#1b3214" stroke="none">123</text><circle cx="91" cy="55" r="10" fill="#fdfdfb"/><path d="m98 62 9 9"/>`),
  rapido: svg('<path d="M14 26h10l5-8h14l5 8h10a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V30a4 4 0 0 1 4-4z"/><circle cx="36" cy="43" r="10"/><rect x="83" y="12" width="14" height="30" rx="7" fill="#ffc916"/><path d="M75 34a15 15 0 0 0 30 0M90 49v13M80 62h20"/>'),
  senal: svg('<rect x="22" y="8" width="36" height="64" rx="6"/><path d="M34 63h12"/><path d="M32 34l6 6 11-13" stroke="#3b7b2c"/><path d="M76 46a14 14 0 0 1 3-27 17 17 0 0 1 31 7 10 10 0 0 1-2 20H76z" fill="#e4eedb"/><path d="M93 66V34m-8 8 8-8 8 8"/>'),
  error: svg('<path d="M60 10 98 70H22z" fill="#ffc916"/><path d="M60 32v18M60 59v1"/>'),
};
const pasos = (simple) => [
  { dibujo: 'buscar', titulo: 'Buscá por la caravana', texto: simple ? 'Escribí el número y se abre la ficha del animal. Ahí podés pesarlo, vacunarlo o anotar un problema.' : 'Escribí el número arriba y se abre la ficha del animal, con todo lo que le hiciste y lo que falta.' },
  { dibujo: 'rapido', titulo: 'Con la cámara o hablando', texto: 'La cámara lee la caravana. En «Cargar hablando» decís, por ejemplo: «la 47, preñada de cinco meses». Siempre te muestra lo que entendió antes de guardar.' },
  { dibujo: 'senal', titulo: 'Funciona sin señal', texto: 'Lo que cargues queda en el teléfono y se sube cuando vuelve la señal. En iPhone, abrí Rodeo con señal para que suba.' },
  simple ? { dibujo: 'error', titulo: '¿Te equivocaste?', texto: 'Con este perfil no se borra nada. Avisale a quien usa el perfil General y lo corrige.' }
    : { dibujo: 'error', titulo: '¿Te equivocaste?', texto: 'Desde la ficha podés borrar lo mal cargado. Antes te muestra qué se pierde. En Historial ves quién hizo cada cambio.' },
];
const dibujar = (p) => `<div class="paso-dibujo">${DIBUJOS[p.dibujo]}</div><h2>${esc(p.titulo)}</h2><p>${esc(p.texto)}</p>`;
const clave = (simple) => `rodeo-ayuda-${simple ? 'simple' : 'general'}`;

export function mostrarPrimeraVez(simple) {
  if (localStorage.getItem(clave(simple))) return;
  const lista = pasos(simple), d = document.createElement('dialog');
  d.className = 'guia';
  d.setAttribute('aria-label', 'Cómo se usa Rodeo');
  document.body.append(d);
  d.addEventListener('close', () => { localStorage.setItem(clave(simple), '1'); d.remove(); });
  const pintar = (i) => {
    const ultimo = i === lista.length - 1;
    d.innerHTML = `${dibujar(lista[i])}<p class="tenue puntos">${i + 1} de ${lista.length}</p>
      <div class="acciones"><button class="principal" data-sigue>${ultimo ? 'Empezar' : 'Siguiente'}</button>${i ? '<button data-antes>Volver</button>' : '<button data-saltar>Saltar</button>'}</div>`;
    $('[data-sigue]', d).onclick = () => (ultimo ? d.close() : pintar(i + 1));
    if ($('[data-antes]', d)) $('[data-antes]', d).onclick = () => pintar(i - 1);
    if ($('[data-saltar]', d)) $('[data-saltar]', d).onclick = () => d.close();
    $('[data-sigue]', d).focus();
  };
  pintar(0);
  d.showModal();
}

export async function verAyuda(simple) {
  const listas = await Promise.all(Object.keys(PARTES).map(async (p) => [p, await estaLista(p)]));
  vista.innerHTML = `<h1>Ayuda</h1>
    <div class="pasos">${pasos(simple).map((p) => `<section class="seccion paso">${dibujar(p)}</section>`).join('')}</div>
    <section class="seccion"><h2>Preparar este teléfono</h2>
      <p>La cámara y la voz necesitan una descarga, una sola vez. Hacela con wifi, antes de ir al campo.</p>
      <ul class="lista">${listas.map(([p, si]) => `<li><div><strong>${esc(PARTES[p].nombre)}</strong><br><span class="tenue">${si ? 'Listo: funciona sin señal' : `Falta bajar ${PARTES[p].megas} MB`}</span></div>${si ? '' : `<button data-bajar="${p}">Bajar</button>`}</li>`).join('')}</ul></section>`;
  vista.querySelectorAll('[data-bajar]').forEach((b) => { b.onclick = async () => { if (await preparar(b.dataset.bajar)) verAyuda(simple); }; });
}
