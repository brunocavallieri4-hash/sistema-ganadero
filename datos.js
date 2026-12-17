// La base de cada empresa en un archivo, con sus copias. Las reglas están en public/rodeo.js.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearRodeo, hoy } from './public/rodeo.js';

export { ErrorDeDatos, hoy, LISTAS, UBICACIONES_INICIALES } from './public/rodeo.js';

const RESPALDOS_A_GUARDAR = 30;

// Copia completa y consistente, aunque la base esté en uso.
export function copiarBase(db, archivo) {
  // SQLite no puede escribir en rutas de más de 260 caracteres en Windows: se arma
  // en la carpeta temporal y después se copia.
  const temporal = join(tmpdir(), `rodeo-${randomUUID()}.db`);
  try {
    db.prepare('VACUUM INTO ?').run(temporal);
    copyFileSync(temporal, `${archivo}.tmp`);
    renameSync(`${archivo}.tmp`, archivo);
  } finally {
    rmSync(temporal, { force: true });
  }
}

export function abrirRodeo(carpeta) {
  mkdirSync(carpeta, { recursive: true });
  const db = new DatabaseSync(join(carpeta, 'ganado.db'));
  const rodeo = crearRodeo(db, () => {
    mkdirSync(join(carpeta, 'respaldos'), { recursive: true });
    copiarBase(db, join(carpeta, 'respaldos', `antes-de-actualizar-${hoy()}-${Date.now()}.db`));
  });
  return {
    ...rodeo,

    // Una copia por día con uso; conserva las últimas 30.
    respaldar() {
      const destino = join(carpeta, 'respaldos');
      const archivo = join(destino, `ganado-${hoy()}.db`);
      if (existsSync(archivo) || !db.prepare('SELECT 1 FROM animales UNION ALL SELECT 1 FROM potreros LIMIT 1').get()) return false;
      mkdirSync(destino, { recursive: true });
      copiarBase(db, archivo);
      const copias = readdirSync(destino).filter((n) => /^ganado-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort();
      for (const vieja of copias.slice(0, -RESPALDOS_A_GUARDAR)) unlinkSync(join(destino, vieja));
      return true;
    },

    copiarEn: (archivo) => copiarBase(db, archivo),
  };
}
