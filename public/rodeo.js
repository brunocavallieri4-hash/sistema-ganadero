// Reglas del rodeo. Corren en el servidor y también en el navegador, para trabajar sin señal:
// por eso acá no se usan archivos ni nada propio de Node. `db` tiene la forma de DatabaseSync de node:sqlite.
import { PARAMETROS, revisarValor } from './calculo.js';

// Campos del PRD: los recibe la primera empresa que se crea. Las demás cargan los suyos.
export const UBICACIONES_INICIALES = {
  'Montes': ['U', 'Medio', 'Río'],
  'Duraznito': ['Casa', 'Corrales'],
  'Santa Lucía': ['Encierre', 'Pasto'],
};

// Para agregar una opción (por ejemplo, una raza) alcanza con sumarla acá.
export const LISTAS = {
  // El orden es el recorrido del animal.
  etapas: ['Reproducción', 'Recría', 'Engorde'],
  tipos: ['Vaquillona', 'Vaquillona para el año siguiente', 'Vaca', 'Vaca vieja', 'Ternero', 'Novillito', 'Novillo', 'Toro'],
  sexos: ['Hembra', 'Macho'],
  colores: ['Colorado', 'Negro', 'Pampa negro', 'Pampa colorado', 'Charolais'],
  coloresCaravana: ['Amarillo', 'Blanco', 'Naranja', 'Rojo', 'Rosa', 'Verde', 'Celeste', 'Azul', 'Violeta', 'Negro'],
  razas: ['Bonsmara', 'Limangus', 'Aberdeen Angus', 'Hereford', 'Criolla'],
  problemas: ['Tratamiento especial', 'Desternerada prematura', 'Pérdida de preñez'],
  motivosBaja: ['Muerte', 'Venta'],
  tiposVientre: ['Vaquillona', 'Vaquillona para el año siguiente', 'Vaca', 'Vaca vieja'],
  // Los jóvenes: al cargarlos o editarlos se piden la madre y los datos de nacimiento.
  tiposCria: ['Ternero', 'Vaquillona', 'Vaquillona para el año siguiente', 'Novillito'],
  estadosVientre: ['Sin datos', 'Servida', 'Preñada', 'Vacía', 'Parida'],
  estadosToro: ['Sin revisar', 'Apto', 'No apto'],
  metodosServicio: ['Toro', 'Inseminación'],
  tratamientos: ['Vacuna', 'Antiparasitario', 'Baño', 'Pour-on'],
};

// Qué resultados admite cada evento reproductivo.
const EVENTOS = {
  Servicio: null,
  Tacto: ['Preñada', 'Vacía'],
  Parto: ['Cría viva', 'Cría muerta'],
  Aborto: null,
  'Revisación': ['Apto', 'No apto'],
};
const GESTACION = 283; // días, promedio
const DIAS_POR_MES = 30.4;

const TIPOS_MADRE = LISTAS.tiposVientre; // una vaquillona también puede tener cría
const TIPOS_MACHO = ['Toro', 'Novillito', 'Novillo'];
const ETAPAS_CON_META = ['Recría', 'Engorde'];
const DIA = 86400000;
const CON_DETALLE = 'Tratamiento especial';

const COLUMNAS = ['caravana', 'color_caravana', 'tipo', 'sexo', 'color', 'raza', 'campo', 'potrero', 'origen',
  'fecha_compra', 'fecha_nacimiento', 'peso_nacer', 'madre_id', 'padre_id', 'etapa', 'detalles'];
// Lo que se puede cambiar a varios juntos. El resto es propio de cada animal.
const DE_GRUPO = ['campo', 'potrero', 'tipo', 'color', 'raza', 'color_caravana', 'padre', 'fecha_nacimiento', 'origen', 'fecha_compra', 'detalles'];
const MAX_DETALLES = 1000;

const TABLAS = ['animales', 'problemas', 'potreros', 'pesajes', 'pases', 'eventos', 'sanidad', 'ajustes', 'metas', 'registro'];

// El número se puede repetir con otro color: los dos juntos identifican al animal.
// Única excepción: el ternero al pie que lleva la caravana de su madre (lo controla validar).
const TABLA_ANIMALES = `(
  id INTEGER PRIMARY KEY,
  caravana TEXT NOT NULL,
  color_caravana TEXT,
  tipo TEXT NOT NULL,
  sexo TEXT NOT NULL,
  color TEXT NOT NULL,
  raza TEXT NOT NULL,
  campo TEXT NOT NULL,
  potrero TEXT NOT NULL,
  origen TEXT NOT NULL DEFAULT '',
  fecha_compra TEXT,
  fecha_nacimiento TEXT,
  peso_nacer REAL,
  madre_id INTEGER REFERENCES animales(id) ON DELETE SET NULL,
  padre_id INTEGER REFERENCES animales(id) ON DELETE SET NULL,
  etapa TEXT NOT NULL DEFAULT 'Reproducción',
  detalles TEXT NOT NULL DEFAULT '',
  baja_motivo TEXT,
  baja_fecha TEXT,
  baja_kilos REAL
)`;

export class ErrorDeDatos extends Error {
  constructor(mensaje, estado = 400) {
    super(mensaje);
    this.estado = estado;
  }
}

const texto = (v) => (v === undefined || v === null ? '' : String(v).trim());
const normalizarCaravana = (v) => texto(v).replace(/\s+/g, '').toUpperCase();

