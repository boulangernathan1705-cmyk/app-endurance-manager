// Courses Solo: circuit outline, drawn for the site.
import {esc} from './core.ts';
import {circuitOutline, OUTLINE_FRAME} from '../../shared/circuit-outlines.ts';

// The white outline of a circuit, or '' when it is not drawn yet.
export function trackOutline(circuit?: string | null) {
  const d = circuitOutline(circuit);
  return d
    ? `<svg class="track-outline" viewBox="0 0 ${OUTLINE_FRAME.width} ${OUTLINE_FRAME.height}" data-outline="${esc(circuit)}" role="img" aria-label="Tracé du circuit"><path d="${d}"/></svg>`
    : '';
}
