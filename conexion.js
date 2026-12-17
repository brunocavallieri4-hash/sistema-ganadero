// Conexión a la base de datos de la nube. Solo la usan Vercel y administrar-nube.js: la versión local no necesita paquetes.
import pg from 'pg';

export function conectar(direccion) {
  const grupo = new pg.Pool({ connectionString: direccion, max: 5, idleTimeoutMillis: 5000, connectionTimeoutMillis: 15000 });
  // La base se duerme cuando no se usa y corta las conexiones libres: se abre otra en el próximo pedido.
  grupo.on('error', (e) => console.error('Se cortó una conexión libre:', e.message));
  return grupo;
}
