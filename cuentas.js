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

const COLUMNAS_CUENTA = ['id', 'nombre', 'identificador', 'sal', 'clave', 'suspendida', 'serie'];
const COLUMNAS_CODIGO = ['id', 'cliente', 'codigo', 'vence', 'usado', 'empresa_id'];
const COLUMNAS_USUARIO = ['id', 'empresa_id', 'nombre', 'sal', 'clave', 'serie', 'creado'];
// Quién entra: el dueño de la empresa ve todo su campo; un empleado, una versión simple para cargar.
export const ROLES = { general: 'general', simple: 'simple' };

export function abrirCuentas(carpeta, { intentos = new Map() } = {}) {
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
  );
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    empresa_id INTEGER NOT NULL,
    nombre TEXT NOT NULL,
    sal BLOB NOT NULL,
    clave BLOB NOT NULL,
    serie INTEGER NOT NULL DEFAULT 1,
    creado INTEGER
  )`);
  // Las cuentas creadas antes no tienen estas columnas.
  const columnas = db.prepare('PRAGMA table_info(empresas)').all().map((c) => c.name);
  if (!columnas.includes('suspendida')) db.exec('ALTER TABLE empresas ADD COLUMN suspendida INTEGER');
  // Sube al cambiar la contraseña o suspender: las sesiones abiertas con la serie anterior dejan de valer.
  if (!columnas.includes('serie')) db.exec('ALTER TABLE empresas ADD COLUMN serie INTEGER NOT NULL DEFAULT 1');
  const rodeos = new Map();

  const buscar = (nombre) => db.prepare('SELECT * FROM empresas WHERE identificador = ?').get(identificar(nombre));
  const ids = () => db.prepare('SELECT id FROM empresas ORDER BY id').all().map((e) => e.id);

  // Sin contraseña: datos que ya están en GitHub y esperan que el dueño active su cuenta.
  const hayEmpresas = () => Boolean(db.prepare('SELECT 1 FROM empresas WHERE length(clave) > 0').get());
  const ponerClave = db.prepare('UPDATE empresas SET sal = ?, clave = ?, serie = serie + 1 WHERE id = ?');
  const empleado = (empresaId, id) => {
    const u = db.prepare('SELECT * FROM usuarios WHERE id = ? AND empresa_id = ?').get(Number(id) || 0, empresaId);
    if (!u) throw new ErrorDeDatos('Ese empleado no existe.', 404);
    return u;
  };

  function rodeoDe(id) {
    if (!rodeos.has(id)) rodeos.set(id, abrirRodeo(join(carpeta, 'empresas', String(id))));
    return rodeos.get(id);
  }

  return {
    rodeoDe,
    ids,
    usarRodeo: (id, accion) => accion(rodeoDe(id)),
    cambios: () => db.prepare('SELECT total_changes() AS n').get().n,
    hayEmpresas,
    serieDe: (id) => db.prepare('SELECT serie FROM empresas WHERE id = ? AND suspendida IS NULL').get(id)?.serie ?? null,

    // Para guardarlas como texto. Los datos binarios van en hexadecimal.
    volcar: () => ({
      empresas: {
        columnas: COLUMNAS_CUENTA,
        filas: db.prepare('SELECT id, nombre, identificador, lower(hex(sal)) AS sal, lower(hex(clave)) AS clave, suspendida, serie FROM empresas ORDER BY id').all(),
      },
      codigos: { columnas: COLUMNAS_CODIGO, filas: db.prepare('SELECT * FROM codigos_alta ORDER BY id').all() },
      usuarios: {
        columnas: COLUMNAS_USUARIO,
        filas: db.prepare('SELECT id, empresa_id, nombre, lower(hex(sal)) AS sal, lower(hex(clave)) AS clave, serie, creado FROM usuarios ORDER BY id').all(),
      },
    }),
    cargar({ empresas, codigos, usuarios = [] }) {
      const e = db.prepare(`INSERT INTO empresas (${COLUMNAS_CUENTA}) VALUES (?, ?, ?, ?, ?, ?, ?)`);
      for (const f of empresas) {
        e.run(Number(f.id), f.nombre, f.identificador ?? identificar(f.nombre), Buffer.from(f.sal ?? '', 'hex'), Buffer.from(f.clave ?? '', 'hex'),
          f.suspendida ? Number(f.suspendida) : null, Number(f.serie ?? 1));
      }
      const c = db.prepare(`INSERT INTO codigos_alta (${COLUMNAS_CODIGO}) VALUES (?, ?, ?, ?, ?, ?)`);
      for (const f of codigos) c.run(...COLUMNAS_CODIGO.map((x) => f[x]));
      const u = db.prepare(`INSERT INTO usuarios (${COLUMNAS_USUARIO}) VALUES (?, ?, ?, ?, ?, ?, ?)`);
      for (const f of usuarios) {
        u.run(Number(f.id), Number(f.empresa_id), f.nombre, Buffer.from(f.sal ?? '', 'hex'), Buffer.from(f.clave ?? '', 'hex'), Number(f.serie ?? 1), f.creado ? Number(f.creado) : null);
      }
    },

    // --- Empleados: entran con el nombre de la empresa y su propia contraseña ---
    equipo: (empresaId) => db.prepare('SELECT id, nombre, creado FROM usuarios WHERE empresa_id = ? ORDER BY nombre').all(empresaId),

    // La contraseña la arma el sistema: así no se repite con otra y no hay que inventarla. Se muestra una sola vez.
    async agregarUsuario(empresaId, nombre) {
      const n = limpiar(nombre);
      if (n.length < 2 || n.length > 40) throw new ErrorDeDatos('El nombre tiene que tener entre 2 y 40 caracteres.');
      if (db.prepare('SELECT 1 FROM usuarios WHERE empresa_id = ? AND lower(nombre) = lower(?)').get(empresaId, n)) {
        throw new ErrorDeDatos(`Ya hay un empleado que se llama ${n}.`, 409);
      }
      if (db.prepare('SELECT count(*) AS n FROM usuarios WHERE empresa_id = ?').get(empresaId).n >= 30) throw new ErrorDeDatos('Se pueden tener hasta 30 empleados.', 409);
      const clave = nuevoCodigo(), sal = randomBytes(16);
      const id = Number(db.prepare('INSERT INTO usuarios (empresa_id, nombre, sal, clave, creado) VALUES (?, ?, ?, ?, ?)')
        .run(empresaId, n, sal, await cifrar(clave, sal), Date.now()).lastInsertRowid);
      return { id, nombre: n, clave };
    },
    async renovarUsuario(empresaId, id) {
      const u = empleado(empresaId, id);
      const clave = nuevoCodigo(), sal = randomBytes(16);
      db.prepare('UPDATE usuarios SET sal = ?, clave = ?, serie = serie + 1 WHERE id = ?').run(sal, await cifrar(clave, sal), u.id);
      return { id: u.id, nombre: u.nombre, clave };
    },
    quitarUsuario(empresaId, id) {
      const u = empleado(empresaId, id);
      db.prepare('DELETE FROM usuarios WHERE id = ?').run(u.id);
      return { ok: true };
    },

    // Para firmar una sesión, y para saber después si sigue valiendo.
    series: (id, usuario) => ({
      serie: db.prepare('SELECT serie FROM empresas WHERE id = ? AND suspendida IS NULL').get(id)?.serie ?? null,
      serieUsuario: usuario ? db.prepare('SELECT serie FROM usuarios WHERE id = ? AND empresa_id = ?').get(usuario, id)?.serie ?? null : null,
    }),
    vigente({ id, serie, usuario, serieUsuario, admin }) {
      const e = db.prepare('SELECT id, nombre, serie FROM empresas WHERE id = ? AND suspendida IS NULL').get(id);
      if (!e || e.serie !== serie) return null;
      if (!usuario) return { id: e.id, nombre: e.nombre, rol: ROLES.general, ...(admin && { admin: true }) };
      const u = db.prepare('SELECT id, nombre, serie FROM usuarios WHERE id = ? AND empresa_id = ?').get(usuario, id);
      return u && u.serie === serieUsuario ? { id: e.id, nombre: e.nombre, rol: ROLES.simple, usuario: { id: u.id, nombre: u.nombre } } : null;
    },
    // Quien administra el sistema entra al campo de un cliente con todo el acceso.
    comoAdministrador(id) {
      const e = db.prepare('SELECT id, nombre FROM empresas WHERE id = ? AND length(clave) > 0').get(Number(id) || 0);
      if (!e) throw new ErrorDeDatos('Esa empresa no existe o todavía no está activada.', 404);
      return { id: e.id, nombre: e.nombre, rol: ROLES.general, admin: true };
    },
    empresas: () => db.prepare('SELECT id, nombre FROM empresas ORDER BY id').all(),

    // La primera es la del dueño del sistema.
    clientes: () => db.prepare('SELECT id, nombre, suspendida, length(clave) = 0 AS sinActivar FROM empresas ORDER BY id').all()
      .map((e, i) => ({ ...e, sinActivar: Boolean(e.sinActivar), propia: i === 0 })),

    // Corta el ingreso sin tocar los datos: al reactivarla, todo sigue como estaba.
    suspender(id, si) {
      if (!ids().includes(id)) throw new ErrorDeDatos('Esa empresa no existe.', 404);
      if (si && id === ids()[0]) throw new ErrorDeDatos('Tu propia empresa no se puede suspender.', 409);
      db.prepare('UPDATE empresas SET suspendida = ?, serie = serie + 1 WHERE id = ?').run(si ? Date.now() : null, id);
      return { ok: true };
    },

    codigos: () => db.prepare(`SELECT c.id, c.cliente, c.vence, c.usado, e.nombre AS empresa
      FROM codigos_alta c LEFT JOIN empresas e ON e.id = c.empresa_id ORDER BY c.id DESC`).all(),

    generarCodigo(cliente) {
      const n = limpiar(cliente);
      if (n.length < 2 || n.length > 60) throw new ErrorDeDatos('El nombre del cliente tiene que tener entre 2 y 60 caracteres.');
      // La primera empresa es la del dueño.
      if (!hayEmpresas()) throw new ErrorDeDatos('Primero tiene que estar tu propia empresa en este sistema. Después vas a poder generar códigos para clientes.', 409);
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
      const previa = buscar(n);
      if (previa && !previa.clave.length && !conCodigo) {
        ponerClave.run(sal, cifrada, previa.id);
        return { id: previa.id, nombre: previa.nombre, rol: ROLES.general };
      }
      if (previa) throw new ErrorDeDatos('Ya hay una empresa con ese nombre.', 409);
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
      return { id, nombre: n, rol: ROLES.general };
    },

    async entrar({ nombre, clave }) {
      const quien = identificar(nombre);
      const previos = intentos.get(quien);
      if (previos?.n >= MAX_INTENTOS && Date.now() < previos.hasta) {
        throw new ErrorDeDatos('Demasiados intentos. Esperá un minuto y probá de nuevo.', 429);
      }
      const e = buscar(nombre);
      const texto = typeof clave === 'string' ? clave.slice(0, 200) : '';
      const cifrada = await cifrar(texto, e?.sal ?? Buffer.alloc(16));
      let usuario = null;
      if (e?.clave.length && !timingSafeEqual(cifrada, e.clave)) {
        // Los códigos de empleado se pueden escribir con o sin guiones, en minúscula o mayúscula.
        const codigo = texto.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})(.{4})$/, '$1-$2-$3');
        for (const u of db.prepare('SELECT * FROM usuarios WHERE empresa_id = ?').all(e.id)) {
          if (timingSafeEqual(await cifrar(codigo, u.sal), u.clave)) { usuario = u; break; }
        }
      }
      if (!e?.clave.length || (!usuario && !timingSafeEqual(cifrada, e.clave))) {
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
      return usuario ? { id: e.id, nombre: e.nombre, rol: ROLES.simple, usuario: { id: usuario.id, nombre: usuario.nombre } }
        : { id: e.id, nombre: e.nombre, rol: ROLES.general };
    },

    async cambiarClave(nombre, clave) {
      const e = buscar(nombre);
      if (!e) throw new ErrorDeDatos('No hay ninguna empresa con ese nombre.', 404);
      validarClave(clave);
      const sal = randomBytes(16);
      ponerClave.run(sal, await cifrar(clave, sal), e.id);
    },

    // Para un cliente que la olvidó. Se muestra una sola vez.
    async renovarClave(id) {
      const e = db.prepare('SELECT id, nombre FROM empresas WHERE id = ? AND length(clave) > 0').get(id);
      if (!e) throw new ErrorDeDatos('Esa empresa no existe.', 404);
      const clave = nuevoCodigo(), sal = randomBytes(16);
      ponerClave.run(sal, await cifrar(clave, sal), e.id);
      return { nombre: e.nombre, clave };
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
