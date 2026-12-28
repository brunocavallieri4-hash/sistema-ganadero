// Convierte en cargas lo que se dijo en un audio, y en caravanas lo que se leyó en una foto.
// Nunca guarda nada: propone, y la persona confirma o corrige.

const sinAcentos = (t) => t.normalize('NFD').replace(/(?!ñ)n\u0303/g, 'ñ').replace(/[\u0300-\u0302\u0304-\u036f]/g, '').normalize('NFC');
const limpiar = (t) => sinAcentos(String(t ?? '').toLowerCase()).replace(/[^a-z0-9ñ]+/g, ' ').trim();
const compacta = (c) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9Ñ]/g, '');

/* ---------- Números dichos con palabras ---------- */

const UNIDADES = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9 };
const HASTA_29 = { diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29 };
const DECENAS = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
const CENTENAS = Object.fromEntries([['cien', 100], ['ciento', 100], ...['dos', 'tres', 'cuatro', 'seis', 'ocho'].map((n) => [`${n}cient`, UNIDADES[n] * 100]),
  ['quinient', 500], ['setecient', 700], ['novecient', 900]].flatMap(([p, v]) => (p.startsWith('cien') ? [[p, v]] : [[`${p}os`, v], [`${p}as`, v]])));
const esNumero = (p) => p in UNIDADES || p in HASTA_29 || p in DECENAS || p in CENTENAS || p === 'mil' || /^\d+$/.test(p);

// Lee un número completo desde la palabra i. "treinta y dos" es uno solo; "tres dos" son dos.
function leerNumero(p, i) {
  if (/^\d+$/.test(p[i])) return { texto: p[i], valor: Number(p[i]), sigue: i + 1 };
  let j = i;
  const hasta999 = () => {
    let v = 0, hubo = false;
    if (p[j] in CENTENAS) { v += CENTENAS[p[j++]]; hubo = true; }
    if (p[j] in HASTA_29) return v + HASTA_29[p[j++]];
    if (p[j] in DECENAS) {
      v += DECENAS[p[j++]];
      if (p[j] === 'y' && UNIDADES[p[j + 1]] > 0) { v += UNIDADES[p[j + 1]]; j += 2; } else if (UNIDADES[p[j]] > 0) v += UNIDADES[p[j++]];
      return v;
    }
    if (p[j] in UNIDADES && !(hubo && !UNIDADES[p[j]])) { v += UNIDADES[p[j++]]; hubo = true; }
    return hubo ? v : null;
  };
  let valor = p[j] === 'mil' ? 1 : hasta999();
  if (p[j] === 'mil') {
    j++;
    valor = valor * 1000 + (p[j] !== undefined && esNumero(p[j]) && p[j] !== 'mil' && p[j] !== 'cero' ? hasta999() ?? 0 : 0);
  }
  return { texto: String(valor), valor, sigue: j };
}

// Separa lo dicho en palabras y tandas de números: [{ palabra }, { numeros: [{ texto, valor }] }]
function separar(texto) {
  const p = limpiar(texto).split(' ').filter(Boolean), partes = [];
  for (let i = 0; i < p.length;) {
    // "un problema", "una vacuna": no es un número, salvo que venga junto a otros o después de "caravana".
    const suelto = /^(un|una|uno)$/.test(p[i]) && !(p[i + 1] !== undefined && esNumero(p[i + 1])) && !/^(caravana|numero)$/.test(p[i - 1] ?? '') && !partes.at(-1)?.numeros;
    if (!esNumero(p[i]) || suelto) { partes.push({ palabra: p[i++] }); continue; }
    const n = leerNumero(p, i);
    i = n.sigue;
    if (partes.at(-1)?.numeros) partes.at(-1).numeros.push(n);
    else partes.push({ numeros: [n] });
  }
  return partes;
}

// "uno dos tres" es 123 y "dos dieciocho" es 218; "ciento veinte trescientos" son dos números distintos.
function juntarCifras(numeros) {
  const juntos = [];
  for (const n of numeros) {
    const previo = juntos.at(-1);
    if (previo && n.valor < 100 && previo.ultimo < 100) { previo.texto += n.texto; previo.ultimo = n.valor; } else juntos.push({ texto: n.texto, ultimo: n.valor });
  }
  return juntos.map((j) => j.texto);
}

/* ---------- Qué animal ---------- */

