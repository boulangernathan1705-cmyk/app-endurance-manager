// The band of a community that sent no banner: its logo, its name and its colour (styles/banner-media.css). The server puts
// it in the page (server/community-look.ts), the browser puts it back when the look changes (front/community-look.ts).
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

export function communityBand(name: string, logoUrl?: string | null) {
  return `<div class="hero-picture community-band" aria-hidden="true">${logoUrl ? `<img src="${escape(logoUrl)}" alt="">` : ''}<strong style="--band-letters:${Math.max(1, name.length)}" translate="no">${escape(name)}</strong></div>`;
}
