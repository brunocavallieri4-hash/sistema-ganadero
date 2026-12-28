// Lee el número de una caravana en una foto. Todo pasa en el dispositivo: la foto no sale de acá.
// Dos modelos de PaddleOCR: uno encuentra los renglones con texto y el otro los lee.
const RAIZ = '/ia/';

let listo;
async function preparar(traer) {
  const ort = await import(`${RAIZ}ort.wasm.min.mjs`);
  ort.env.wasm.numThreads = 1; // con más hilos hacen falta permisos que la página no tiene
  ort.env.wasm.wasmPaths = RAIZ;
  ort.env.wasm.wasmBinary = await traer(`${RAIZ}ort-wasm-simd-threaded.wasm`);
  const abrir = async (n) => ort.InferenceSession.create(new Uint8Array(await traer(RAIZ + n)), { executionProviders: ['wasm'] });
  const busca = await abrir('busca.onnx');
  const lee = await abrir('lee.onnx');
  const letras = new TextDecoder().decode(await traer(`${RAIZ}letras.txt`)).replace(/\n$/, '').split(/\r?\n/);
  return { ort, busca, lee, letras: ['', ...letras, ' '] };
}
const motor = (traer) => (listo ??= preparar(traer).catch((e) => { listo = null; throw e; }));

const lienzo = (ancho, alto) => {
  const c = document.createElement('canvas');
  c.width = ancho; c.height = alto;
  return c;
};
const pixeles = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;

// Los modelos esperan azul, verde, rojo.
function tensor(ort, c, media, desvio) {
  const d = pixeles(c), n = c.width * c.height, x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) x[k * n + i] = (d[i * 4 + 2 - k] / 255 - media[k]) / desvio[k];
  return new ort.Tensor('float32', x, [1, 3, c.height, c.width]);
}

// Junta los puntos marcados como texto en renglones, cada uno con su inclinación.
function renglones(mapa, ancho, alto) {
  const visto = new Uint8Array(ancho * alto), salida = [];
  for (let inicio = 0; inicio < mapa.length; inicio++) {
    if (visto[inicio] || mapa[inicio] < 0.3) continue;
    const pila = [inicio], xs = [], ys = [];
    let suma = 0;
    visto[inicio] = 1;
    while (pila.length) {
      const p = pila.pop(), x = p % ancho, y = (p - x) / ancho;
      xs.push(x); ys.push(y); suma += mapa[p];
      for (const [q, vale] of [[p - 1, x > 0], [p + 1, x < ancho - 1], [p - ancho, y > 0], [p + ancho, y < alto - 1]]) {
        if (vale && !visto[q] && mapa[q] >= 0.3) { visto[q] = 1; pila.push(q); }
      }
    }
    const n = xs.length;
    if (n < 30 || suma / n < 0.5) continue;
    const cx = xs.reduce((a, b) => a + b) / n, cy = ys.reduce((a, b) => a + b) / n;
    let xx = 0, yy = 0, xy = 0;
    for (let i = 0; i < n; i++) { const a = xs[i] - cx, b = ys[i] - cy; xx += a * a; yy += b * b; xy += a * b; }
    let angulo = 0.5 * Math.atan2(2 * xy, xx - yy);
    // En un grupo casi cuadrado (un solo dígito) la inclinación no dice nada.
    const dif = Math.hypot(xx - yy, 2 * xy) / (xx + yy);
    if (dif < 0.35) angulo = 0;
    const c = Math.cos(angulo), s = Math.sin(angulo);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (let i = 0; i < n; i++) {
      const u = (xs[i] - cx) * c + (ys[i] - cy) * s, v = (ys[i] - cy) * c - (xs[i] - cx) * s;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const largo = u1 - u0 + 1, grueso = v1 - v0 + 1;
    const margen = (largo * grueso * 1.6) / (2 * (largo + grueso)); // el modelo marca solo el centro de las letras
    const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
    salida.push({ x: cx + um * c - vm * s, y: cy + um * s + vm * c, largo: largo + 2 * margen, grueso: grueso + 2 * margen, margen, angulo });
  }
  return salida.sort((a, b) => b.largo * b.grueso - a.largo * a.grueso).slice(0, 10);
}

async function leerRenglon({ ort, lee, letras }, foto, r) {
  const alto = 48, ancho = Math.max(48, Math.min(960, Math.round((r.largo / r.grueso) * alto)));
  const c = lienzo(Math.max(ancho, 160), alto), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#808080';
  g.fillRect(0, 0, c.width, alto);
  g.save();
  g.beginPath(); g.rect(0, 0, ancho, alto); g.clip();
  g.translate(ancho / 2, alto / 2);
  g.scale(ancho / r.largo, alto / r.grueso);
  g.rotate(-r.angulo);
  g.drawImage(foto, -r.x, -r.y);
  g.restore();
  const { [lee.outputNames[0]]: s } = await lee.run({ [lee.inputNames[0]]: tensor(ort, c, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]) });
  const [, pasos, clases] = s.dims;
  let texto = '', previa = 0, suma = 0, cuantas = 0;
  for (let t = 0; t < pasos; t++) {
    let mejor = 0;
    for (let k = 1; k < clases; k++) if (s.data[t * clases + k] > s.data[t * clases + mejor]) mejor = k;
    if (mejor && mejor !== previa) { texto += letras[mejor] ?? ''; suma += s.data[t * clases + mejor]; cuantas++; }
    previa = mejor;
  }
  return { texto: texto.trim(), confianza: cuantas ? suma / cuantas : 0, tamano: r.grueso };
}

