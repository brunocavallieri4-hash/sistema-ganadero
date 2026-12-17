// Cuentas de empresa. Cada una tiene su propia base en datos/empresas/<id>/ganado.db.
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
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

export function abrirCuentas(carpeta) {
  mkdirSync(carpeta, { recursive: true });
  const db = new DatabaseSync(join(carpeta, 'cuentas.db'));
  db.exec(`CREATE TABLE IF NOT EXISTS empresas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    identificador TEXT NOT NULL UNIQUE,
    sal BLOB NOT NULL,
    clave BLOB NOT NULL
  )`);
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

    async crear({ nombre, clave }) {
      const n = limpiar(nombre);
      if (n.length < 2 || n.length > 60) throw new ErrorDeDatos('El nombre de la empresa tiene que tener entre 2 y 60 caracteres.');
      validarClave(clave);
      const sal = randomBytes(16);
      const cifrada = await cifrar(clave, sal);
      if (buscar(n)) throw new ErrorDeDatos('Ya hay una empresa con ese nombre.', 409);
      const primera = ids().length === 0;
      const r = db.prepare('INSERT INTO empresas (nombre, identificador, sal, clave) VALUES (?, ?, ?, ?)')
        .run(n, identificar(n), sal, cifrada);
      const id = Number(r.lastInsertRowid);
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
      return { id: e.id, nombre: e.nombre };
    },

    async cambiarClave(nombre, clave) {
      const e = buscar(nombre);
      if (!e) throw new ErrorDeDatos('No hay ninguna empresa con ese nombre.', 404);
      validarClave(clave);
      const sal = randomBytes(16);
      db.prepare('UPDATE empresas SET sal = ?, clave = ? WHERE id = ?').run(sal, await cifrar(clave, sal), e.id);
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
