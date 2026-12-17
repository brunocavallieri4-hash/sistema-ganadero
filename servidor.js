// Servidor local. Uso: node servidor.js [--abrir] [--puerto=4780] [--datos=carpeta]
import { createServer } from 'node:http';
import { exec } from 'node:child_process';
import { resolve } from 'node:path';
import { crearAtencion } from './atencion.js';
import { abrirCuentas } from './cuentas.js';
import { crearPrecios } from './precios.js';
import { crearRespaldoGit } from './respaldo.js';

const RAIZ = import.meta.dirname;

export const crearServidor = (cuentas, opciones) => createServer(crearAtencion(cuentas, opciones));

if (import.meta.main) {
  const opcion = (nombre, defecto) =>
    process.argv.find((a) => a.startsWith(`--${nombre}=`))?.split('=').slice(1).join('=') ?? defecto;
  // Modo internet: se activa con DOMINIO (por ejemplo, mi-rodeo.up.railway.app).
  const { DOMINIO, CODIGO_ALTA, CARPETA_DATOS, PORT } = process.env;
  const internet = DOMINIO ? { dominio: DOMINIO, codigoAlta: CODIGO_ALTA } : null;
  if (internet && ((CODIGO_ALTA ?? '').length < 12 || !CARPETA_DATOS)) {
    console.error('Para publicar en internet hacen falta CODIGO_ALTA (12 caracteres o más) y CARPETA_DATOS.');
    process.exit(1);
  }
  const puerto = Number(opcion('puerto', internet ? PORT || 4780 : 4780));
  const direccion = `http://localhost:${puerto}`;
  const abrir = () => {
    if (process.argv.includes('--abrir') && process.platform === 'win32') exec(`start "" "${direccion}"`);
  };

  const carpeta = resolve(RAIZ, opcion('datos', internet ? CARPETA_DATOS : 'datos'));
  const cuentas = abrirCuentas(carpeta);
  const precios = crearPrecios(carpeta);
  const actualizarPrecios = () => precios.actualizar().catch((e) => console.error('No se pudieron actualizar los precios:', e.message));
  const respaldar = () => {
    try { cuentas.respaldar(); } catch (e) { console.error('No se pudo hacer el respaldo:', e.message); }
  };
  respaldar();
  setInterval(respaldar, 60 * 60 * 1000).unref();

  // En internet o con otra carpeta de datos (pruebas) no se sube nada a GitHub.
  const github = internet || opcion('datos', null) ? null : crearRespaldoGit(RAIZ, cuentas);
  const servidor = crearServidor(cuentas, { estadoRespaldo: github?.estado, internet, precios });
  servidor.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log(`El puerto ${puerto} ya está en uso: probablemente el sistema ya está abierto en ${direccion}`);
      return abrir();
    }
    throw e;
  });
  // Sin HTTPS se expondrían las contraseñas: fuera del modo internet, solo atiende a esta computadora.
  servidor.listen(puerto, internet ? '0.0.0.0' : '127.0.0.1', () => {
    actualizarPrecios();
    setInterval(actualizarPrecios, 10 * 60 * 1000).unref();
    if (internet) return console.log(`Sistema ganadero publicado en https://${DOMINIO}`);
    console.log(`Sistema ganadero funcionando en ${direccion}`);
    console.log('Dejá esta ventana abierta mientras lo uses. Para cerrar el sistema, cerrala.');
    abrir();
    github?.subir();
    if (github) setInterval(github.subir, 5 * 60 * 1000);
  });
}
