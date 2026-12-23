import type {Community} from './types.ts';
import {appearanceOf} from './community.ts';
import {accentVariables} from '../shared/accent.ts';
import {communityBand} from '../shared/community-band.ts';

// Pages of a community's site come with its banner, logo and colour already in place: the browser never shows
// the site's own banner first, then swaps it once /api/session has answered (front/account-menu.ts does it again).
export function isCommunityPage(request: Request, label: string) {
  const url = new URL(request.url);
  return (
    Boolean(label) &&
    ['GET', 'HEAD'].includes(request.method) &&
    !url.pathname.startsWith('/api/') &&
    (request.headers.get('Accept') || '').includes('text/html')
  );
}

// The page differs from the static file: asked again in full (no 304 from the file's ETag) and never kept as is.
export function freshPageRequest(request: Request) {
  const headers = new Headers(request.headers);
  headers.delete('If-None-Match');
  headers.delete('If-Modified-Since');
  return new Request(request, {headers});
}

export function withCommunityLook(response: Response, community: Community | null) {
  const type = response.headers.get('Content-Type') || '';
  if (!community || response.status !== 200 || !type.includes('text/html') || typeof HTMLRewriter === 'undefined') return response;
  const {bannerUrl, bannerFocus, logoUrl, accent} = appearanceOf(community);
  const page = new Response(response.body, response);
  page.headers.delete('ETag');
  page.headers.delete('Last-Modified');
  page.headers.set('Cache-Control', 'no-cache');
  let rewriter = new HTMLRewriter().on('html', {
    element(html: any) {
      html.setAttribute('data-community', community.slug);
      const variables: Record<string, string> = {
        ...(accent ? accentVariables(accent) : {}),
        ...(bannerUrl ? {'--community-banner': `url(${bannerUrl})`, '--banner-focus': `${bannerFocus}%`} : {})
      };
      const style = Object.entries(variables).map(([name, value]) => `${name}:${value}`);
      if (style.length) html.setAttribute('style', style.join(';'));
      if (accent) html.setAttribute('data-community-accent', 'true');
      html.setAttribute('data-community-banner', bannerUrl ? 'own' : 'drawn');
    }
  });
  if (bannerUrl)
    rewriter = rewriter
      .on('source[data-em-mobile-banner]', {
        element(source: any) {
          source.remove();
        }
      })
      .on('img.hero-banner', {
        element(image: any) {
          image.removeAttribute('srcset');
          image.setAttribute('src', bannerUrl);
        }
      })
      .on('link[rel="preload"][as="image"]', {
        element(link: any) {
          if ((link.getAttribute('href') || '').includes('-banner')) {
            link.setAttribute('href', bannerUrl);
            link.removeAttribute('type');
          }
        }
      });
  else
    rewriter = rewriter
      .on('picture.hero-picture', {
        element(picture: any) {
          picture.replace(communityBand(community.name, logoUrl), {html: true});
        }
      })
      .on('link[rel="preload"][as="image"]', {
        element(link: any) {
          if ((link.getAttribute('href') || '').includes('-banner')) link.remove();
        }
      });
  if (logoUrl)
    rewriter = rewriter
      .on('img.brand-mark', {
        element(image: any) {
          image.setAttribute('src', logoUrl);
        }
      })
      .on('link[rel="icon"]', {
        element(link: any) {
          link.setAttribute('href', logoUrl);
          link.setAttribute('type', 'image/png');
        }
      });
  return rewriter.transform(page);
}

// Administration → Apparence shows the real calendar in a frame (front/look-preview.ts): those pages alone may be framed,
// and only by the site itself.
export function framedForPreview(request: Request, response: Response) {
  const url = new URL(request.url);
  if (!url.searchParams.has('apercu') || !/^\/(?:lmu|iracing)\/$/.test(url.pathname)) return response;
  const page = new Response(response.body, response);
  const policy = page.headers.get('Content-Security-Policy');
  if (policy) page.headers.set('Content-Security-Policy', policy.replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
  page.headers.set('X-Frame-Options', 'SAMEORIGIN');
  return page;
}
