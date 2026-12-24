// The « Accueil » made for TDZ (tdz.html), after La Praline's own mock-up (Nathan 2026-12-24): « / » for a visitor who is
// not signed in, on TDZ's site only. A member keeps the calendar there, and finds this page at /tdz.
import type {Community, Env} from './types.ts';
import {isDevelopment} from './dev-environment.ts';
import {hasSessionCookie} from './core.ts';

const TDZ_PATH = '/tdz';
const asksTdzPage = (pathname: string) => /^\/tdz(?:\.html)?\/?$/.test(pathname);

// The page to serve instead of the one asked, a way back to « / » when this community has no such page, or null.
export function tdzHome(request: Request, env: Env, community: Community | null): Request | Response | null {
  if (!['GET', 'HEAD'].includes(request.method)) return null;
  const url = new URL(request.url),
    tdz = community?.slug === 'tdz';
  const page = () => new Request(new URL(TDZ_PATH, url), request);
  // Dev has no visitor (everyone signs in): the page is tried at its address.
  if (asksTdzPage(url.pathname)) return tdz || isDevelopment(env) ? page() : new Response(null, {status: 302, headers: {Location: '/'}});
  // ?auth=error: the calendar's page explains a refused sign-in. ?accueil: the choice of the simulator.
  if (!tdz || url.pathname !== '/' || url.searchParams.has('auth') || url.searchParams.has('accueil')) return null;
  return hasSessionCookie(request, env) ? null : page();
}
