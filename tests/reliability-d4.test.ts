import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clickedOutsideDialog} from '../front/confirm-dialog.ts';
import {hasCode} from './source.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('clickedOutsideDialog ignore les clics dans la marge interne et ferme hors rectangle', () => {
  const dialog = {
    getBoundingClientRect: () => ({left: 100, right: 400, top: 80, bottom: 320, width: 300, height: 240})
  } as HTMLDialogElement;

  assert.equal(clickedOutsideDialog(dialog, {target: dialog, clientX: 110, clientY: 90} as unknown as MouseEvent), false);
  assert.equal(clickedOutsideDialog(dialog, {target: dialog, clientX: 250, clientY: 200} as unknown as MouseEvent), false);
  assert.equal(clickedOutsideDialog(dialog, {target: dialog, clientX: 90, clientY: 200} as unknown as MouseEvent), true);
  assert.equal(clickedOutsideDialog(dialog, {target: dialog, clientX: 250, clientY: 350} as unknown as MouseEvent), true);
  assert.equal(clickedOutsideDialog(dialog, {target: {}, clientX: 10, clientY: 10} as unknown as MouseEvent), false);

  const synthetic = {
    getBoundingClientRect: () => ({left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0})
  } as HTMLDialogElement;
  assert.equal(clickedOutsideDialog(synthetic, {target: synthetic, clientX: 0, clientY: 0} as unknown as MouseEvent), true);
});

test('les correctifs de fiabilité D4 sont câblés sur les fenêtres, la PWA, le mur et le hors ligne', () => {
  const confirm = read('front/confirm-dialog.ts');
  hasCode(confirm, /addEventListener\('popstate',cancel/);
  hasCode(confirm, /addEventListener\('hashchange',cancel/);
  hasCode(confirm, /clickedOutsideDialog\(dialog,event\)/);

  const startWindow = read('front/app/start-window.ts');
  hasCode(startWindow, /clickedOutsideDialog\(dialog,click\)/);

  const agenda = read('front/agenda.ts');
  hasCode(agenda, /clickedOutsideDialog\(dialog,event\)/);
  hasCode(agenda, /addEventListener\('popstate',close/);
  hasCode(agenda, /data\.error\|\|'Impossible pour le moment/);

  const categoryEntry = read('front/app/category-entry.ts');
  hasCode(categoryEntry, /event\.site\?\.id\?\[event\.site\.id\]:\[\]/);
  hasCode(categoryEntry, /Boolean\(always\?\.checked\)/);

  const pitWall = read('front/pit-wall.ts');
  hasCode(pitWall, /import'\.\/app-site\.ts'/);
  hasCode(pitWall, /installViewBar\(\)/);

  const accountMenu = read('front/account-menu.ts');
  hasCode(accountMenu, /quitView\(\);clearAppSite\(\);/);
  hasCode(read('front/app-site.ts'), /export function clearAppSite\(\)/);

  const alerts = read('front/alerts.ts');
  hasCode(alerts, /if\(foot\.dataset\.alertsBound\)return;/);

  const crewBuilder = read('crew-builder.ts');
  hasCode(crewBuilder, /document\.addEventListener\('endurance:refresh',\(\)=>\{sessionCache=null;/);

  const solo = read('front/app/lmu-weekly-solo.ts');
  hasCode(solo, /export async function renderLmuWeeklySolo\(\{tab='',target='',reset=false\}=\{\}\)/);
  hasCode(read('front/app/actions.ts'), /renderLmuWeeklySolo\(\{reset:true\}\)/);

  const crewCall = read('front/app/crew-call.ts');
  hasCode(crewCall, /let sending=false;/);
  hasCode(crewCall, /Arrêt en cours…/);
  hasCode(crewCall, /Envoi sur Discord…/);

  const sw = read('sw.ts');
  hasCode(sw, /cache\.addAll\(\['\/offline','\/images\/app-icon-192\.png'\]\)/);
  hasCode(sw, /caches\.match\('\/images\/app-icon-192\.png'\)/);
});