export function hoy() {
  const d = new Date();
  const dos = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

function validarFecha(valor, nombre, { futura = false } = {}) {
  const f = texto(valor);
  const d = new Date(`${f}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || isNaN(d) || d.toISOString().slice(0, 10) !== f) {
    throw new ErrorDeDatos(`${nombre} no es válida.`);
  }
  if (!futura && f > hoy()) throw new ErrorDeDatos(`${nombre} no puede ser futura.`);
  return f;
}

function validarKilos(valor, nombre, minimo, maximo) {
  const n = Number(texto(valor).replace(',', '.'));
  if (!(n >= minimo && n <= maximo)) throw new ErrorDeDatos(`${nombre} tiene que estar entre ${minimo} y ${maximo} kilos.`);
  return Math.round(n * 10) / 10;
}

function elegir(valor, lista, nombre) {
  const v = texto(valor);
  if (!v) throw new ErrorDeDatos(`Falta elegir ${nombre}.`);
  if (!lista.includes(v)) throw new ErrorDeDatos(`"${v}" no es una opción de ${nombre}.`);
  return v;
}

const agrupar = (filas, clave) => {
  const grupos = new Map();
  for (const f of filas) grupos.get(clave(f))?.push(f) ?? grupos.set(clave(f), [f]);
  return grupos;
};

// antesDeActualizar se llama antes de cambiar la estructura de una base con animales.
export function crearRodeo(db, antesDeActualizar = () => {}) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS animales ${TABLA_ANIMALES};
    CREATE TABLE IF NOT EXISTS problemas (
      id INTEGER PRIMARY KEY,
      animal_id INTEGER NOT NULL REFERENCES animales(id) ON DELETE CASCADE,
      problema TEXT NOT NULL,
      detalle TEXT NOT NULL DEFAULT '',
      fecha TEXT NOT NULL,
      resuelto TEXT
    );
    CREATE INDEX IF NOT EXISTS problemas_animal ON problemas(animal_id);
    CREATE TABLE IF NOT EXISTS potreros (
      id INTEGER PRIMARY KEY,
      campo TEXT NOT NULL,
      potrero TEXT NOT NULL,
      UNIQUE (campo, potrero)
    );
    CREATE TABLE IF NOT EXISTS pesajes (
      id INTEGER PRIMARY KEY,
      animal_id INTEGER NOT NULL REFERENCES animales(id) ON DELETE CASCADE,
      fecha TEXT NOT NULL,
      kilos REAL NOT NULL,
      UNIQUE (animal_id, fecha)
    );
    CREATE TABLE IF NOT EXISTS pases (
      id INTEGER PRIMARY KEY,
      animal_id INTEGER NOT NULL REFERENCES animales(id) ON DELETE CASCADE,
      de TEXT NOT NULL,
      a TEXT NOT NULL,
      fecha TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pases_animal ON pases(animal_id);
    CREATE TABLE IF NOT EXISTS eventos (
      id INTEGER PRIMARY KEY,
      animal_id INTEGER NOT NULL REFERENCES animales(id) ON DELETE CASCADE,
      tipo TEXT NOT NULL,
      fecha TEXT NOT NULL,
      resultado TEXT,
      metodo TEXT,
      toro_id INTEGER REFERENCES animales(id) ON DELETE SET NULL,
      meses REAL,
      UNIQUE (animal_id, tipo, fecha)
    );
    CREATE INDEX IF NOT EXISTS eventos_toro ON eventos(toro_id);
    CREATE TABLE IF NOT EXISTS sanidad (
      id INTEGER PRIMARY KEY,
      animal_id INTEGER NOT NULL REFERENCES animales(id) ON DELETE CASCADE,
      tratamiento TEXT NOT NULL,
      producto TEXT NOT NULL DEFAULT '',
      dosis TEXT NOT NULL DEFAULT '',
      fecha TEXT NOT NULL,
      proxima TEXT,
      UNIQUE (animal_id, tratamiento, producto, fecha)
    );
    CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS operaciones (id INTEGER PRIMARY KEY);
    -- Historial: quién hizo cada cambio y cuándo. id es el de la carga; cuando, el momento en que se hizo (milisegundos).
    -- Sin vínculo con animales: queda aunque se borre la ficha.
    CREATE TABLE IF NOT EXISTS registro (
      id INTEGER PRIMARY KEY,
      cuando INTEGER NOT NULL,
      quien TEXT NOT NULL,
      perfil TEXT NOT NULL,
      que TEXT NOT NULL,
      animal_id INTEGER,
      caravanas TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS registro_animal ON registro(animal_id);
    CREATE TABLE IF NOT EXISTS metas (etapa TEXT PRIMARY KEY, kilos REAL NOT NULL);
  `);

  // Bases de versiones anteriores: se actualizan en una sola operación, con una copia previa.
  const nuevas = {
    animales: {
      color_caravana: 'TEXT', padre_id: 'INTEGER REFERENCES animales(id) ON DELETE SET NULL',
      fecha_nacimiento: 'TEXT', peso_nacer: 'REAL', baja_motivo: 'TEXT', baja_fecha: 'TEXT', baja_kilos: 'REAL',
      etapa: "TEXT NOT NULL DEFAULT 'Reproducción'", detalles: "TEXT NOT NULL DEFAULT ''",
    },
    problemas: { detalle: "TEXT NOT NULL DEFAULT ''" },
  };
  const faltan = Object.entries(nuevas).flatMap(([tabla, columnas]) => {
    const tiene = db.prepare(`SELECT name FROM pragma_table_info('${tabla}')`).all().map((c) => c.name);
    return Object.entries(columnas).filter(([c]) => !tiene.includes(c)).map(([c, tipo]) => `ALTER TABLE ${tabla} ADD COLUMN ${c} ${tipo};`);
  });
  // Versiones anteriores no dejaban repetir la caravana, ni la de la madre en su ternero.
  const numeroUnico = /caravana TEXT NOT NULL UNIQUE|UNIQUE \(caravana, color_caravana\)/.test(
    db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'animales'").get().sql);
  if (faltan.length || numeroUnico) {
    if (db.prepare('SELECT 1 FROM animales LIMIT 1').get()) antesDeActualizar();
    // SQLite no permite quitar un UNIQUE: hay que rehacer la tabla, con los vínculos en pausa.
    const columnas = ['id', ...COLUMNAS, 'baja_motivo', 'baja_fecha', 'baja_kilos'].join(', ');
    db.exec('PRAGMA foreign_keys = OFF; BEGIN');
    try {
      db.exec(faltan.join(' '));
      if (numeroUnico) {
        db.exec(`CREATE TABLE animales_nueva ${TABLA_ANIMALES};
          INSERT INTO animales_nueva (${columnas}) SELECT ${columnas} FROM animales;
          DROP TABLE animales;
          ALTER TABLE animales_nueva RENAME TO animales;`);
      }
      if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('La actualización dejó vínculos rotos.');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      db.close();
      throw e;
    }
    db.exec('PRAGMA foreign_keys = ON');
  }
  db.exec(`CREATE INDEX IF NOT EXISTS animales_caravana ON animales(caravana);
    CREATE INDEX IF NOT EXISTS animales_madre ON animales(madre_id);
    CREATE INDEX IF NOT EXISTS animales_padre ON animales(padre_id)`);

  // Mientras se aplica una operación hecha en un dispositivo, valen su día y sus números:
  // así da lo mismo en el dispositivo y en el servidor, aunque llegue días después.
  let operacion = null;
  let puesto = 0; // lugar dentro de una operación para varios animales
  const dia = () => operacion?.dia ?? hoy();
  const nuevoId = () => (operacion ? operacion.id + puesto : null); // null: lo numera SQLite

  const porId = (id) => {
    const a = db.prepare('SELECT * FROM animales WHERE id = ?').get(Number(id));
    if (!a) throw new ErrorDeDatos('Ese animal no existe o fue eliminado.', 404);
    return a;
  };
  const enStock = (id) => {
    const a = porId(id);
    if (a.baja_motivo) throw new ErrorDeDatos(`La caravana ${a.caravana} está dada de baja. Para modificarla, primero volvela al stock.`, 409);
    return a;
  };
  const porCaravana = (c) => db.prepare('SELECT * FROM animales WHERE caravana = ?').all(c);
  const nombrar = (a) => a.caravana + (a.color_caravana ? ` (${a.color_caravana})` : '');

  // Acepta "A10" o "A10 (Rojo)". El color hace falta solo si el número está repetido.
  function buscarPariente(valor, rol, tipos, ayuda, propioId) {
    const escrito = texto(valor);
    if (!escrito) return null;
    const m = escrito.match(/^(.*)\(([^()]+)\)$/);
    const color = m && LISTAS.coloresCaravana.find((c) => c.toLowerCase() === m[2].trim().toLowerCase());
    const numero = normalizarCaravana(color ? m[1] : escrito);
    const hallados = porCaravana(numero).filter((x) => !color || x.color_caravana === color);
    if (!hallados.length) throw new ErrorDeDatos(`No hay ningún animal con la caravana ${color ? `${numero} (${color})` : numero}. Cargá primero ${rol === 'madre' ? 'a la madre' : 'al padre'}.`);
    const otros = hallados.filter((x) => x.id !== propioId);
    if (!otros.length) throw new ErrorDeDatos(`Un animal no puede ser su propi${rol === 'madre' ? 'a madre' : 'o padre'}.`);
    const aptos = otros.filter((x) => tipos.includes(x.tipo));
    if (!aptos.length) throw new ErrorDeDatos(`La caravana ${nombrar(otros[0])} figura como ${otros[0].tipo}. ${ayuda}`);
    if (aptos.length > 1) throw new ErrorDeDatos(`Hay más de un animal con la caravana ${numero}: ${aptos.map(nombrar).join(', ')}. Elegí de la lista con su color.`);
    return aptos[0];
  }

  const ubicaciones = () => {
    const campos = new Map();
    for (const { campo, potrero } of db.prepare('SELECT campo, potrero FROM potreros ORDER BY id').all()) {
      if (!campos.has(campo)) campos.set(campo, []);
      campos.get(campo).push(potrero);
    }
    return Object.fromEntries(campos);
  };

  // Lo que la empresa cambió en la calculadora de engorde. Lo demás sale de las fuentes de precios.
  const ajustes = () => Object.fromEntries(db.prepare('SELECT clave, valor FROM ajustes').all()
    .map(({ clave, valor }) => [clave, clave === 'provincia' ? valor : Number(valor)]));

  function nombreDeLugar(valor, existentes, nombre) {
    const v = texto(valor).replace(/\s+/g, ' ');
    if (!v) throw new ErrorDeDatos(`Falta el nombre del ${nombre}.`);
    if (v.length > 40) throw new ErrorDeDatos(`El nombre del ${nombre} es demasiado largo.`);
    if (v.includes('|')) throw new ErrorDeDatos(`El nombre del ${nombre} no puede llevar el signo |.`);
    // Si ya existe con otras mayúsculas o acentos, se usa el que está.
    return existentes.find((e) => e.localeCompare(v, 'es', { sensitivity: 'base' }) === 0) ?? v;
  }

  // Uno sin color cargado podría ser el mismo: no convive con otro de igual número.
  // Se permite que una madre y sus terneros al pie compartan número y color.
  function revisarRepetida(a, previo) {
    const iguales = porCaravana(a.caravana).filter((x) => x.id !== previo?.id
      && (x.color_caravana === a.color_caravana || !x.color_caravana || !a.color_caravana));
    if (!iguales.length) return;
    const grupo = [...iguales, { ...a, id: previo?.id }];
    const deSuMadre = (m) => m.id && grupo.every((x) => x === m || (x.tipo === 'Ternero' && x.madre_id === m.id));
    if (a.color_caravana && iguales.every((x) => x.color_caravana === a.color_caravana) && grupo.some(deSuMadre)) return;

    const madre = iguales.find((x) => x.id === a.madre_id) ?? iguales.find((x) => x.id === previo?.madre_id);
    if (madre && previo?.tipo === 'Ternero' && a.tipo !== 'Ternero') {
      throw new ErrorDeDatos(`Lleva la caravana de su madre ${nombrar(madre)}. Para pasarlo a ${a.tipo}, cargale primero su propia caravana.`, 409);
    }
    const hijos = iguales.filter((x) => x.madre_id === previo?.id);
    if (hijos.length && !TIPOS_MADRE.includes(a.tipo)) {
      throw new ErrorDeDatos(`Su ternero lleva la misma caravana. Para cambiarle el tipo a ${a.tipo}, cambiale primero la caravana al ternero.`, 409);
    }
    const repetido = iguales[0];
    const ayuda = !repetido.color_caravana ? ' Cargale primero el color para poder repetir el número.'
      : a.tipo === 'Ternero' && TIPOS_MADRE.includes(repetido.tipo)
        ? ' Si es la madre de este ternero, cargala como madre y puede llevar la misma caravana.' : '';
    throw new ErrorDeDatos(`Ya hay un animal con la caravana ${nombrar(repetido)}${
      repetido.baja_motivo ? `, dado de baja por ${repetido.baja_motivo.toLowerCase()}` : ''}.${ayuda}`, 409);
  }

  // Valida el animal completo. `previo` es null en un alta.
  // enGrupo: la caravana repetida se revisa después, cuando ya cambiaron todos.
  function validar(entrada, previo, enGrupo = false) {
    const dato = { ...(previo ?? {}), ...entrada };
    const a = {};

    a.caravana = normalizarCaravana(dato.caravana);
    if (!a.caravana) throw new ErrorDeDatos('Falta el número de caravana.');
    if (a.caravana.length > 30) throw new ErrorDeDatos('El número de caravana es demasiado largo.');
    // Los animales cargados antes de que existiera este dato se pueden mover sin completarlo.
    a.color_caravana = previo && !('color_caravana' in entrada) ? previo.color_caravana
      : elegir(dato.color_caravana, LISTAS.coloresCaravana, 'el color de la caravana');
    // Después del alta, la etapa solo cambia con un pase, para que quede en la historia.
    a.etapa = previo ? previo.etapa : elegir(dato.etapa ?? LISTAS.etapas[0], LISTAS.etapas, 'el sistema');
    a.tipo = elegir(dato.tipo, LISTAS.tipos, 'el tipo');
    a.color = elegir(dato.color, LISTAS.colores, 'el color');
    a.raza = elegir(dato.raza, LISTAS.razas, 'la raza');
    const lugares = ubicaciones();
    a.campo = elegir(dato.campo, Object.keys(lugares), 'el campo');
    a.potrero = elegir(dato.potrero, lugares[a.campo], 'el potrero');

    if (a.tipo === 'Ternero') {
      a.sexo = elegir(dato.sexo, LISTAS.sexos, 'el sexo');
    } else {
      a.sexo = TIPOS_MACHO.includes(a.tipo) ? 'Macho' : 'Hembra';
      if (previo?.tipo === 'Ternero' && previo.sexo !== a.sexo) {
        throw new ErrorDeDatos(
          `La caravana ${a.caravana} está cargada como ternero ${previo.sexo.toLowerCase()} y no puede pasar a ${a.tipo}. Si el sexo está mal, corregilo primero.`);
      }
    }

    a.origen = texto(dato.origen).slice(0, 200);
    a.detalles = texto(dato.detalles).replace(/\r\n?/g, '\n');
    if (a.detalles.length > MAX_DETALLES) throw new ErrorDeDatos(`Los detalles son demasiado largos: entran hasta ${MAX_DETALLES} letras.`);
    a.fecha_compra = texto(dato.fecha_compra) ? validarFecha(dato.fecha_compra, 'La fecha de compra') : null;

    a.fecha_nacimiento = texto(dato.fecha_nacimiento) ? validarFecha(dato.fecha_nacimiento, 'La fecha de nacimiento') : null;
    a.peso_nacer = texto(dato.peso_nacer) ? validarKilos(dato.peso_nacer, 'El peso al nacer', 5, 100) : null;

    for (const [rol, tipos, ayuda] of [
      ['madre', TIPOS_MADRE, 'La madre tiene que ser una vaca o una vaquillona.'],
      ['padre', ['Toro'], 'El padre tiene que estar cargado como Toro.'],
    ]) {
      const clave = `${rol}_id`;
      a[clave] = previo?.[clave] ?? null;
      if (rol in entrada) a[clave] = buscarPariente(entrada[rol], rol, tipos, ayuda, previo?.id)?.id ?? null;
      if (previo && !tipos.includes(a.tipo) && db.prepare(`SELECT 1 FROM animales WHERE ${clave} = ?`).get(previo.id)) {
        throw new ErrorDeDatos(`La caravana ${a.caravana} tiene hijos registrados: solo puede ser ${rol === 'madre' ? 'vaca o vaquillona' : 'Toro'}.`);
      }
    }
    // Ahora una vaquillona puede ser hija y madre: que no termine siendo descendiente de sí misma.
    if (previo && db.prepare(`WITH RECURSIVE antes(id) AS (SELECT ? UNION SELECT ?
      UNION SELECT p.id FROM antes JOIN animales a ON a.id = antes.id JOIN animales p ON p.id IN (a.madre_id, a.padre_id))
      SELECT 1 FROM antes WHERE id = ?`).get(a.madre_id, a.padre_id, previo.id)) {
      throw new ErrorDeDatos(`La caravana ${a.caravana} no puede ser cría de uno de sus propios descendientes.`);
    }
    if (!enGrupo) revisarRepetida(a, previo);
    return a;
  }

  const metas = () => Object.fromEntries(db.prepare('SELECT etapa, kilos FROM metas').all().map((m) => [m.etapa, m.kilos]));

  // Último peso, ganancia diaria entre los dos últimos y fecha estimada de llegada a la meta.
  // El peso al nacer sirve como punto de partida si hay un solo pesaje.
  function evolucion(a, pesajes, meta) {
    const ultimo = pesajes.at(-1);
    if (!ultimo) return { peso: null, peso_fecha: null, ganancia: null, listo: false, fecha_meta: null };
    const anterior = pesajes.at(-2) ?? (a.peso_nacer && a.fecha_nacimiento && a.fecha_nacimiento < ultimo.fecha
      ? { fecha: a.fecha_nacimiento, kilos: a.peso_nacer } : null);
    const ganancia = anterior
      ? (ultimo.kilos - anterior.kilos) / ((Date.parse(ultimo.fecha) - Date.parse(anterior.fecha)) / DIA) : null;
    const listo = Boolean(meta) && ultimo.kilos >= meta;
    const dias = meta && !listo && ganancia > 0 ? Math.ceil((meta - ultimo.kilos) / ganancia) : null;
    return {
      peso: ultimo.kilos,
      peso_fecha: ultimo.fecha,
      ganancia: ganancia === null ? null : Math.round(ganancia * 1000) / 1000,
      listo,
      // Más de tres años es ruido de pesajes muy seguidos, no una proyección útil.
      fecha_meta: dias && dias <= 1095 ? new Date(Date.parse(ultimo.fecha) + dias * DIA).toISOString().slice(0, 10) : null,
    };
  }

  const guardarPeso = (a, kilos, fecha) => {
    const f = validarFecha(fecha || dia(), 'La fecha del pesaje');
    const k = validarKilos(kilos, 'El peso', 5, 2000);
    if (a.fecha_nacimiento && f < a.fecha_nacimiento) throw new ErrorDeDatos('El pesaje no puede ser anterior al nacimiento.');
    // Repetir el pesaje del mismo día lo corrige.
    db.prepare('INSERT INTO pesajes (id, animal_id, fecha, kilos) VALUES (?, ?, ?, ?) ON CONFLICT (animal_id, fecha) DO UPDATE SET kilos = excluded.kilos')
      .run(nuevoId(), a.id, f, k);
  };

  const sumarDias = (f, dias) => new Date(Date.parse(f) + Math.round(dias) * DIA).toISOString().slice(0, 10);

  // Historia reproductiva por animal. Los terneros con fecha de nacimiento y las pérdidas de preñez
  // cargadas como problema también cuentan: así nada se carga dos veces.
  function eventosPorAnimal(id = null) {
    const mapa = new Map();
    const de = (animal) => mapa.get(animal) ?? mapa.set(animal, []).get(animal);
    for (const e of db.prepare(`SELECT e.id, e.animal_id, e.tipo, e.fecha, e.resultado, e.metodo, e.meses,
      t.caravana || COALESCE(' (' || t.color_caravana || ')', '') AS toro
      FROM eventos e LEFT JOIN animales t ON t.id = e.toro_id WHERE ? IS NULL OR e.animal_id = ?`).all(id, id)) {
      de(e.animal_id).push(e.tipo === 'Parto' ? { ...e, crias: [] } : { ...e });
    }
    for (const p of db.prepare("SELECT animal_id, fecha FROM problemas WHERE problema = 'Pérdida de preñez' AND (? IS NULL OR animal_id = ?)").all(id, id)) {
      de(p.animal_id).push({ id: null, tipo: 'Aborto', fecha: p.fecha });
    }
    for (const c of db.prepare(`SELECT id, caravana, color_caravana, madre_id, fecha_nacimiento FROM animales
      WHERE madre_id IS NOT NULL AND fecha_nacimiento IS NOT NULL AND (? IS NULL OR madre_id = ?)`).all(id, id)) {
      const suyos = de(c.madre_id);
      let parto = suyos.find((e) => e.tipo === 'Parto' && Math.abs(Date.parse(e.fecha) - Date.parse(c.fecha_nacimiento)) <= 60 * DIA);
      if (!parto) suyos.push(parto = { id: null, tipo: 'Parto', fecha: c.fecha_nacimiento, resultado: 'Cría viva', crias: [] });
      parto.crias.push({ id: c.id, caravana: c.caravana, color_caravana: c.color_caravana });
    }
    // Dentro de un mismo día, el orden en que pueden pasar: un parto siempre cierra la preñez.
    const orden = (e) => ['Vacía', 'Servicio', 'Preñada', 'Parto', 'Aborto'].indexOf(e.tipo === 'Tacto' ? e.resultado : e.tipo);
    for (const lista of mapa.values()) lista.sort((x, y) => x.fecha.localeCompare(y.fecha) || orden(x) - orden(y));
    return mapa;
  }

  // El estado no se carga: sale del último evento.
  function estadoReproductivo(tipo, eventos) {
    const nada = { estado: null, estado_fecha: null, parto_fecha: null, parto_desde: false };
    if (tipo === 'Toro') {
      const ultima = eventos.findLast((e) => e.tipo === 'Revisación');
      return { ...nada, estado: ultima?.resultado ?? 'Sin revisar', estado_fecha: ultima?.fecha ?? null };
    }
    if (!LISTAS.tiposVientre.includes(tipo)) return nada;
    let estado = 'Sin datos', desde = null, servicio = null, tacto = null;
    for (const e of eventos) {
      if (e.tipo === 'Servicio') [estado, servicio] = ['Servida', e];
      else if (e.tipo === 'Tacto' && e.resultado === 'Preñada') [estado, tacto] = ['Preñada', e];
      else if (e.tipo === 'Tacto') [estado, servicio, tacto] = ['Vacía', null, null];
      else if (e.tipo === 'Aborto') [estado, servicio, tacto] = ['Vacía', null, null];
      else if (e.tipo === 'Parto') {
        e.padre = servicio?.toro ?? null;
        [estado, servicio, tacto] = ['Parida', null, null];
      } else continue;
      desde = e.fecha;
    }
    const r = { ...nada, estado, estado_fecha: desde };
    if (estado === 'Preñada') {
      if (tacto.meses) r.parto_fecha = sumarDias(tacto.fecha, GESTACION - tacto.meses * DIAS_POR_MES);
      else if (servicio) {
        r.parto_fecha = sumarDias(servicio.fecha, GESTACION);
        // Con toro a campo se sabe cuándo entró, no qué día la sirvió.
        r.parto_desde = servicio.metodo === 'Toro';
      }
    }
    return r;
  }

  function guardarEvento(a, dato) {
    const { tipo, fecha, resultado, metodo, toroId, meses } = dato;
    const corresponde = tipo === 'Revisación' ? a.tipo === 'Toro' : LISTAS.tiposVientre.includes(a.tipo);
    if (!corresponde) throw new ErrorDeDatos(`La caravana ${nombrar(a)} figura como ${a.tipo}: no corresponde registrar ${tipo.toLowerCase()}.`);
    if (a.fecha_nacimiento && fecha < a.fecha_nacimiento) throw new ErrorDeDatos('La fecha no puede ser anterior al nacimiento del animal.');
    const previos = eventosPorAnimal(a.id).get(a.id) ?? [];
    if (tipo === 'Servicio' && estadoReproductivo(a.tipo, previos.filter((e) => e.fecha <= fecha)).estado === 'Preñada') {
      throw new ErrorDeDatos(`La caravana ${nombrar(a)} figura preñada en esa fecha. Si perdió la preñez, registralo primero.`);
    }
    if (tipo === 'Parto') {
      const cerca = previos.find((e) => e.tipo === 'Parto' && e.fecha !== fecha && Math.abs(Date.parse(e.fecha) - Date.parse(fecha)) < 250 * DIA);
      if (cerca) throw new ErrorDeDatos(`La caravana ${nombrar(a)} ya tiene un parto el ${cerca.fecha.split('-').reverse().join('/')}.`);
    }
    // Repetir el mismo evento el mismo día lo corrige.
    db.prepare(`INSERT INTO eventos (id, animal_id, tipo, fecha, resultado, metodo, toro_id, meses) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (animal_id, tipo, fecha) DO UPDATE SET resultado = excluded.resultado, metodo = excluded.metodo,
      toro_id = excluded.toro_id, meses = excluded.meses`).run(nuevoId(), a.id, tipo, fecha, resultado, metodo, toroId, meses);
  }

  // Lo que queda por repetir. Cada vacuna se sigue por separado; en el resto, la última aplicación
  // reemplaza a la anterior aunque haya cambiado el producto. Espera las aplicaciones por fecha.
  function sanidadPendiente(aplicaciones) {
    const ultimas = new Map();
    for (const s of aplicaciones) ultimas.set(s.tratamiento === 'Vacuna' ? `Vacuna|${s.producto}` : s.tratamiento, s);
    return [...ultimas.values()].filter((s) => s.proxima)
      .map(({ tratamiento, producto, proxima }) => ({ tratamiento, producto, proxima }))
      .sort((x, y) => x.proxima.localeCompare(y.proxima));
  }

  const productos = () => db.prepare("SELECT DISTINCT producto FROM sanidad WHERE producto <> '' ORDER BY producto").all().map((p) => p.producto);

  // Si son varios, saltea los que no corresponden y dice por qué. Con uno solo, el error se muestra entero.
  function paraVarios(ids, accion) {
    if (!Array.isArray(ids) || !ids.length) throw new ErrorDeDatos('Elegí al menos un animal.');
    const unicos = [...new Set(ids)];
    return junto(() => {
      const salteados = [];
      for (const [i, id] of unicos.entries()) {
        puesto = i;
        try {
          accion(enStock(id));
        } catch (e) {
          if (unicos.length === 1 || !(e instanceof ErrorDeDatos)) throw e;
          salteados.push(e.message);
        }
      }
      return { registrados: unicos.length - salteados.length, salteados };
    });
  }

  const conCria = db.prepare(`SELECT DISTINCT madre_id FROM animales WHERE madre_id IS NOT NULL AND baja_motivo IS NULL
    AND tipo = 'Ternero' AND etapa = 'Reproducción'`);

  // Todo o nada: si algo falla, no queda a medias.
  let abierta = false;
  function junto(accion) {
    if (abierta) return accion();
    db.exec('BEGIN');
    abierta = true;
    try {
      const resultado = accion();
      db.exec('COMMIT');
      return resultado;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      abierta = false;
    }
  }

  const pariente = (id) => (id ? db.prepare('SELECT id, caravana, color_caravana FROM animales WHERE id = ?').get(id) : null);

  const ficha = (id) => {
    const a = porId(id);
    const pesajes = db.prepare('SELECT id, fecha, kilos FROM pesajes WHERE animal_id = ? ORDER BY fecha').all(a.id);
    const eventos = eventosPorAnimal(a.id).get(a.id) ?? [];
    const sanidad = db.prepare('SELECT id, tratamiento, producto, dosis, fecha, proxima FROM sanidad WHERE animal_id = ? ORDER BY fecha, id').all(a.id);
    return {
      ...a,
      ...evolucion(a, pesajes, metas()[a.etapa]),
      ...estadoReproductivo(a.tipo, eventos),
      con_cria: conCria.all().some((m) => m.madre_id === a.id),
      eventos,
      sanidad: sanidad.toReversed(),
      pendientes: sanidadPendiente(sanidad),
      pesajes,
      pases: db.prepare('SELECT de, a, fecha FROM pases WHERE animal_id = ? ORDER BY id').all(a.id),
      madre: pariente(a.madre_id),
      padre: pariente(a.padre_id),
      hijos: db.prepare('SELECT id, caravana, color_caravana FROM animales WHERE madre_id = ? OR padre_id = ? ORDER BY id DESC').all(a.id, a.id),
      problemas: db.prepare('SELECT id, problema, detalle, fecha, resuelto FROM problemas WHERE animal_id = ? ORDER BY resuelto IS NOT NULL, fecha DESC, id DESC').all(a.id),
      historial: db.prepare('SELECT cuando, quien, perfil, que FROM registro WHERE animal_id = ? ORDER BY cuando DESC, id DESC LIMIT 30').all(a.id),
    };
  };

  return {
    ficha,
    ubicaciones,
    metas,
    productos,
    ajustes,

    ajustar({ clave, valor }) {
      const c = texto(clave), v = texto(valor);
      if (c !== 'provincia' && !Object.hasOwn(PARAMETROS, c)) throw new ErrorDeDatos('Ese dato no es de la calculadora.');
      if (!v) {
        db.prepare('DELETE FROM ajustes WHERE clave = ?').run(c);
        return ajustes();
      }
      if (c !== 'provincia') {
        const error = revisarValor(c, Number(v));
        if (error) throw new ErrorDeDatos(error);
      }
      db.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor').run(c, v.slice(0, 40));
      return ajustes();
    },

    fijarMeta({ etapa, kilos }) {
      const e = elegir(etapa, ETAPAS_CON_META, 'el sistema');
      if (!texto(kilos)) db.prepare('DELETE FROM metas WHERE etapa = ?').run(e);
      else {
        db.prepare('INSERT INTO metas (etapa, kilos) VALUES (?, ?) ON CONFLICT (etapa) DO UPDATE SET kilos = excluded.kilos')
          .run(e, validarKilos(kilos, 'La meta', 50, 1500));
      }
      return metas();
    },

    pesar(id, { kilos, fecha }) {
      const a = enStock(id);
      guardarPeso(a, kilos, fecha);
      return ficha(a.id);
    },

    quitarPesaje(id) {
      const p = db.prepare('SELECT animal_id FROM pesajes WHERE id = ?').get(Number(id));
      if (!p) throw new ErrorDeDatos('Ese pesaje ya no existe.', 404);
      enStock(p.animal_id);
      db.prepare('DELETE FROM pesajes WHERE id = ?').run(Number(id));
      return ficha(p.animal_id);
    },

    registrarSanidad({ ids, tratamiento, producto, dosis, fecha, proxima }) {
      const t = elegir(tratamiento, LISTAS.tratamientos, 'el tratamiento');
      const escrito = texto(producto).replace(/\s+/g, ' ').slice(0, 80);
      if (t === 'Vacuna' && !escrito) throw new ErrorDeDatos('Falta indicar qué vacuna es.');
      // El mismo producto escrito con otras mayúsculas o acentos no se duplica.
      const p = productos().find((x) => x.localeCompare(escrito, 'es', { sensitivity: 'base' }) === 0) ?? escrito;
      const f = validarFecha(fecha || dia(), 'La fecha');
      const sig = texto(proxima) ? validarFecha(proxima, 'La próxima fecha', { futura: true }) : null;
      if (sig && sig <= f) throw new ErrorDeDatos('La próxima fecha tiene que ser posterior a la aplicación.');
      return paraVarios(ids, (a) => {
        if (a.fecha_nacimiento && f < a.fecha_nacimiento) throw new ErrorDeDatos(`La caravana ${nombrar(a)} todavía no había nacido en esa fecha.`);
        // Repetir lo mismo el mismo día lo corrige.
        db.prepare(`INSERT INTO sanidad (id, animal_id, tratamiento, producto, dosis, fecha, proxima) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (animal_id, tratamiento, producto, fecha) DO UPDATE SET dosis = excluded.dosis, proxima = excluded.proxima`)
          .run(nuevoId(), a.id, t, p, texto(dosis).slice(0, 80), f, sig);
      });
    },

    quitarSanidad(id) {
      const s = db.prepare('SELECT animal_id FROM sanidad WHERE id = ?').get(Number(id));
      if (!s) throw new ErrorDeDatos('Ese registro ya no existe.', 404);
      enStock(s.animal_id);
      db.prepare('DELETE FROM sanidad WHERE id = ?').run(Number(id));
      return ficha(s.animal_id);
    },

    // Aplicaciones de los animales en stock, de la más nueva a la más vieja.
    historialSanitario: () => db.prepare(`SELECT a.caravana, a.color_caravana, a.tipo, s.tratamiento, s.producto, s.dosis, s.fecha, s.proxima
      FROM sanidad s JOIN animales a ON a.id = s.animal_id WHERE a.baja_motivo IS NULL ORDER BY s.fecha DESC, s.id DESC`).all(),

    // Un evento reproductivo para uno o varios animales.
    registrarEvento({ ids, tipo, fecha, resultado, metodo, toro, meses }) {
      const t = elegir(tipo, Object.keys(EVENTOS), 'el evento');
      const dato = {
        tipo: t,
        fecha: validarFecha(fecha || dia(), 'La fecha'),
        resultado: EVENTOS[t] ? elegir(resultado, EVENTOS[t], 'el resultado') : null,
        metodo: t === 'Servicio' ? elegir(metodo, LISTAS.metodosServicio, 'cómo fue el servicio') : null,
        toroId: t === 'Servicio' ? buscarPariente(toro, 'padre', ['Toro'], 'Tiene que estar cargado como Toro.')?.id ?? null : null,
        meses: null,
      };
      if (t === 'Tacto' && dato.resultado === 'Preñada' && texto(meses)) {
        dato.meses = Number(texto(meses).replace(',', '.'));
        if (!(dato.meses >= 1 && dato.meses <= 9)) throw new ErrorDeDatos('Los meses de preñez tienen que estar entre 1 y 9.');
      }
      return paraVarios(ids, (a) => guardarEvento(a, dato));
    },

    quitarEvento(id) {
      const e = db.prepare('SELECT animal_id FROM eventos WHERE id = ?').get(Number(id));
      if (!e) throw new ErrorDeDatos('Ese registro ya no existe.', 404);
      enStock(e.animal_id);
      db.prepare('DELETE FROM eventos WHERE id = ?').run(Number(id));
      return ficha(e.animal_id);
    },

    // Pasa uno o varios animales de sistema. Con actualizarTipo, los terneros cambian de categoría.
    // caravanas: { id: { caravana, color_caravana } }, la nueva de los que se destetan con la de su madre.
    pasar({ ids, etapa, actualizarTipo, caravanas }) {
      const destino = elegir(etapa, LISTAS.etapas, 'el sistema');
      if (!Array.isArray(ids) || !ids.length) throw new ErrorDeDatos('Elegí al menos un animal.');
      return junto(() => {
        let pasados = 0;
        for (const [i, id] of [...new Set(ids)].entries()) {
          puesto = i;
          const a = enStock(id);
          if (a.etapa === destino) continue;
          const tipo = actualizarTipo && a.tipo === 'Ternero' && destino !== 'Reproducción'
            ? (a.sexo === 'Macho' ? 'Novillito' : 'Vaquillona') : a.tipo;
          const nueva = caravanas?.[id], b = { ...a, tipo };
          if (texto(nueva?.caravana)) {
            b.caravana = normalizarCaravana(nueva.caravana);
            if (b.caravana.length > 30) throw new ErrorDeDatos('El número de caravana es demasiado largo.');
            b.color_caravana = elegir(nueva.color_caravana, LISTAS.coloresCaravana, 'el color de la caravana nueva');
          }
          const madre = pariente(a.madre_id);
          if (destino !== 'Reproducción' && madre && madre.caravana === b.caravana && madre.color_caravana === b.color_caravana) {
            throw new ErrorDeDatos(`${nombrar(a)} lleva la caravana de su madre. Para destetarlo, poné su caravana nueva.`, 409);
          }
          if (tipo !== a.tipo || b.caravana !== a.caravana || b.color_caravana !== a.color_caravana) revisarRepetida(b, a);
          db.prepare('UPDATE animales SET etapa = ?, tipo = ?, caravana = ?, color_caravana = ? WHERE id = ?').run(destino, tipo, b.caravana, b.color_caravana, a.id);
          db.prepare('INSERT INTO pases (id, animal_id, de, a, fecha) VALUES (?, ?, ?, ?, ?)').run(nuevoId(), a.id, a.etapa, destino, dia());
          pasados += 1;
        }
        return { pasados };
      });
    },

    agregarPotrero({ campo, potrero }) {
      const lugares = ubicaciones();
      const c = nombreDeLugar(campo, Object.keys(lugares), 'campo');
      const existentes = lugares[c] ?? [];
      const p = nombreDeLugar(potrero, existentes, 'potrero');
      if (existentes.includes(p)) throw new ErrorDeDatos(`El potrero ${p} ya está en ${c}.`, 409);
      db.prepare('INSERT INTO potreros (campo, potrero) VALUES (?, ?)').run(c, p);
      return ubicaciones();
    },

    quitarPotrero({ campo, potrero }) {
      const c = texto(campo), p = texto(potrero);
      const { n } = db.prepare('SELECT COUNT(*) n FROM animales WHERE campo = ? AND potrero = ? AND baja_motivo IS NULL').get(c, p);
      if (n) throw new ErrorDeDatos(`Hay ${n} ${n === 1 ? 'animal' : 'animales'} en ${c} / ${p}. Movelos antes de quitar el potrero.`, 409);
      if (!db.prepare('DELETE FROM potreros WHERE campo = ? AND potrero = ?').run(c, p).changes) {
        throw new ErrorDeDatos('Ese potrero ya no existe.', 404);
      }
      return ubicaciones();
    },

    // Animales en stock o, con deBaja, los que salieron.
    listar({ deBaja = false } = {}) {
      const metasActuales = metas();
      const pesajes = agrupar(db.prepare('SELECT animal_id, fecha, kilos FROM pesajes ORDER BY fecha').all(), (p) => p.animal_id);
      const eventos = eventosPorAnimal();
      const sanidad = agrupar(db.prepare('SELECT animal_id, tratamiento, producto, proxima FROM sanidad ORDER BY fecha, id').all(), (s) => s.animal_id);
      const madresConCria = new Set(conCria.all().map((m) => m.madre_id));
      const activos = new Map();
      for (const p of db.prepare('SELECT animal_id, problema, detalle FROM problemas WHERE resuelto IS NULL ORDER BY id').all()) {
        if (!activos.has(p.animal_id)) activos.set(p.animal_id, []);
        activos.get(p.animal_id).push(p);
      }
      return db.prepare(`SELECT a.id, a.caravana, a.tipo, a.sexo, a.color, a.raza, a.campo, a.potrero,
        a.color_caravana, a.etapa, a.origen, a.fecha_compra, a.fecha_nacimiento, a.peso_nacer, a.detalles,
        a.baja_motivo, a.baja_fecha, a.baja_kilos, 
        m.caravana || COALESCE(' (' || m.color_caravana || ')', '') AS madre,
        p.caravana || COALESCE(' (' || p.color_caravana || ')', '') AS padre
        FROM animales a LEFT JOIN animales m ON m.id = a.madre_id LEFT JOIN animales p ON p.id = a.padre_id
        WHERE a.baja_motivo IS ${deBaja ? 'NOT NULL' : 'NULL'}`).all()
        .map((a) => {
          const suyos = activos.get(a.id) ?? [];
          return {
            ...a,
            ...evolucion(a, pesajes.get(a.id) ?? [], metasActuales[a.etapa]),
            ...estadoReproductivo(a.tipo, eventos.get(a.id) ?? []),
            con_cria: madresConCria.has(a.id),
            pendientes: sanidadPendiente(sanidad.get(a.id) ?? []),
            problemas: suyos.map((p) => p.problema),
            problemasTexto: suyos.map((p) => (p.detalle ? `${p.problema}: ${p.detalle}` : p.problema)).join(', '),
          };
        })
        .sort((x, y) => x.caravana.localeCompare(y.caravana, 'es', { numeric: true })
          || (x.color_caravana ?? '').localeCompare(y.color_caravana ?? '', 'es'));
    },

    crear(entrada) {
      return junto(() => {
        const a = validar(entrada, null);
        const r = db.prepare(`INSERT INTO animales
          (id, ${COLUMNAS.join(', ')}) VALUES (?, ${COLUMNAS.map(() => '?').join(', ')})`)
          .run(nuevoId(), ...COLUMNAS.map((c) => a[c]));
        if (texto(entrada.kilos)) guardarPeso(porId(r.lastInsertRowid), entrada.kilos);
        return ficha(r.lastInsertRowid);
      });
    },

    editar(id, entrada) {
      const previo = enStock(id);
      const a = validar(entrada, previo);
      db.prepare(`UPDATE animales SET ${COLUMNAS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
        .run(...COLUMNAS.map((c) => a[c]), previo.id);
      return ficha(previo.id);
    },

    // Cambia lo mismo en varios animales: todos o ninguno. Los detalles se agregan a los que ya tenga cada uno.
    editarGrupo({ ids, cambios }) {
      if (!Array.isArray(ids) || !ids.length) throw new ErrorDeDatos('Elegí al menos un animal.');
      const pedidos = Object.entries(cambios ?? {}).filter(([c, v]) => DE_GRUPO.includes(c) && texto(v));
      if (!pedidos.length) throw new ErrorDeDatos('Elegí al menos un dato para cambiar.');
      const { detalles, ...iguales } = Object.fromEntries(pedidos);
      const unicos = [...new Set(ids)];
      return junto(() => {
        const conNombre = (previo, accion) => {
          try { return accion(); } catch (e) {
            if (!(e instanceof ErrorDeDatos) || unicos.length === 1) throw e;
            throw new ErrorDeDatos(`No se cambió ningún animal, por la caravana ${nombrar(previo)}: ${e.message}`, e.estado);
          }
        };
        const previos = unicos.map((id) => enStock(id));
        let cambiados = 0;
        for (const previo of previos) {
          const a = conNombre(previo, () => validar({ ...iguales,
            ...(detalles && { detalles: [previo.detalles, texto(detalles)].filter(Boolean).join('\n') }) }, previo, true));
          if (COLUMNAS.every((c) => a[c] === previo[c])) continue;
          db.prepare(`UPDATE animales SET ${COLUMNAS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...COLUMNAS.map((c) => a[c]), previo.id);
          cambiados += 1;
        }
        if (iguales.tipo || iguales.color_caravana) for (const previo of previos) conNombre(previo, () => revisarRepetida(porId(previo.id), previo));
        return { cambiados };
      });
    },

    darDeBaja(id, { motivo, fecha, kilos }) {
      const a = enStock(id);
      const m = elegir(motivo, LISTAS.motivosBaja, 'el motivo');
      const f = validarFecha(fecha, 'La fecha de la baja');
      if ((a.fecha_compra && f < a.fecha_compra) || (a.fecha_nacimiento && f < a.fecha_nacimiento)) {
        throw new ErrorDeDatos('La baja no puede ser anterior a la compra o al nacimiento del animal.');
      }
      const k = m === 'Venta' ? validarKilos(kilos, 'El peso de venta', 20, 2000) : null;
      db.prepare('UPDATE animales SET baja_motivo = ?, baja_fecha = ?, baja_kilos = ? WHERE id = ?').run(m, f, k, a.id);
      return ficha(a.id);
    },

    deshacerBaja(id) {
      const a = porId(id);
      if (!ubicaciones()[a.campo]?.includes(a.potrero)) {
        throw new ErrorDeDatos(`${a.campo} / ${a.potrero} ya no existe. Agregalo en Campos y probá de nuevo.`, 409);
      }
      db.prepare('UPDATE animales SET baja_motivo = NULL, baja_fecha = NULL, baja_kilos = NULL WHERE id = ?').run(a.id);
      return ficha(a.id);
    },

    // Solo para cargas por error: borra la ficha sin dejar registro.
    eliminar(id) {
      db.prepare('DELETE FROM animales WHERE id = ?').run(enStock(id).id);
      return { ok: true };
    },

    registrarProblema(id, { problema, fecha, detalle }) {
      const a = enStock(id);
      const p = elegir(problema, LISTAS.problemas, 'el problema');
      const f = validarFecha(fecha || dia(), 'La fecha del problema');
      if (db.prepare('SELECT 1 FROM problemas WHERE animal_id = ? AND problema = ? AND resuelto IS NULL').get(a.id, p)) {
        throw new ErrorDeDatos(`"${p}" ya está en seguimiento para este animal.`, 409);
      }
      const d = p === CON_DETALLE ? texto(detalle).slice(0, 500) : '';
      db.prepare('INSERT INTO problemas (id, animal_id, problema, detalle, fecha) VALUES (?, ?, ?, ?, ?)').run(nuevoId(), a.id, p, d, f);
      return ficha(a.id);
    },

    resolverProblema(id) {
      const p = db.prepare('SELECT * FROM problemas WHERE id = ?').get(Number(id));
      if (!p) throw new ErrorDeDatos('Ese problema ya no existe.', 404);
      enStock(p.animal_id);
      db.prepare('UPDATE problemas SET resuelto = COALESCE(resuelto, ?) WHERE id = ?').run(dia(), p.id);
      return ficha(p.animal_id);
    },

    quitarProblema(id) {
      const p = db.prepare('SELECT * FROM problemas WHERE id = ?').get(Number(id));
      if (!p) throw new ErrorDeDatos('Ese problema ya no existe.', 404);
      enStock(p.animal_id);
      db.prepare('DELETE FROM problemas WHERE id = ?').run(p.id);
      return ficha(p.animal_id);
    },

    // Aplica una sola vez lo que se cargó en un dispositivo, aunque llegue repetido.
    // id: número único que pone el dispositivo. dia: cuándo se cargó.
    // anotar(resultado): lo que queda en el historial, o nada.
    aplicar({ id, dia: cuando }, accion, anotar = null) {
      if (!Number.isSafeInteger(id) || id < 1e14) throw new ErrorDeDatos('La carga no tiene un número válido.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cuando ?? '')) throw new ErrorDeDatos('La carga no tiene fecha.');
      if (cuando > hoy()) throw new ErrorDeDatos('La fecha de ese dispositivo está adelantada. Corregila y volvé a intentar.');
      if (db.prepare('SELECT 1 FROM operaciones WHERE id = ?').get(id)) return { repetida: true };
      return junto(() => {
        operacion = { id, dia: cuando };
        puesto = 0;
        try {
          const resultado = accion();
          db.prepare('INSERT INTO operaciones (id) VALUES (?)').run(id);
          if (anotar) {
            const r = anotar(resultado);
            // El número de la carga lleva el momento en que se hizo en el dispositivo.
            db.prepare('INSERT INTO registro (id, cuando, quien, perfil, que, animal_id, caravanas) VALUES (?, ?, ?, ?, ?, ?, ?)')
              .run(id, Math.floor(id / 1000), r.quien, r.perfil, r.que.slice(0, 300), r.animal_id ?? null, r.caravanas.slice(0, 300));
          }
          return resultado;
        } finally { operacion = null; }
      });
    },

    // Para describir los cambios en el historial.
    caravanaDe: (id) => {
      const a = db.prepare('SELECT caravana, color_caravana FROM animales WHERE id = ?').get(id);
      return a ? `${a.caravana}${a.color_caravana ? ` (${a.color_caravana})` : ''}` : null;
    },
    animalDe: (tabla, id) => (['pesajes', 'sanidad', 'eventos', 'problemas'].includes(tabla)
      ? db.prepare(`SELECT animal_id FROM ${tabla} WHERE id = ?`).get(id)?.animal_id ?? null : null),
    // Lo último primero. Con animal, solo lo de ese animal.
    historial: ({ animal = null, limite = 2000 } = {}) => db.prepare(`SELECT id, cuando, quien, perfil, que,
      (SELECT a.id FROM animales a WHERE a.id = registro.animal_id) AS animal_id, caravanas FROM registro
      ${animal ? 'WHERE animal_id = ?' : ''} ORDER BY cuando DESC, id DESC LIMIT ?`).all(...(animal ? [animal] : []), limite),

    // Todo el contenido, tabla por tabla. Sin orden fijo, dos copias iguales parecerían distintas.
    // conCargas agrega los números de las cargas ya aplicadas en los últimos 90 días, para no repetirlas.
    tablas: ({ conCargas = false } = {}) => Object.fromEntries([...TABLAS, ...(conCargas ? ['operaciones'] : [])].map((t) => {
      const columnas = db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().map((c) => c.name);
      return [t, { columnas, filas: db.prepare(`SELECT * FROM ${t}${t === 'operaciones' ? ` WHERE id > ${(Date.now() - 90 * 86_400_000) * 1000}` : ''} ORDER BY 1`).all() }];
    })),

    // Reemplaza todo el contenido por el de `tablas`: { animales: [{ id, caravana... }], ... }.
    cargarTablas: (tablas) => junto(() => {
      db.exec('PRAGMA defer_foreign_keys = ON'); // un ternero puede estar antes que su madre
      if (!tablas.animales) throw new Error('Falta la tabla animales.');
      for (const t of [...TABLAS, 'operaciones']) {
        db.exec(`DELETE FROM ${t}`);
        if (!tablas[t]?.length) continue; // una tabla agregada después no está en los datos viejos
        const usadas = db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().map((c) => c.name).filter((c) => c in tablas[t][0]);
        const agregar = db.prepare(`INSERT INTO ${t} (${usadas.join(', ')}) VALUES (${usadas.map(() => '?').join(', ')})`);
        for (const fila of tablas[t]) agregar.run(...usadas.map((c) => fila[c]));
      }
    }),

    // Cuántas filas se escribieron desde que se abrió la base.
    cambios: () => db.prepare('SELECT total_changes() AS n').get().n,

    cerrar: () => db.close(),
  };
}
