// Base de datos y reglas del rodeo.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

// Campos del PRD: los recibe la primera empresa que se crea. Las demás cargan los suyos.
export const UBICACIONES_INICIALES = {
  'Montes': ['U', 'Medio', 'Río'],
  'Duraznito': ['Casa', 'Corrales'],
  'Santa Lucía': ['Encierre', 'Pasto'],
};

// Para agregar una opción (por ejemplo, una raza) alcanza con sumarla acá.
export const LISTAS = {
  tipos: ['Vaquillona', 'Vaquillona para el año siguiente', 'Vaca', 'Vaca vieja', 'Ternero', 'Toro'],
  sexos: ['Hembra', 'Macho'],
  colores: ['Colorado', 'Negro', 'Pampa negro', 'Pampa colorado', 'Charolais'],
  razas: ['Bonsmara', 'Limangus', 'Aberdeen Angus', 'Criolla'],
  problemas: ['Tratamiento especial', 'Desternerada prematura', 'Pérdida de preñez'],
};

const TIPOS_MADRE = ['Vaca', 'Vaca vieja'];
const RESPALDOS_A_GUARDAR = 30;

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

function validarFecha(valor, nombre) {
  const f = texto(valor);
  const d = new Date(`${f}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || isNaN(d) || d.toISOString().slice(0, 10) !== f) {
    throw new ErrorDeDatos(`${nombre} no es válida.`);
  }
  if (f > hoy()) throw new ErrorDeDatos(`${nombre} no puede ser futura.`);
  return f;
}

function elegir(valor, lista, nombre) {
  const v = texto(valor);
  if (!v) throw new ErrorDeDatos(`Falta elegir ${nombre}.`);
  if (!lista.includes(v)) throw new ErrorDeDatos(`"${v}" no es una opción de ${nombre}.`);
  return v;
}

// Copia completa y consistente, aunque la base esté en uso.
export function copiarBase(db, archivo) {
  const temporal = `${archivo}.tmp`;
  rmSync(temporal, { force: true });
  db.prepare('VACUUM INTO ?').run(temporal);
  renameSync(temporal, archivo);
}

export function abrirRodeo(carpeta) {
  mkdirSync(carpeta, { recursive: true });
  const db = new DatabaseSync(join(carpeta, 'ganado.db'));
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS animales (
      id INTEGER PRIMARY KEY,
      caravana TEXT NOT NULL UNIQUE,
      tipo TEXT NOT NULL,
      sexo TEXT NOT NULL,
      color TEXT NOT NULL,
      raza TEXT NOT NULL,
      campo TEXT NOT NULL,
      potrero TEXT NOT NULL,
      origen TEXT NOT NULL DEFAULT '',
      fecha_compra TEXT,
      madre_id INTEGER REFERENCES animales(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS animales_madre ON animales(madre_id);
    CREATE TABLE IF NOT EXISTS problemas (
      id INTEGER PRIMARY KEY,
      animal_id INTEGER NOT NULL REFERENCES animales(id) ON DELETE CASCADE,
      problema TEXT NOT NULL,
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
  `);

  const porId = (id) => {
    const a = db.prepare('SELECT * FROM animales WHERE id = ?').get(Number(id));
    if (!a) throw new ErrorDeDatos('Ese animal no existe o fue eliminado.', 404);
    return a;
  };
  const porCaravana = (c) => db.prepare('SELECT * FROM animales WHERE caravana = ?').get(c);

  const ubicaciones = () => {
    const campos = new Map();
    for (const { campo, potrero } of db.prepare('SELECT campo, potrero FROM potreros ORDER BY id').all()) {
      if (!campos.has(campo)) campos.set(campo, []);
      campos.get(campo).push(potrero);
    }
    return Object.fromEntries(campos);
  };

  function nombreDeLugar(valor, existentes, nombre) {
    const v = texto(valor).replace(/\s+/g, ' ');
    if (!v) throw new ErrorDeDatos(`Falta el nombre del ${nombre}.`);
    if (v.length > 40) throw new ErrorDeDatos(`El nombre del ${nombre} es demasiado largo.`);
    if (v.includes('|')) throw new ErrorDeDatos(`El nombre del ${nombre} no puede llevar el signo |.`);
    // Si ya existe con otras mayúsculas o acentos, se usa el que está.
    return existentes.find((e) => e.localeCompare(v, 'es', { sensitivity: 'base' }) === 0) ?? v;
  }

  // Valida el animal completo. `previo` es null en un alta.
  function validar(entrada, previo) {
    const dato = { ...(previo ?? {}), ...entrada };
    const a = {};

    a.caravana = normalizarCaravana(dato.caravana);
    if (!a.caravana) throw new ErrorDeDatos('Falta el número de caravana.');
    if (a.caravana.length > 30) throw new ErrorDeDatos('El número de caravana es demasiado largo.');
    const repetido = porCaravana(a.caravana);
    if (repetido && repetido.id !== previo?.id) {
      throw new ErrorDeDatos(`Ya hay un animal con la caravana ${a.caravana}.`, 409);
    }

    a.tipo = elegir(dato.tipo, LISTAS.tipos, 'el tipo');
    a.color = elegir(dato.color, LISTAS.colores, 'el color');
    a.raza = elegir(dato.raza, LISTAS.razas, 'la raza');
    const lugares = ubicaciones();
    a.campo = elegir(dato.campo, Object.keys(lugares), 'el campo');
    a.potrero = elegir(dato.potrero, lugares[a.campo], 'el potrero');

    if (a.tipo === 'Ternero') {
      a.sexo = elegir(dato.sexo, LISTAS.sexos, 'el sexo');
    } else {
      a.sexo = a.tipo === 'Toro' ? 'Macho' : 'Hembra';
      if (previo?.tipo === 'Ternero' && previo.sexo !== a.sexo) {
        throw new ErrorDeDatos(
          `La caravana ${a.caravana} está cargada como ternero ${previo.sexo.toLowerCase()} y no puede pasar a ${a.tipo}. Si el sexo está mal, corregilo primero.`);
      }
    }

    a.origen = texto(dato.origen).slice(0, 200);
    a.fecha_compra = texto(dato.fecha_compra) ? validarFecha(dato.fecha_compra, 'La fecha de compra') : null;

    a.madre_id = previo?.madre_id ?? null;
    if ('madre' in entrada) {
      const caravanaMadre = normalizarCaravana(entrada.madre);
      if (!caravanaMadre) {
        a.madre_id = null;
      } else {
        const madre = porCaravana(caravanaMadre);
        if (!madre) throw new ErrorDeDatos(`No hay ningún animal con la caravana ${caravanaMadre}. Cargá primero a la madre.`);
        if (madre.id === previo?.id) throw new ErrorDeDatos('Un animal no puede ser su propia madre.');
        if (!TIPOS_MADRE.includes(madre.tipo)) {
          throw new ErrorDeDatos(`La caravana ${madre.caravana} figura como ${madre.tipo}. Si ya parió, cambiale primero el tipo a Vaca.`);
        }
        a.madre_id = madre.id;
      }
    }

    if (previo && !TIPOS_MADRE.includes(a.tipo)) {
      const { n } = db.prepare('SELECT COUNT(*) n FROM animales WHERE madre_id = ?').get(previo.id);
      if (n) throw new ErrorDeDatos(`La caravana ${a.caravana} tiene hijos registrados: solo puede ser Vaca o Vaca vieja.`);
    }
    return a;
  }

  const ficha = (id) => {
    const a = porId(id);
    return {
      ...a,
      madre: a.madre_id ? db.prepare('SELECT id, caravana, tipo FROM animales WHERE id = ?').get(a.madre_id) : null,
      hijos: db.prepare('SELECT id, caravana, tipo, sexo FROM animales WHERE madre_id = ? ORDER BY id DESC').all(a.id),
      problemas: db.prepare('SELECT id, problema, fecha, resuelto FROM problemas WHERE animal_id = ? ORDER BY resuelto IS NOT NULL, fecha DESC, id DESC').all(a.id),
    };
  };

  return {
    ficha,
    ubicaciones,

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
      const { n } = db.prepare('SELECT COUNT(*) n FROM animales WHERE campo = ? AND potrero = ?').get(c, p);
      if (n) throw new ErrorDeDatos(`Hay ${n} ${n === 1 ? 'animal' : 'animales'} en ${c} / ${p}. Movelos antes de quitar el potrero.`, 409);
      if (!db.prepare('DELETE FROM potreros WHERE campo = ? AND potrero = ?').run(c, p).changes) {
        throw new ErrorDeDatos('Ese potrero ya no existe.', 404);
      }
      return ubicaciones();
    },

    listar() {
      const activos = new Map();
      for (const p of db.prepare('SELECT animal_id, problema FROM problemas WHERE resuelto IS NULL ORDER BY id').all()) {
        if (!activos.has(p.animal_id)) activos.set(p.animal_id, []);
        activos.get(p.animal_id).push(p.problema);
      }
      return db.prepare(`SELECT a.id, a.caravana, a.tipo, a.sexo, a.color, a.raza, a.campo, a.potrero,
        a.origen, a.fecha_compra, m.caravana AS madre
        FROM animales a LEFT JOIN animales m ON m.id = a.madre_id`).all()
        .map((a) => ({ ...a, problemas: activos.get(a.id) ?? [] }))
        .sort((x, y) => x.caravana.localeCompare(y.caravana, 'es', { numeric: true }));
    },

    crear(entrada) {
      const a = validar(entrada, null);
      const r = db.prepare(`INSERT INTO animales
        (caravana, tipo, sexo, color, raza, campo, potrero, origen, fecha_compra, madre_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(a.caravana, a.tipo, a.sexo, a.color, a.raza, a.campo, a.potrero, a.origen, a.fecha_compra, a.madre_id);
      return ficha(r.lastInsertRowid);
    },

    editar(id, entrada) {
      const previo = porId(id);
      const a = validar(entrada, previo);
      db.prepare(`UPDATE animales SET caravana = ?, tipo = ?, sexo = ?, color = ?, raza = ?, campo = ?,
        potrero = ?, origen = ?, fecha_compra = ?, madre_id = ? WHERE id = ?`)
        .run(a.caravana, a.tipo, a.sexo, a.color, a.raza, a.campo, a.potrero, a.origen, a.fecha_compra, a.madre_id, previo.id);
      return ficha(previo.id);
    },

    eliminar(id) {
      db.prepare('DELETE FROM animales WHERE id = ?').run(porId(id).id);
      return { ok: true };
    },

    registrarProblema(id, { problema, fecha }) {
      const a = porId(id);
      const p = elegir(problema, LISTAS.problemas, 'el problema');
      const f = validarFecha(fecha || hoy(), 'La fecha del problema');
      if (db.prepare('SELECT 1 FROM problemas WHERE animal_id = ? AND problema = ? AND resuelto IS NULL').get(a.id, p)) {
        throw new ErrorDeDatos(`"${p}" ya está en seguimiento para este animal.`, 409);
      }
      db.prepare('INSERT INTO problemas (animal_id, problema, fecha) VALUES (?, ?, ?)').run(a.id, p, f);
      return ficha(a.id);
    },

    resolverProblema(id) {
      const p = db.prepare('SELECT * FROM problemas WHERE id = ?').get(Number(id));
      if (!p) throw new ErrorDeDatos('Ese problema ya no existe.', 404);
      db.prepare('UPDATE problemas SET resuelto = COALESCE(resuelto, ?) WHERE id = ?').run(hoy(), p.id);
      return ficha(p.animal_id);
    },

    quitarProblema(id) {
      const p = db.prepare('SELECT * FROM problemas WHERE id = ?').get(Number(id));
      if (!p) throw new ErrorDeDatos('Ese problema ya no existe.', 404);
      db.prepare('DELETE FROM problemas WHERE id = ?').run(p.id);
      return ficha(p.animal_id);
    },

    // Una copia por día con uso; conserva las últimas 30.
    respaldar() {
      const destino = join(carpeta, 'respaldos');
      const archivo = join(destino, `ganado-${hoy()}.db`);
      if (existsSync(archivo) || !db.prepare('SELECT 1 FROM animales UNION ALL SELECT 1 FROM potreros LIMIT 1').get()) return false;
      mkdirSync(destino, { recursive: true });
      db.prepare('VACUUM INTO ?').run(archivo);
      const copias = readdirSync(destino).filter((n) => /^ganado-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort();
      for (const vieja of copias.slice(0, -RESPALDOS_A_GUARDAR)) unlinkSync(join(destino, vieja));
      return true;
    },

    copiarEn: (archivo) => copiarBase(db, archivo),

    cerrar: () => db.close(),
  };
}
