// The former simulator choice, at /?accueil; « / » itself is the « Accueil » of the site (server/link-preview.ts,
// isAppAddress), in the simulator the pilot chose (cookie em_sim, front/game-context.ts).
import type {Env} from './types.ts';

// Never reused from a cache or as a 304: « / » without ?accueil is another page.
export async function homePage(request: Request, env: Env) {
  const headers = new Headers(request.headers);
  headers.delete('If-None-Match');
  headers.delete('If-Modified-Since');
  const asset = await env.ASSETS.fetch(new Request(request.url, {method: request.method, headers}));
  const page = new Response(asset.body, asset);
  page.headers.delete('ETag');
  page.headers.delete('Last-Modified');
  page.headers.set('Cache-Control', 'no-store');
  return page;
}
