import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');

test('la création d’équipage est disponible dans la section Équipages du départ',()=>{
  const view=read('front/app/event-view.mjs');
  const css=read('styles/event-polish.css');
  const desktop=read('styles/event-shell-alignment.css');
  const mobile=read('styles/mobile-density-v2.css');
  const html=read('game.html');

  assert.match(view,/ux-summary-registration-actions\$\{canCreateCrew\?' is-three-actions':''\}/);
  // The crew button of a start: « Former les équipages » (organisers), the crew window, or « Demander un équipage ».
  assert.match(view,/ux-summary-create-crew" \$\{crewAction\.attrs\}/);
  assert.match(view,/kind:'builder',label:'Créer un équipage',attrs:`data-crew-builder-open/);
  assert.match(view,/const participation=renderPilots\(event,departure,\{canCreateCrew:canCreateCrewOnDeparture\(departure,event\)\}\);/);
  assert.match(read('front/app/crews.mjs'),/crew-section-create.*data-crew-builder-open/);
  assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css,/grid-template-columns:34px minmax\(220px,1fr\) max-content minmax\(420px,520px\)!important/);
  assert.match(css,/summary>\.fold-meta[\s\S]*grid-column:3!important/);
  assert.match(css,/summary>\.ux-summary-registration-actions[\s\S]*grid-column:4!important/);
  assert.match(desktop,/\.ux-summary-registration-actions\.is-three-actions[\s\S]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\) !important/);
  assert.match(desktop,/\.ux-summary-registration-actions:has\(> \.ux-summary-create-crew\)/);
  assert.match(desktop,/width:\s*clamp\(420px, 34vw, 520px\) !important/);
  assert.match(mobile,/\.departure-fold\[id\^="departure-"\] > summary > \.ux-summary-registration-actions[\s\S]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\) !important/);
  assert.doesNotMatch(css,/grid-template-columns:repeat\(auto-fit,minmax\((?:92|100)px,1fr\)\)/);
  assert.match(html,/event-shell-alignment\.css\?v=8-explicit-three-departure-actions/);
  assert.match(html,/event-polish\.css\?v=4-desktop-meta-action-columns/);
  assert.match(html,/mobile-density-v2\.css\?v=3-three-departure-actions/);
  assert.match(html,/src="\/app\.js\?v=[^"]+"/);
});
