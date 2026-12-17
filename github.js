// Repositorio privado donde se guardan los datos en .md. Está separado del código a propósito.
import { createHash } from 'node:crypto';

export const REPOSITORIO_DATOS = 'brunocavallieri4-hash/sistema-ganadero-datos';
const API = 'https://api.github.com';
const REVISAR_PRIVADO = 10 * 60 * 1000;

// Sin identificarse, GitHub solo muestra los repositorios públicos.
export async function exigirPrivado(repositorio, traer = fetch) {
  const r = await traer(`${API}/repos/${repositorio}`, { signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return;
  throw new Error(r.ok ? `el repositorio ${repositorio} es público: no se suben datos` : `no se pudo comprobar que ${repositorio} sea privado (${r.status})`);
}

// La misma huella que usa git: permite saber si un archivo cambió sin bajarlo.
export const huella = (texto) => {
  const b = Buffer.from(texto);
  return createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
};

// El repositorio como base de datos, por la API: la nube no tiene git ni conserva archivos.
export function abrirRepositorio(repositorio, token, { rama = 'main', traer = fetch } = {}) {
  async function pedir(camino, { dato, encabezados } = {}) {
    let r;
    try {
      r = await traer(`${API}${camino}`, {
        method: dato ? 'POST' : 'GET', body: dato && JSON.stringify(dato), signal: AbortSignal.timeout(20000),
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...encabezados },
      });
    } catch (e) { throw new Error(`No se pudo conectar con GitHub (${e.name}).`); }
    if (r.status === 304) return null;
    if (r.status === 401) throw new Error('GitHub no acepta el permiso: GITHUB_DATOS_TOKEN venció o está mal copiado.');
    if (!r.ok) throw new Error(`GitHub respondió ${r.status} en ${camino.split('?')[0]}.`);
    return { dato: await r.json(), etag: r.headers.get('etag') };
  }

  let revisado = 0;
  async function exigir() {
    if (Date.now() - revisado < REVISAR_PRIVADO) return;
    const { dato } = await pedir(`/repos/${repositorio}`);
    if (dato.private !== true) throw new Error('El repositorio de datos es público: el sistema no lo usa.');
    revisado = Date.now();
  }

  let etag = null, ultima = null;

  // Último guardado. Si no hubo cambios, GitHub contesta sin contenido.
  async function cabeza() {
    await exigir();
    const r = await pedir(`/repos/${repositorio}/git/ref/heads/${rama}`, { encabezados: etag ? { 'If-None-Match': etag } : {} });
    if (r) {
      ultima = r.dato.object.sha;
      etag = r.etag;
    }
    return ultima;
  }

  return {
    cabeza,

    // Todos los archivos de ese momento: camino -> huella.
    async archivos(sha) {
      const { dato } = await pedir(`/repos/${repositorio}/git/trees/${sha}?recursive=1`);
      if (dato.truncated) throw new Error('El repositorio de datos tiene demasiados archivos.');
      return new Map(dato.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha]));
    },

    async leer(sha) {
      const { dato } = await pedir(`/repos/${repositorio}/git/blobs/${sha}`);
      const texto = Buffer.from(dato.content, 'base64').toString('utf8');
      if (huella(texto) !== sha) throw new Error('GitHub devolvió un archivo dañado.');
      return texto;
    },

    // Guarda todos los archivos o ninguno, y solo si nadie guardó después de `anterior`.
    // Devuelve el guardado nuevo, o null si otro se adelantó.
    async guardar(anterior, archivos) {
      await exigir();
      const { dato } = await pedir('/graphql', { dato: {
        query: 'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',
        variables: { input: {
          branch: { repositoryNameWithOwner: repositorio, branchName: rama },
          message: { headline: 'Datos actualizados' },
          expectedHeadOid: anterior,
          fileChanges: { additions: Object.entries(archivos).map(([path, texto]) => ({ path, contents: Buffer.from(texto).toString('base64') })) },
        } },
      } });
      const sha = dato.data?.createCommitOnBranch?.commit?.oid;
      if (sha) return sha;
      const { type, message } = dato.errors?.[0] ?? {};
      if (type === 'STALE_DATA') return null;
      // Con dos guardados en el mismo instante, GitHub a veces contesta FORBIDDEN en lugar de STALE_DATA.
      if (type === 'FORBIDDEN' && await cabeza() !== anterior) return null;
      throw new Error(`GitHub no guardó los datos: ${type ?? ''} ${message ?? ''}`.trim());
    },
  };
}
