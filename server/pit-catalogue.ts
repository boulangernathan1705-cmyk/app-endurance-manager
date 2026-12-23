// The static catalogue is the immutable initial seed; subsequent versions live in D1.
// Keep the original public URLs and byte/hash contract so existing plugins need no change.
import type {Env, Form, Row} from './types.ts';
import {fail, hash, now} from './core.ts';
const ROOT = '/downloads/simhub/pits/v1/',
  MAX = 1024 * 1024;
const roundEven = (n: number) => {
  const f = Math.floor(n);
  return n - f === 0.5 ? f + (f % 2) : Math.round(n);
};
const key = (g: Row) => g.track + '|' + roundEven(g.length);
export function cleanPitGeometry(g: Row) {
  if (
    !g ||
    g.validated !== true ||
    typeof g.track !== 'string' ||
    !g.track.trim() ||
    g.track !== g.track.trim() ||
    g.track.length > 200 ||
    typeof g.revision !== 'string' ||
    !/^v2:[0-9a-f]{64}$/.test(g.revision)
  )
    fail(400, 'Géométrie validée et empreinte LMU requises.');
  const {length, entry, span, slipIn, slipOut} = g;
  if (
    ![length, entry, span, slipIn, slipOut].every(Number.isFinite) ||
    length <= 100 ||
    length > 50000 ||
    entry < 0 ||
    entry >= length ||
    span <= 5 ||
    span >= length / 2 ||
    slipIn <= 0 ||
    slipOut <= 0 ||
    span + slipIn + slipOut >= length / 2
  )
    fail(400, 'Géométrie des stands invalide.');
  return {track: g.track, length, revision: g.revision, entry, span, slipIn, slipOut, validated: true};
}
export function nextPitSnapshot(previous: Row, input: Form) {
  const g: Row = cleanPitGeometry(input);
  const existing = previous.circuits.find((x: Row) => key(x) === key(g));
  if (existing) {
    if (Object.keys(g).every(k => g[k] === existing[k])) return null; // safe retry after lost HTTP response
    fail(409, 'Cette configuration est déjà publiée. Une correction administrative distincte est nécessaire.');
  }
  if (previous.circuits.length >= 1000) fail(409, 'Catalogue complet.');
  return {format: 1, revision: previous.revision + 1, allKnownValidated: false, circuits: [...previous.circuits, g]};
}
async function encode(s: Row) {
  const body = JSON.stringify(s) + '\n',
    size = new TextEncoder().encode(body).length;
  if (size > MAX) fail(413, 'Catalogue trop volumineux.');
  const sha256 = await hash(body);
  return {
    body,
    sha256,
    manifest: JSON.stringify({
      format: 1,
      revision: s.revision,
      size,
      sha256,
      count: s.circuits.length,
      allKnownValidated: s.allKnownValidated
    })
  };
}
async function seed(request: Request, env: Env) {
  const asset = async (file: string) => env.ASSETS.fetch(new Request(new URL(ROOT + file, request.url)));
  const response = await asset('revision.json');
  if (!response.ok) fail(503, 'Catalogue initial indisponible.');
  const manifest = await response.json<Row>();
  if (!/^[a-f0-9]{64}$/.test(manifest.sha256)) fail(503, 'Manifeste initial invalide.');
  const res = await asset('catalogue-' + manifest.sha256 + '.json');
  if (!res.ok) fail(503, 'Catalogue initial indisponible.');
  const body = await res.text();
  if ((await hash(body)) !== manifest.sha256 || new TextEncoder().encode(body).length !== manifest.size)
    fail(503, 'Catalogue initial incohérent.');
  return JSON.parse(body);
}
export async function publishPitCatalogue(request: Request, env: Env, userId: string) {
  // Limit actual streamed bytes even when Content-Length is missing.
  if (Number(request.headers.get('Content-Length') || 0) > 4096) fail(413, 'Publication trop volumineuse.');
  const reader = request.body?.getReader();
  if (!reader) fail(400, 'Publication vide.');
  let bytes = 0,
    parts: Uint8Array[] = [];
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 4096) {
        await reader.cancel();
        fail(413, 'Publication trop volumineuse.');
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let input;
  try {
    const buf = new Uint8Array(bytes);
    let i = 0;
    for (const p of parts) {
      buf.set(p, i);
      i += p.length;
    }
    input = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(buf));
  } catch {
    fail(400, 'Publication illisible.');
  }
  const geometry = cleanPitGeometry(input);
  // Optimistic concurrency: primary-key conflict means another publisher won. Re-read before retry.
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await env.DB.prepare('SELECT revision,body FROM pit_catalogue_versions ORDER BY revision DESC LIMIT 1').first();
    const previous = current ? JSON.parse(current.body) : await seed(request, env);
    const next = nextPitSnapshot(previous, geometry);
    if (!next) return {published: true, revision: previous.revision, count: previous.circuits.length, already: true};
    const encoded = await encode(next);
    const result = await env.DB.prepare(
      'INSERT OR IGNORE INTO pit_catalogue_versions(revision,sha256,body,manifest,publisher_id,created_at) VALUES(?,?,?,?,?,?)'
    )
      .bind(next.revision, encoded.sha256, encoded.body, encoded.manifest, userId, now())
      .run();
    if (result.meta?.changes === 1) return {published: true, revision: next.revision, count: next.circuits.length, already: false};
  }
  fail(409, 'Publication concurrente. Réessaie.');
}
export async function pitCatalogueDownload(request: Request, env: Env) {
  if (!['GET', 'HEAD'].includes(request.method)) return null;
  const name = new URL(request.url).pathname.slice(ROOT.length);
  const sha = /^catalogue-([a-f0-9]{64})\.json$/.exec(name)?.[1];
  if (name !== 'revision.json' && !sha) return null;
  const row = sha
    ? await env.DB.prepare('SELECT body FROM pit_catalogue_versions WHERE sha256=?').bind(sha).first()
    : await env.DB.prepare('SELECT manifest FROM pit_catalogue_versions ORDER BY revision DESC LIMIT 1').first();
  if (!row) return null; // fall back to the original static assets
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': sha ? 'public, max-age=31536000, immutable' : 'no-store',
    'X-Content-Type-Options': 'nosniff'
  };
  return new Response(request.method === 'HEAD' ? null : sha ? row.body : row.manifest, {headers});
}