const LETRAS = { a: 'A', be: 'B', ce: 'C', de: 'D', e: 'E', efe: 'F', ge: 'G', hache: 'H', i: 'I', jota: 'J', ka: 'K', ele: 'L', eme: 'M', ene: 'N', o: 'O', pe: 'P', cu: 'Q', erre: 'R', ese: 'S', te: 'T', u: 'U', ve: 'V', equis: 'X', zeta: 'Z' };
const COLORES = [['Amarillo', /^amarill/], ['Blanco', /^blanc/], ['Naranja', /^naranj/], ['Rojo', /^roj/], ['Rosa', /^rosa/], ['Verde', /^verde/], ['Celeste', /^celeste/], ['Azul', /^azul/], ['Violeta', /^violeta/], ['Negro', /^negr/]];

// lista: animales en stock. Devuelve los que pueden ser, del más parecido al menos.
export function buscarDicho(cifras, lista, { letra = '', color = '', ternero = null } = {}) {
  const igual = [(c) => letra && c === letra + cifras, (c) => c === cifras, (c) => c.replace(/\D/g, '') === cifras,
    (c) => /\d/.test(c) && Number(c.replace(/\D/g, '')) === Number(cifras)];
  for (const prueba of igual) {
    let hallados = lista.filter((a) => prueba(compacta(a.caravana)));
    if (!hallados.length) continue;
    const afinar = (f) => { const menos = hallados.filter(f); if (menos.length) hallados = menos; };
    if (color) afinar((a) => a.color_caravana === color);
    if (ternero !== null) afinar((a) => (a.tipo === 'Ternero') === ternero);
    return hallados;
  }
  return [];
}

/* ---------- Qué se hizo ---------- */

// El reconocimiento no conoce los nombres de las vacunas y escribe algo parecido ("bruce los is").
const PRODUCTOS = [['Aftosa', /aftosa|actos ?a|acto ?sa|vacunas? cosa|asfos|afto/], ['Brucelosis', /brucel|bruce ?l|bruselos/], ['Carbunclo', /carbun|carbon|cargun/],
  ['Mancha y gangrena', /mancha|gangrena/], ['Rabia', /rabia/], ['Clostridial', /clostri/], ['Queratoconjuntivitis', /querato|conjuntiv/], ['Neumonía', /neumon/], ['IBR y DVB', /\bi be erre\b/]];
const HAY = {
  aborto: /perdio .{0,12}preñez|perdida de (la )?preñez|abort/,
  parto: /\bpario\b|\bparto\b|\bnacio\b|\bparid/,
  tacto: /preñad|preñez|\bvacias?\b|\bvacio\b|\btacto\b/,
  peso: /\bpeso\b|\bpesa\b|\bpesaron\b|\bpesan\b|\bkilos?\b/,
  baja: /\bmurio\b|\bse murio\b|\bmuerta\b|\bmuerto\b/,
  servicio: /servicio|insemin|entor/,
  problema: /problema|reng[ao]|diarrea|enferm|lastim|bichera|antibiotic|oxitetra|tratamiento|mastitis|\bojo\b|\bpata\b|infeccion|destern/,
};
const TRATAMIENTOS = [['Antiparasitario', /parasit|ivermec|desparas/], ['Pour-on', /pour|puron|garrapat|mosca/], ['Baño', /\bbaño\b|\bbañe\b|\bbañ/], ['Vacuna', /vacun|aftosa|brucel/]];

