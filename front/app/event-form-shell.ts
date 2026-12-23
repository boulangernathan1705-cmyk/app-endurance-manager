import type {RaceEvent} from '../types.ts';
import {app, state, esc, button} from './core.ts';
import {helpContext} from '../context-help.ts';
import {renderPlanning} from './plan-page.ts';
import {renderEvent} from './event-view.ts';

// Preparing an event or changing a race: a window over the page, as entering a race. The page behind stays the planning
// (or the race being changed); « Fermer » goes back to it. Returns where the form goes.
export function formSheet(event: RaceEvent | null, title: string, helpTopic = 'create-endurance') {
  if (event && state.events.some(item => item.id === event.id)) {
    state.currentEventId = event.id;
    renderEvent();
  } else {
    const editing = state.editingEvent;
    renderPlanning();
    state.editingEvent = editing;
  }
  state.page = 'form';
  const overlay = document.createElement('section');
  overlay.className = 'form-sheet-overlay';
  overlay.innerHTML = `<div class="registration-sheet form-sheet" role="dialog" aria-modal="true" aria-labelledby="form-sheet-title"><div class="registration-workspace-head"><div class="registration-workspace-title"><h2 id="form-sheet-title" tabindex="-1">${esc(title)}</h2></div><span class="registration-workspace-actions">${helpContext(helpTopic)}${button('close-form', 'Fermer', event ? `data-id="${event.id}" aria-label="Fermer"` : 'aria-label="Fermer"', 'secondary-button registration-close-button')}</span></div><div class="form-sheet-body"></div></div>`;
  app.append(overlay);
  requestAnimationFrame(() => {
    if (!overlay.contains(document.activeElement)) overlay.querySelector('h2').focus({preventScroll: true});
  });
  return overlay.querySelector('.form-sheet-body');
}