// foto: imagen, video o canvas. Devuelve los textos encontrados: { texto, confianza (0 a 1), tamano }.
export async function leerTextos(foto, traer) {
  const m = await motor(traer);
  const ancho = foto.videoWidth || foto.naturalWidth || foto.width, alto = foto.videoHeight || foto.naturalHeight || foto.height;
  const escala = Math.min(1600 / Math.max(ancho, alto), 1);
  const entera = lienzo(Math.round(ancho * escala), Math.round(alto * escala));
  entera.getContext('2d', { willReadFrequently: true }).drawImage(foto, 0, 0, entera.width, entera.height);
  // De lejos el número es chico y de cerca llena la foto: se busca en los dos tamaños.
  const textos = [];
  for (const lado of [736, 352]) {
    const f = Math.min(lado / Math.max(entera.width, entera.height), 1);
    const chica = lienzo(Math.max(32, Math.round(entera.width * f / 32) * 32), Math.max(32, Math.round(entera.height * f / 32) * 32));
    chica.getContext('2d', { willReadFrequently: true }).drawImage(entera, 0, 0, chica.width, chica.height);
    const { [m.busca.outputNames[0]]: mapa } = await m.busca.run({ [m.busca.inputNames[0]]: tensor(m.ort, chica, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) });
    const ex = entera.width / chica.width, ey = entera.height / chica.height;
    for (const r of renglones(mapa.data, chica.width, chica.height)) {
      const real = { x: r.x * ex, y: r.y * ey, largo: r.largo * ex, grueso: r.grueso * ey, margen: r.margen * ey, angulo: r.angulo };
      let t = await leerRenglon(m, entera, real);
      // Lectura dudosa: puede haber entrado el código de barras de arriba. Se prueba con un recorte más justo.
      if (t.confianza < 0.9) {
        for (const [quita, baja] of [[0.7, 0], [0.7, 0.7], [1.2, 1.2]]) {
          const otra = await leerRenglon(m, entera, { ...real, y: real.y + real.margen * baja, grueso: real.grueso - real.margen * quita });
          if (otra.confianza > t.confianza && otra.texto.length >= t.texto.length) t = otra;
        }
      }
      if (t.texto) textos.push({ ...t, tamano: t.tamano / entera.height });
    }
  }
  return textos;
}
