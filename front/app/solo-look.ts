// Courses Solo: circuit outline and solid pictos of the rules, all drawn for the site.
import {esc} from './core.ts';
import {circuitOutline, OUTLINE_FRAME} from '../../shared/circuit-outlines.ts';

// The white outline of a circuit, or '' when it is not drawn yet.
export function trackOutline(circuit?: string | null) {
  const d = circuitOutline(circuit);
  return d
    ? `<svg class="track-outline" viewBox="0 0 ${OUTLINE_FRAME.width} ${OUTLINE_FRAME.height}" data-outline="${esc(circuit)}" role="img" aria-label="Tracé du circuit"><path d="${d}"/></svg>`
    : '';
}

const p = (body: string) => `<svg class="solo-picto" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${body}</svg>`;
const ring = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const teeth = [0, 45, 90, 135, 180, 225, 270, 315]
  .map(a => `<rect x="10.2" y="1" width="3.6" height="5" rx="1" transform="rotate(${a} 12 12)"/>`)
  .join('');
const car = (x: number, y: number) =>
  `<path transform="translate(${x} ${y})" fill-rule="evenodd" d="M2.2 0h3.6A2.2 2.2 0 0 1 8 2.2v6.6A2.2 2.2 0 0 1 5.8 11H2.2A2.2 2.2 0 0 1 0 8.8V2.2A2.2 2.2 0 0 1 2.2 0ZM1.5 3.2l.6 1.8h3.8l.6-1.8Zm.6 4-.5 1.6h4.8l-.5-1.6Z"/>`;
export const SOLO_PICTOS: Record<string, string> = {
  setup: p(`${teeth}<path fill-rule="evenodd" d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 4.6a3.4 3.4 0 1 1 0 6.8 3.4 3.4 0 0 1 0-6.8Z"/>`),
  assists: p(
    '<path fill-rule="evenodd" d="M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21Zm0 2.3a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4Z"/><path d="M9.3 9.6c.2-1.6 1.3-2.5 2.8-2.5 1.6 0 2.7 1 2.7 2.4 0 2-2.6 2-2.6 4.1" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12.1" cy="16.8" r="1.4"/>'
  ),
  warmers: p(
    `<path fill-rule="evenodd" d="M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21Z"/><path d="M8 6.5c-2 2.2 1.8 3.6 0 5.5s1.8 3.3 0 5.5M12.3 6.5c-2 2.2 1.8 3.6 0 5.5s1.8 3.3 0 5.5M16.6 6.5c-2 2.2 1.8 3.6 0 5.5s1.8 3.3 0 5.5" fill="none" stroke="var(--em-surface)" stroke-width="1.9" stroke-linecap="round"/>`
  ),
  grid: p(car(2.5, 1.5) + car(13.5, 11.5)),
  tyres: p(
    `<circle cx="12" cy="12" r="8.8" ${ring} style="stroke-width:3.4"/><path d="M12 12V6M12 12l5.7-1.9M12 12l3.5 4.9M12 12l-3.5 4.9M12 12l-5.7-1.9" ${ring}/><circle cx="12" cy="12" r="2.2"/>`
  ),
  limits: p(
    `<path d="M4 2v3.5M4 8.5V12M4 15v3.5M4 21v1" ${ring} style="stroke-width:2.2"/><g transform="rotate(14 14.5 12)"><path fill-rule="evenodd" d="M12.2 2h4.6a2.2 2.2 0 0 1 2.2 2.2v15.6a2.2 2.2 0 0 1-2.2 2.2h-4.6a2.2 2.2 0 0 1-2.2-2.2V4.2A2.2 2.2 0 0 1 12.2 2Zm-.5 6 .8 2.8h4l.8-2.8Zm.8 7.5-.6 2.5h5.2l-.6-2.5Z"/></g>`
  ),
  fuel: p(
    `<path fill-rule="evenodd" d="M4.5 2h8A1.5 1.5 0 0 1 14 3.5V20h1v2H2v-2h1V3.5A1.5 1.5 0 0 1 4.5 2Zm1 2.5v5h6v-5Z"/><path d="M14.5 12h1.3c1 0 1.5.7 1.5 1.7V17a1.7 1.7 0 0 0 3.4 0V9L17.5 5.5" ${ring}/>`
  )
};
