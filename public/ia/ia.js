// Lo que hace falta para leer caravanas y entender audios sin señal. Se baja una sola vez y queda en el dispositivo.
const GUARDADO = 'ia-1'; // cambiar el número obliga a bajar todo de nuevo
const LECTOR = ['lector.js', 'letras.txt', 'ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'busca.onnx', 'lee.onnx', 'ort-wasm-simd-threaded.wasm'];
export const PARTES = {
  camara: { nombre: 'Leer caravanas con la cámara', megas: 28 },
  voz: { nombre: 'Entender los audios', megas: 46 },
};
const marca = (parte) => `/ia/lista-${parte}`;

export async function estaLista(parte) {
  try { return Boolean(await (await caches.open(GUARDADO)).match(marca(parte))); } catch { return false; }
}

export async function traer(url) {
  const r = await caches.open(GUARDADO).then((c) => c.match(url)).catch(() => null) ?? await fetch(url);
  if (!r.ok) throw new Error(`No se pudo abrir ${url}`);
  return new Uint8Array(await r.arrayBuffer());
}

async function guardar(archivos, avance) {
  const deposito = await caches.open(GUARDADO);
  for (const [i, a] of archivos.entries()) {
    const url = `/ia/${a}`;
    if (!await deposito.match(url)) {
      const r = await fetch(url, { cache: 'no-cache', redirect: 'error' });
      // La página de ingreso de una red wifi no es el archivo.
      if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) throw new Error('No se pudo bajar.');
      await deposito.put(url, r);
    }
    avance((i + 1) / archivos.length);
  }
}

const enCurso = {};
export function bajar(parte, avance = () => {}) {
  return (enCurso[parte] ??= (async () => {
    try {
      navigator.storage?.persist?.();
      if (parte === 'camara') await guardar(LECTOR, avance);
      else {
        await guardar(['vosk.js'], () => {});
        (await abrirVoz()).terminate(); // la voz se descomprime y se guarda sola al abrirla por primera vez
      }
      await (await caches.open(GUARDADO)).put(marca(parte), new Response('sí'));
    } catch (e) {
      console.error(e);
      throw new Error('No se pudo terminar de bajar. Fijate que haya buena señal o wifi, y espacio libre, y probá de nuevo.');
    }
  })().finally(() => { delete enCurso[parte]; }));
}

let guion;
export async function abrirVoz() {
  await (guion ??= new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = '/ia/vosk.js';
    s.onload = ok;
    s.onerror = () => { guion = null; s.remove(); mal(new Error('No se pudo abrir el reconocimiento de voz.')); };
    document.head.append(s);
  }));
  return globalThis.Vosk.createModel('/ia/voz.bin', -1);
}
