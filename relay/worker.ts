// Relais du mur des stands, déployé à part du site (wrangler.relay-prod.jsonc et wrangler.relay-dev.jsonc) : une mise en
// ligne du site ne coupe pas le direct (le plugin du pilote au volant, les pages des coéquipiers). Il ne garde que le salon
// de chaque communauté (LiveRoom, server/live.ts, le même que sur le site) et n'ouvre la porte qu'avec un laissez-passer
// signé par le site (shared/relay-pass.ts). Aucune base de données, aucun compte : le site reste le seul à savoir qui a le
// droit.
import {drivingNow, openLive} from '../server/live.ts';
import type {Env} from '../server/types.ts';
import {readPass} from '../shared/relay-pass.ts';

export {LiveRoom} from '../server/live.ts';

const text = (body: string, status = 200): Response =>
  new Response(body, {status, headers: {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store'}});

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/') return text('Endurance Manager · relais du mur des stands');
    if (url.pathname !== '/socket' && url.pathname !== '/drivers') return text('Introuvable.', 404);
    const pass = await readPass(env.RELAY_SECRET, url.searchParams.get('pass'));
    if (!pass) return text('Laissez-passer refusé ou expiré.', 403);
    try {
      // « Mon équipe » of the plugin: who is driving now (same pass as a page, without opening a socket).
      if (url.pathname === '/drivers') return await drivingNow(env, pass.c, pass.u || '');
      return await openLive(request, env, pass.c, {Role: pass.r, User: pass.u || '', Name: pass.n || '', Color: pass.col || ''});
    } catch (caught) {
      const error = caught as {message?: string; status?: number};
      return text(error.message || 'Erreur du relais.', error.status || 500);
    }
  }
};
