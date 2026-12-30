// The outline of a circuit, drawn for the site: race cards, race pages, Courses Solo.
import {circuitVisual, esc} from './core.ts';
import {circuitFinish, circuitOutline, OUTLINE_FRAME} from '../../shared/circuit-outlines.ts';

// The white outline of a circuit with its finish line, or '' when it is not drawn yet.
export function trackOutline(circuit?: string | null) {
  const d = circuitOutline(circuit);
  return d
    ? `<svg class="track-outline" viewBox="0 0 ${OUTLINE_FRAME.width} ${OUTLINE_FRAME.height}" data-outline="${esc(circuit)}" role="img" aria-label="Tracé du circuit"><path d="${d}"/><path class="track-finish" d="${circuitFinish(circuit)}"/></svg>`
    : '';
}
// On a race's page: the outline, else the plan of the circuit (rare layouts not drawn yet).
export function circuitDrawing(circuit: string) {
  const outline = trackOutline(circuit);
  return outline ? `<span class="circuit-visual">${outline}</span>` : circuitVisual(circuit);
}
