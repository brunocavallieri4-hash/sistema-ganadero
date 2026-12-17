// Repositorio privado donde se guardan los datos en .md. Está separado del código a propósito.
import { createHash } from 'node:crypto';

export const REPOSITORIO_DATOS = 'brunocavallieri4-hash/sistema-ganadero-datos';
const API = 'https://api.github.com';

// Sin identificarse, GitHub solo muestra los repositorios públicos.
export async function exigirPrivado(repositorio, traer = fetch) {
  const r = await traer(`${API}/repos/${repositorio}`, { signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return;
  throw new Error(r.ok ? `el repositorio ${repositorio} es público: no se suben datos` : `no se pudo comprobar que ${repositorio} sea privado (${r.status})`);
}

const huella = (texto) => {
  const b = Buffer.from(texto);
  return createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
};

// Sube por la API los archivos que cambiaron, en un solo paso. La usa la nube, que no tiene git.
// Devuelve cuántos subió.
export async function subirArchivos(repositorio, token, archivos, traer = fetch) {
  const pedir = async (camino, metodo = 'GET', dato) => {
    const r = await traer(`${API}/repos/${repositorio}${camino}`, {
      method: metodo, body: dato && JSON.stringify(dato), signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (!r.ok) throw new Error(`GitHub respondió ${r.status} al guardar los datos.`);
    return r.json();
  };
  const { private: privado, default_branch: rama } = await pedir('');
  if (!privado) throw new Error('El repositorio de datos es público: no se suben datos.');
  const { object: { sha: anterior } } = await pedir(`/git/ref/heads/${rama}`);
  const { tree, truncated } = await pedir(`/git/trees/${anterior}?recursive=1`);
  const subidos = new Map(tree.map((t) => [t.path, t.sha]));
  const nuevos = Object.entries(archivos).filter(([camino, texto]) => truncated || subidos.get(camino) !== huella(texto));
  if (!nuevos.length) return 0;
  const { sha: arbol } = await pedir('/git/trees', 'POST', {
    base_tree: anterior, tree: nuevos.map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
  });
  const { sha } = await pedir('/git/commits', 'POST', { message: 'Datos actualizados', tree: arbol, parents: [anterior] });
  await pedir(`/git/refs/heads/${rama}`, 'PATCH', { sha });
  return nuevos.length;
}
