// Cuentas de empresa. Cada una tiene su propia base en datos/empresas/<id>/ganado.db.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { abrirRodeo, copiarBase, ErrorDeDatos, UBICACIONES_INICIALES } from './datos.js';

const cifrar = (clave, sal) => promisify(scrypt)(clave, sal, 64);
const MAX_INTENTOS = 5;
const ESPERA_MS = 60_000;

const limpiar = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
// "Estancia Ñandú" y "estancia nandu" son la misma empresa al entrar.
export const identificar = (v) => limpiar(v).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function validarClave(clave) {
  if (typeof clave !== 'string' || clave.length < 8) throw new ErrorDeDatos('La contraseña tiene que tener al menos 8 caracteres.');
  if (clave.length > 200) throw new ErrorDeDatos('La contraseña es demasiado larga.');
}

// Código de alta para un cliente: sirve una sola vez. Sin letras ni números que se confundan al leerlos.
const LETRAS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const DIAS_CODIGO = 7;
const nuevoCodigo = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => LETRAS[randomInt(LETRAS.length)]).join('')).join('-');
// Se guarda el resumen: ni con una copia de la base se pueden conocer los códigos.
const resumirCodigo = (v) => createHash('sha256').update(String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

export function abrirCuentas(carpeta) {
  mkdirSync(carpeta, { recursive: true });
  const db = new DatabaseSync(join(carpeta, 'cuentas.db'));
  db.exec(`CREATE TABLE IF NOT EXISTS empresas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    identificador TEXT NOT NULL UNIQUE,
    sal BLOB NOT NULL,
    clave BLOB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS codigos_alta (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cliente TEXT NOT NULL,
    codigo TEXT NOT NULL UNIQUE,
    vence INTEGER NOT NULL,
    usado INTEGER,
    empresa_id INTEGER
  )`);
  // Las cuentas creadas antes no tienen esta columna.
  if (!db.prepare('PRAGMA table_info(empresas)').all().some((c) => c.name === 'suspendida')) {
    db.exec('ALTER TABLE empresas ADD COLUMN suspendida INTEGER');
  }
  const rodeos = new Map();
  const intentos = new Map();

  const buscar = (nombre) => db.prepare('SELECT * FROM empresas WHERE identificador = ?').get(identificar(nombre));
  const ids = () => db.prepare('SELECT id FROM empresas ORDER BY id').all().map((e) => e.id);

  function rodeoDe(id) {
    if (!rodeos.has(id)) rodeos.set(id, abrirRodeo(join(carpeta, 'empresas', String(id))));
    return rodeos.get(id);
  }

  return {
    rodeoDe,
    ids,
    usarRodeo: (id, accion) => accion(rodeoDe(id)),
    cambios: () => db.prepare('SELECT total_changes() AS n').get().n,
    hayEmpresas: () => ids().length > 0,
    empresas: () => db.prepare('SELECT id, nombre FROM empresas ORDER BY id').all(),

    // La primera es la del dueño del sistema.
    clientes: () => db.prepare('SELECT id, nombre, suspendida FROM empresas ORDER BY id').all().map((e, i) => ({ ...e, propia: i === 0 })),

    // Corta el ingreso sin tocar los datos: al reactivarla, todo sigue como estaba.
    suspender(id, si) {
      if (!ids().includes(id)) throw new ErrorDeDatos('Esa empresa no existe.', 404);
      if (si && id === ids()[0]) throw new ErrorDeDatos('Tu propia empresa no se puede suspender.', 409);
      db.prepare('UPDATE empresas SET suspendida = ? WHERE id = ?').run(si ? Date.now() : null, id);
      return { ok: true };
    },

    codigos: () => db.prepare(`SELECT c.id, c.cliente, c.vence, c.usado, e.nombre AS empresa
      FROM codigos_alta c LEFT JOIN empresas e ON e.id = c.empresa_id ORDER BY c.id DESC`).all(),

    generarCodigo(cliente) {
      const n = limpiar(cliente);
      if (n.length < 2 || n.length > 60) throw new ErrorDeDatos('El nombre del cliente tiene que tener entre 2 y 60 caracteres.');
      // La primera empresa es la del dueño: además, los datos de la computadora solo se pueden pasar a una nube vacía.
      if (!ids().length) throw new ErrorDeDatos('Primero tiene que estar tu propia empresa en este sistema. Después vas a poder generar códigos para clientes.', 409);
      const codigo = nuevoCodigo();
      db.prepare('INSERT INTO codigos_alta (cliente, codigo, vence) VALUES (?, ?, ?)').run(n, resumirCodigo(codigo), Date.now() + DIAS_CODIGO * 86_400_000);
      return { cliente: n, codigo, dias: DIAS_CODIGO };
    },

    anularCodigo(id) {
      if (!db.prepare('DELETE FROM codigos_alta WHERE id = ? AND usado IS NULL').run(Number(id) || 0).changes) {
        throw new ErrorDeDatos('Ese código ya se usó o ya no existe.', 409);
      }
      return { ok: true };
    },

    // conCodigo: exige un código de cliente vigente, que queda usado junto con la cuenta.
    async crear({ nombre, clave, codigo }, conCodigo = false) {
      const buscarCodigo = () => {
        if (!conCodigo) return null;
        const c = db.prepare('SELECT id FROM codigos_alta WHERE codigo = ? AND usado IS NULL AND vence > ?').get(resumirCodigo(codigo), Date.now());
        if (!c) throw new ErrorDeDatos('El código de alta no es correcto, ya se usó o venció.', 403);
        return c.id;
      };
      buscarCodigo();
      const n = limpiar(nombre);
      if (n.length < 2 || n.length > 60) throw new ErrorDeDatos('El nombre de la empresa tiene que tener entre 2 y 60 caracteres.');
      validarClave(clave);
      const sal = randomBytes(16);
      const cifrada = await cifrar(clave, sal);
      const idCodigo = buscarCodigo(); // otra vez: se pudo usar mientras se cifraba la contraseña
      if (buscar(n)) throw new ErrorDeDatos('Ya hay una empresa con ese nombre.', 409);
      const primera = ids().length === 0;
      let id;
      db.exec('BEGIN');
      try {
        id = Number(db.prepare('INSERT INTO empresas (nombre, identificador, sal, clave) VALUES (?, ?, ?, ?)')
          .run(n, identificar(n), sal, cifrada).lastInsertRowid);
        if (idCodigo) db.prepare('UPDATE codigos_alta SET usado = ?, empresa_id = ? WHERE id = ?').run(Date.now(), id, idCodigo);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      if (primera) {
        for (const [campo, potreros] of Object.entries(UBICACIONES_INICIALES)) {
          for (const potrero of potreros) rodeoDe(id).agregarPotrero({ campo, potrero });
        }
      }
      return { id, nombre: n };
    },

    async entrar({ nombre, clave }) {
      const quien = identificar(nombre);
      const previos = intentos.get(quien);
      if (previos?.n >= MAX_INTENTOS && Date.now() < previos.hasta) {
        throw new ErrorDeDatos('Demasiados intentos. Esperá un minuto y probá de nuevo.', 429);
      }
      const e = buscar(nombre);
      const cifrada = await cifrar(typeof clave === 'string' ? clave.slice(0, 200) : '', e?.sal ?? Buffer.alloc(16));
      if (!e || !timingSafeEqual(cifrada, e.clave)) {
        if (e) {
          const vigente = intentos.get(quien);
          const n = vigente && Date.now() < vigente.hasta ? vigente.n + 1 : 1;
          intentos.set(quien, { n, hasta: Date.now() + ESPERA_MS });
        }
        throw new ErrorDeDatos('La empresa o la contraseña no son correctas.', 403);
      }
      intentos.delete(quien);
      // Recién acá, con la contraseña bien puesta: un extraño no se entera de que está suspendida.
      if (e.suspendida) throw new ErrorDeDatos('La cuenta de esta empresa está suspendida. Comunicate con quien administra el sistema. Tus datos siguen guardados.', 403);
      return { id: e.id, nombre: e.nombre };
    },

    async cambiarClave(nombre, clave) {
      const e = buscar(nombre);
      if (!e) throw new ErrorDeDatos('No hay ninguna empresa con ese nombre.', 404);
      validarClave(clave);
      const sal = randomBytes(16);
      db.prepare('UPDATE empresas SET sal = ?, clave = ? WHERE id = ?').run(sal, await cifrar(clave, sal), e.id);
      return e.id;
    },

    respaldar() { for (const id of ids()) rodeoDe(id).respaldar(); },

    // Misma estructura que la carpeta de datos: recuperar es copiarla de vuelta.
    copiarEn(destino) {
      mkdirSync(destino, { recursive: true });
      copiarBase(db, join(destino, 'cuentas.db'));
      for (const id of ids()) {
        mkdirSync(join(destino, 'empresas', String(id)), { recursive: true });
        rodeoDe(id).copiarEn(join(destino, 'empresas', String(id), 'ganado.db'));
      }
    },

    cerrar() {
      for (const r of rodeos.values()) r.cerrar();
      db.close();
    },
  };
}
