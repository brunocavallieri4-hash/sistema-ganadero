// Datos en la nube, para publicar en Vercel: ahí los archivos que escribe el programa no se conservan.
// Cada base (cuentas y una por empresa) se guarda entera en Postgres. Para usarla se trae a una carpeta temporal
// y, si cambió, se sube con su número de versión: si otro dispositivo guardó antes, se trae lo nuevo y se repite la acción.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DURACION_EN_INTERNET } from './atencion.js';
import { abrirCuentas, identificar } from './cuentas.js';
import { abrirRodeo, ErrorDeDatos, hoy } from './datos.js';
import { crearPrecios } from './precios.js';

const MAX_INTENTOS = 5;
const VUELTAS = 8;
const COPIAS_A_GUARDAR = 30; // días
const CUENTAS = 'cuentas';
const nombreDe = (id) => `empresa-${id}`;
const archivoDeEmpresa = (carpeta, id) => join(carpeta, 'empresas', String(id), 'ganado.db');

// El bloqueo evita que dos arranques simultáneos choquen al crear las tablas.
const TABLAS = `
  SELECT pg_advisory_xact_lock(4780);
  CREATE TABLE IF NOT EXISTS bases (nombre text PRIMARY KEY, version integer NOT NULL, contenido bytea NOT NULL, guardada timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS copias (nombre text, dia date, contenido bytea NOT NULL, PRIMARY KEY (nombre, dia));
  CREATE TABLE IF NOT EXISTS sesiones (token text PRIMARY KEY, empresa_id integer NOT NULL, nombre text NOT NULL, vence timestamptz NOT NULL);
  CREATE TABLE IF NOT EXISTS intentos (quien text PRIMARY KEY, n integer NOT NULL, hasta timestamptz NOT NULL);
  CREATE TABLE IF NOT EXISTS precios (fuente text PRIMARY KEY, datos jsonb NOT NULL);
`;