export function restarDias(dia, n) {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/* Devuelve las cargas que entendió: { que, ids, caravanas, fecha, ...datos }.
   que: peso, tacto, parto, aborto, servicio, sanidad, problema, baja, o '' si no se entendió qué hacer.
   dia: el día en que se grabó. */
export function entenderAudio(dicho, { animales = [], productos = [], dia }) {
  const texto = String(dicho ?? '').replace(/\bvacunas? (actos|dos) a\b/i, 'vacuna aftosa a'); // así se oye "vacuna aftosa a"
  const partes = separar(texto), plano = limpiar(texto);
  const fecha = /\bantes de ayer\b|\banteayer\b/.test(plano) ? restarDias(dia, 2) : /\bayer\b/.test(plano) ? restarDias(dia, 1) : dia;
  const palabra = (i) => partes[i]?.palabra ?? '';
  const hayPeso = HAY.peso.test(plano);
  const otraCosa = Object.entries(HAY).some(([q, r]) => q !== 'peso' && r.test(plano)) || TRATAMIENTOS.some(([, r]) => r.test(plano));

  // A cada número, su papel: caravana, kilos, meses o dosis.
  const pasos = [];
  partes.forEach((x, i) => {
    if (!x.numeros) { pasos.push({ palabra: x.palabra }); return; }
    let numeros = x.numeros;
    const sigue = palabra(i + 1), antes = palabra(i - 1);
    const medio = (k) => (palabra(k) === 'y' && palabra(k + 1).startsWith('medi') ? 0.5 : 0);
    if (/^mes(es)?$/.test(sigue)) {
      pasos.push({ meses: numeros.at(-1).valor + medio(i + 2) });
      numeros = numeros.slice(0, -1);
    } else if (medio(i + 1) && /^mes/.test(palabra(i + 3))) {
      pasos.push({ meses: numeros.at(-1).valor + 0.5 });
      numeros = numeros.slice(0, -1);
    } else if (/^(centimetros?|cc|mililitros?|ml|dosis|dias?|años?)$/.test(sigue)) {
      if (!/^(dias?|años?)$/.test(sigue)) pasos.push({ dosis: `${numeros.at(-1).valor} ${sigue}` });
      numeros = numeros.slice(0, -1);
    } else if (/^(peso|pesa|pesaron|pesan)$/.test(antes)) {
      pasos.push({ kilos: Number(juntarCifras(numeros)[0]) });
      numeros = [];
    } else if (/^kilos?$/.test(sigue) || (!otraCosa && !hayPeso && numeros.length > 1 && numeros.at(-1).valor >= 100)) {
      // "la doce trescientos cuarenta kilos": lo último es el peso.
      const kilos = { kilos: numeros.at(-1).valor };
      numeros = numeros.slice(0, -1);
      for (const c of juntarCifras(numeros)) pasos.push({ caravana: c, i });
      pasos.push(kilos);
      return;
    }
    const nuevas = juntarCifras(numeros).map((c) => ({ caravana: c, i }));
    if (nuevas.length) pasos.splice(pasos.length - (numeros.length < x.numeros.length ? 1 : 0), 0, ...nuevas);
  });

  const terneroDicho = (i) => { // "la vaca doce", "el ternero de la doce"
    for (let k = i - 1; k >= Math.max(0, i - 4); k--) {
      if (partes[k].numeros) return null;
      if (/^terner/.test(palabra(k))) return true;
      if (/^(vaca|vaquillona|toro|novill)/.test(palabra(k))) return false;
    }
    return null;
  };
  const menciones = pasos.map((p, k) => ({ ...p, k })).filter((p) => p.caravana !== undefined).map((p) => {
    const letra = LETRAS[palabra(p.i - 1)] ?? '';
    const color = COLORES.find(([, r]) => r.test(palabra(p.i + 1)) || (palabra(p.i + 1) === 'color' && r.test(palabra(p.i + 2))))?.[0] ?? '';
    const hallados = buscarDicho(p.caravana, animales, { letra, color, ternero: terneroDicho(p.i) });
    return { k: p.k, dicha: p.caravana, hallados };
  });

  // Lo que se dijo de cada animal: desde que se lo nombra hasta el siguiente. Lo dicho antes del primero también es suyo.
  const trozo = (n) => pasos.slice(n ? menciones[n].k : 0, menciones[n + 1]?.k ?? pasos.length);
  const decir = (t) => t.map((x) => x.palabra ?? '#').join(' ');
  const base = (m) => ({ ids: m.hallados.length === 1 ? [m.hallados[0].id] : [], caravanas: [m.dicha], dudosas: m.hallados.length > 1, fecha });

  const tratamiento = TRATAMIENTOS.find(([, r]) => r.test(plano))?.[0];
  if (tratamiento && !HAY.peso.test(plano) && !HAY.tacto.test(plano)) {
    const producto = tratamiento === 'Vacuna'
      ? productos.find((x) => plano.includes(limpiar(x))) ?? PRODUCTOS.find(([, r]) => r.test(plano))?.[0] ?? ''
      : productos.find((x) => plano.includes(limpiar(x))) ?? (/ivermec/.test(plano) ? 'Ivermectina' : '');
    return [{ que: 'sanidad', ids: menciones.flatMap((m) => (m.hallados.length === 1 ? [m.hallados[0].id] : [])), caravanas: menciones.map((m) => m.dicha),
      dudosas: menciones.some((m) => m.hallados.length > 1), fecha, tratamiento, producto, dosis: pasos.find((x) => x.dosis)?.dosis ?? '' }];
  }

  const cargas = [];
  const deTrozo = (t, comun) => {
    const d = decir(t), salida = [];
    const kilos = t.find((x) => x.kilos !== undefined)?.kilos, meses = t.find((x) => x.meses !== undefined)?.meses;
    if (HAY.aborto.test(d)) salida.push({ que: 'aborto', ...comun });
    else if (HAY.parto.test(d)) salida.push({ que: 'parto', ...comun, resultado: /muert/.test(d) ? 'Cría muerta' : 'Cría viva' });
    else if (HAY.tacto.test(d)) salida.push({ que: 'tacto', ...comun, resultado: /vaci/.test(d) ? 'Vacía' : /preñad/.test(d) || meses ? 'Preñada' : '', meses: /vaci/.test(d) ? '' : meses ?? '' });
    else if (HAY.baja.test(d)) salida.push({ que: 'baja', ...comun });
    else if (HAY.servicio.test(d)) salida.push({ que: 'servicio', ...comun, metodo: /insemin/.test(d) ? 'Inseminación' : 'Toro' });
    if (HAY.problema.test(d) && !/puse #/.test(d)) salida.push({ que: 'problema', ...comun, problema: /destern/.test(d) ? 'Desternerada prematura' : 'Tratamiento especial', detalle: texto.trim() });
    if (kilos !== undefined) salida.push({ que: 'peso', ...comun, kilos });
    return salida;
  };
  menciones.forEach((m, n) => { cargas.push(...deTrozo(trozo(n), base(m))); });
  if (cargas.length) {
    // "tacto: la doce y la quince, vacías": lo dicho al final vale para las anteriores que quedaron sin nada.
    menciones.forEach((m) => {
      if (cargas.some((c) => c.caravanas[0] === m.dicha)) return;
      const modelo = cargas.find((c) => menciones.findIndex((x) => x.dicha === c.caravanas[0]) > menciones.indexOf(m) && c.que !== 'peso');
      cargas.push(modelo ? { ...modelo, ...base(m) } : { que: '', ...base(m) });
    });
    return cargas.sort((x, y) => menciones.findIndex((m) => m.dicha === x.caravanas[0]) - menciones.findIndex((m) => m.dicha === y.caravanas[0]));
  }
  const sinAnimal = deTrozo(pasos, { ids: [], caravanas: [], dudosas: false, fecha });
  if (sinAnimal.length) return sinAnimal;
  return menciones.map((m) => ({ que: '', ...base(m) }));
}

/* ---------- Lo leído en una foto ---------- */

// Letras y números que se confunden en una caravana sucia o torcida.
const parecida = (c) => c.replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/G/g, '6').replace(/B/g, '8');

// textos: lo que devuelve ia/lector.js. conocidas: caravanas del rodeo. Devuelve hasta 4: { caravana, conocida }.
export function elegirCaravanas(textos, conocidas = []) {
  const original = new Map(conocidas.map((c) => [compacta(c), c])), rodeo = [...original.keys()].filter(Boolean);
  const leidos = textos.map((t) => ({ c: compacta(t.texto), valor: t.confianza * t.tamano, confianza: t.confianza }))
    .filter((t) => t.c && t.c.length <= 30 && /\d/.test(t.c) && t.confianza >= 0.5)
    .sort((a, b) => b.valor - a.valor);
  if (!leidos.length) return [];
  const puntos = new Map();
  const sumar = (caravana, conocida, p) => { if (!((puntos.get(caravana)?.p ?? -1) >= p)) puntos.set(caravana, { caravana, conocida, p }); };
  const mayor = leidos[0].valor;
  for (const { c, valor } of leidos) {
    const p = valor / mayor; // el número grande es el de manejo; los chicos son del SENASA o de la marca
    const exacta = rodeo.includes(c);
    sumar(c, exacta, p + (exacta ? 1 : 0));
    if (exacta) continue;
    for (const r of rodeo) if (parecida(r) === parecida(c)) sumar(r, true, p + 0.8);
  }
  return [...puntos.values()].sort((a, b) => b.p - a.p).slice(0, 4).map(({ caravana, conocida }) => ({ caravana: original.get(caravana) ?? caravana, conocida }));
}