// grupo: un Pool de pg, o algo con la misma forma.
export function crearNube(grupo, { carpeta = join(tmpdir(), `rodeo-nube-${randomUUID()}`), traer } = {}) {
  let listas = null;
  async function consultar(sql, datos) {
    listas ??= grupo.query(TABLAS).catch((e) => { listas = null; throw e; });
    await listas;
    return (await grupo.query(sql, datos)).rows;
  }

  // --- Bases ---
  const abiertas = new Map();
  const turnos = new Map();

  // Dentro de una misma copia del programa, las acciones sobre una base van de a una.
  function enTurno(nombre, accion) {
    const turno = (turnos.get(nombre) ?? Promise.resolve()).then(accion);
    const fin = turno.catch(() => {}).then(() => { if (turnos.get(nombre) === fin) turnos.delete(nombre); });
    turnos.set(nombre, fin);
    return turno;
  }

  function soltar(nombre) {
    const a = abiertas.get(nombre);
    if (!a) return;
    abiertas.delete(nombre);
    a.base.cerrar();
    rmSync(a.carpeta, { recursive: true, force: true });
  }

  async function alDia(nombre) {
    const tengo = abiertas.get(nombre);
    // El contenido viaja solo si cambió desde la última vez.
    const [fila] = await consultar(
      'SELECT version, CASE WHEN version <> $2 THEN contenido END AS contenido FROM bases WHERE nombre = $1', [nombre, tengo?.version ?? 0]);
    if (tengo && (fila?.version ?? 0) === tengo.version) return tengo;
    soltar(nombre);
    // Mostrarla vacía taparía una pérdida de datos.
    if (!fila && nombre !== CUENTAS) throw new Error(`Falta la base ${nombre} en la nube.`);
    const suya = join(carpeta, randomUUID());
    const archivo = join(suya, nombre === CUENTAS ? 'cuentas.db' : 'ganado.db');
    mkdirSync(suya, { recursive: true });
    if (fila) writeFileSync(archivo, fila.contenido);
    const nueva = { version: fila?.version ?? 0, carpeta: suya, archivo, base: nombre === CUENTAS ? abrirCuentas(suya) : abrirRodeo(suya) };
    abiertas.set(nombre, nueva);
    return nueva;
  }

  // Guarda todas o ninguna. Devuelve false si alguna ya no está en la versión esperada.
  async function guardar(bases) {
    const c = await grupo.connect();
    let roto;
    try {
      await c.query('BEGIN');
      for (const { nombre, version, contenido } of bases) {
        const r = version
          ? await c.query('UPDATE bases SET contenido = $2, version = version + 1, guardada = now() WHERE nombre = $1 AND version = $3 RETURNING 1', [nombre, contenido, version])
          : await c.query('INSERT INTO bases (nombre, contenido, version) VALUES ($1, $2, 1) ON CONFLICT DO NOTHING RETURNING 1', [nombre, contenido]);
        if (!r.rows.length) {
          await c.query('ROLLBACK');
          return false;
        }
      }
      await c.query('COMMIT');
      return true;
    } catch (e) {
      roto = e;
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release(roto); // con un error, esa conexión se descarta
    }
  }

  // `tambien` agrega otras bases que tienen que guardarse junto con esta.
  const usar = (nombre, accion, tambien = () => []) => enTurno(nombre, async () => {
    for (let vuelta = 0; vuelta < VUELTAS; vuelta++) {
      const a = await alDia(nombre);
      const antes = a.base.cambios();
      let guardada = false;
      try {
        const resultado = await accion(a.base);
        if (a.base.cambios() === antes) return resultado;
        guardada = await guardar([{ nombre, version: a.version, contenido: readFileSync(a.archivo) }, ...tambien(resultado, a)]);
        if (guardada) {
          a.version += 1;
          return resultado;
        }
      } finally {
        // Lo que no quedó guardado en la nube no puede seguir en la copia temporal.
        if (!guardada && a.base.cambios() !== antes) soltar(nombre);
      }
      await new Promise((r) => setTimeout(r, Math.random() * 50 * (vuelta + 1)));
    }
    throw new ErrorDeDatos('Otro dispositivo está guardando al mismo tiempo. Probá de nuevo.', 503);
  });

  const cuentas = {
    usarRodeo: (id, accion) => usar(nombreDe(id), accion),
    hayEmpresas: () => usar(CUENTAS, (c) => c.hayEmpresas()),
    empresas: () => usar(CUENTAS, (c) => c.empresas()),
    clientes: () => usar(CUENTAS, (c) => c.clientes()),
    suspender: (id, si) => usar(CUENTAS, (c) => c.suspender(id, si)),
    codigos: () => usar(CUENTAS, (c) => c.codigos()),
    generarCodigo: (cliente) => usar(CUENTAS, (c) => c.generarCodigo(cliente)),
    anularCodigo: (id) => usar(CUENTAS, (c) => c.anularCodigo(id)),

    // La cuenta y su rodeo se guardan juntos: no puede quedar una sin el otro.
    crear: (dato, conCodigo) => usar(CUENTAS, (c) => c.crear(dato, conCodigo), ({ id }, { base, carpeta: suya }) => {
      base.rodeoDe(id); // crea el archivo si todavía no existe
      return [{ nombre: nombreDe(id), version: 0, contenido: readFileSync(archivoDeEmpresa(suya, id)) }];
    }),

    // Los intentos se cuentan en la nube, antes de comparar la clave, porque puede haber varias copias del programa.
    async entrar(dato) {
      const quien = identificar(dato.nombre).slice(0, 100);
      const [{ n }] = await consultar(`INSERT INTO intentos AS i VALUES ($1, 1, now() + interval '1 minute')
        ON CONFLICT (quien) DO UPDATE SET
          n = CASE WHEN i.hasta < now() THEN 1 ELSE i.n + 1 END,
          hasta = CASE WHEN i.hasta < now() OR i.n < ${MAX_INTENTOS} THEN now() + interval '1 minute' ELSE i.hasta END
        RETURNING n`, [quien]);
      if (n > MAX_INTENTOS) throw new ErrorDeDatos('Demasiados intentos. Esperá un minuto y probá de nuevo.', 429);
      const empresa = await usar(CUENTAS, (c) => c.entrar(dato));
      await consultar('DELETE FROM intentos WHERE quien = $1', [quien]);
      return empresa;
    },

    async cambiarClave(nombre, clave) {
      await sesiones.cerrarEmpresa(await usar(CUENTAS, (c) => c.cambiarClave(nombre, clave)));
    },
  };

  // --- Sesiones: se guarda el resumen del token, no el token ---
  const resumen = (token) => createHash('sha256').update(token).digest('hex');
  const sesiones = {
    abrir: (token, { id, nombre }) => consultar('INSERT INTO sesiones VALUES ($1, $2, $3, $4)',
      [resumen(token), id, nombre, new Date(Date.now() + DURACION_EN_INTERNET)]),
    async leer(token) {
      const [s] = await consultar('SELECT empresa_id AS id, nombre FROM sesiones WHERE token = $1 AND vence > now()', [resumen(token)]);
      return s ?? null;
    },
    cerrarEmpresa: (id) => consultar('DELETE FROM sesiones WHERE empresa_id = $1', [id]),
    cerrar: async (token) => { if (token) await consultar('DELETE FROM sesiones WHERE token = $1', [resumen(token)]); },
  };

  // --- Precios: cada fuente se guarda apenas se consulta ---
  async function conPrecios(accion) {
    const guardados = Object.fromEntries((await consultar('SELECT fuente, datos FROM precios')).map((f) => [f.fuente, f.datos]));
    let pendiente = Promise.resolve();
    const almacen = {
      leer: () => guardados,
      guardar(id, cambios) {
        guardados[id] = { ...guardados[id], ...cambios };
        pendiente = pendiente.then(() => consultar(
          'INSERT INTO precios AS p VALUES ($1, $2) ON CONFLICT (fuente) DO UPDATE SET datos = p.datos || excluded.datos', [id, JSON.stringify(cambios)]));
        pendiente.catch(() => {}); // el error se informa al terminar
      },
    };
    const resultado = await accion(crearPrecios(null, { almacen, traer }));
    await pendiente;
    return resultado;
  }
  const precios = {
    estado: () => conPrecios((p) => p.estado()),
    actualizar: (opciones) => conPrecios((p) => p.actualizar(opciones)),
    fijarFlete: (dato) => conPrecios((p) => p.fijarFlete(dato)),
  };

  return {
    cuentas,
    sesiones,
    precios,

    // Una copia por día de cada base, y limpieza de lo vencido.
    async mantener() {
      await consultar('INSERT INTO copias SELECT nombre, $1::date, contenido FROM bases ON CONFLICT DO NOTHING', [hoy()]);
      await consultar('DELETE FROM copias WHERE dia <= $1::date - $2::int', [hoy(), COPIAS_A_GUARDAR]);
      await consultar('DELETE FROM sesiones WHERE vence < now()');
      await consultar('DELETE FROM intentos WHERE hasta < now()');
    },

    // Pasa una carpeta de datos local a la nube. Nunca pisa lo que ya haya.
    async subir(origen) {
      if (!existsSync(join(origen, 'cuentas.db'))) throw new ErrorDeDatos('En esa carpeta no hay datos del sistema.');
      const locales = abrirCuentas(origen);
      const copia = join(carpeta, randomUUID());
      try {
        if (!locales.hayEmpresas()) throw new ErrorDeDatos('Todavía no hay empresas para subir.');
        locales.copiarEn(copia);
        const bases = [{ nombre: CUENTAS, version: 0, contenido: readFileSync(join(copia, 'cuentas.db')) },
          ...locales.ids().map((id) => ({ nombre: nombreDe(id), version: 0, contenido: readFileSync(archivoDeEmpresa(copia, id)) }))];
        await consultar('SELECT 1');
        if (!await guardar(bases)) throw new ErrorDeDatos('La nube ya tiene datos: no se pisan. No se subió nada.', 409);
        return bases.length - 1;
      } finally {
        locales.cerrar();
        rmSync(copia, { recursive: true, force: true });
      }
    },

    // Baja todo con la misma estructura que la carpeta `datos`.
    async bajar(destino) {
      if (existsSync(destino)) throw new ErrorDeDatos(`Ya existe ${destino}.`);
      const filas = await consultar('SELECT nombre, contenido FROM bases');
      if (!filas.length) throw new ErrorDeDatos('La nube todavía no tiene datos.');
      for (const { nombre, contenido } of filas) {
        const archivo = nombre === CUENTAS ? join(destino, 'cuentas.db') : archivoDeEmpresa(destino, nombre.slice(8));
        mkdirSync(dirname(archivo), { recursive: true });
        writeFileSync(archivo, contenido);
      }
      return filas.length - 1;
    },

    cerrar() {
      for (const nombre of [...abiertas.keys()]) soltar(nombre);
      rmSync(carpeta, { recursive: true, force: true });
    },
  };
}
