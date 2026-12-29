import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {hasCode, lacksCode} from './source.ts';

const registration = fs.readFileSync('front/app/registration.ts', 'utf8');
const actions = fs.readFileSync('front/app/actions.ts', 'utf8');
const clientCore = fs.readFileSync('front/app/core.ts', 'utf8');
const eventView = fs.readFileSync('front/app/event-view.ts', 'utf8');
const crews = fs.readFileSync('front/app/crews.ts', 'utf8');
const core = fs.readFileSync('server/core.ts', 'utf8');
const worker = fs.readFileSync('server/worker.ts', 'utf8');
const eventList = fs.readFileSync('server/event-list.ts', 'utf8');
const apiShared = fs.readFileSync('server/api-shared.ts', 'utf8');
const game = fs.readFileSync('game.html', 'utf8');

test('all logged in pilots can use the Discord pilot picker', () => {
  hasCode(worker, /if \(!actor\.user\) fail\(401,'Connecte-toi avec Discord pour choisir un pilote\.'/);
  // Only the members of the community (its Discord server) can be picked.
  hasCode(eventList, /FROM memberships m JOIN users u ON u\.id=m\.user_id/);
  lacksCode(core, /if \(!manager\) fail\(403,'Seuls les organisateurs peuvent inscrire un autre pilote\.'/);
  // The participant list is loaded lazily when a registration form opens, scoped to the session.
  hasCode(clientCore, /export async function ensureParticipants\(\): Promise<Row\[\]>/);
  hasCode(clientCore, /api\('\/api\/participants'\)/);
  hasCode(clientCore, /state\.participantsLoaded=true;/);
  hasCode(eventView, /Inscrire un autre pilote/);
  hasCode(registration, /name="participant"/);
  hasCode(registration, /participantUserId/);
});

test('Discord identity is authoritative when another pilot is selected', () => {
  hasCode(core, /data\.name=\(await communityName\(env,discordUser\.id,cid\)\)\|\|discordUser\.name/);
  hasCode(core, /data\.nameKey=data\.name\.normalize/);
  hasCode(core, /Ce pseudo correspond à un pilote Discord\. Sélectionne son compte dans la liste\./);
});

test('external pilots stay owned by the account that created them', () => {
  hasCode(core, /user_id IS NULL AND guest_hash IS NULL AND created_by=\? AND lower\(name\)=lower\(\?\)/);
  hasCode(core, /\.bind\(cid,actor\.user!?\.id,data\.name\)/, 'and scoped to the community of the race');
  hasCode(core, /Connecte-toi avec Discord pour inscrire un autre pilote/);
});

test('adding and editing another pilot use the same native registration form', () => {
  hasCode(registration, /function renderRegistrationWorkspace\(event: RaceEvent,departure: Departure\)/);
  hasCode(registration, /function renderRegistrationForm\(event: RaceEvent,departure: Departure,stateDraft=draftFor\(departure\)\)/);
  hasCode(registration, /renderAvailabilityTimeline\(\{departure,duration,status:stateDraft\.status,interactive:true/);
  hasCode(actions, /case 'new-registration'/);
  hasCode(actions, /forOther:!!state\.user/);
  hasCode(actions, /case 'edit-registration'/);
  hasCode(actions, /state\.drafts\[departure\.id\]=registrationDraft\(reg\)/);
  assert.doesNotMatch(game, /front\/registration-sharing\.mjs|ux-refinement\.js/);
  assert.match(game, /app\.js\?v=[0-9]+-[a-z0-9-]+/i);
});

test('personal registration and crew creation stay contextualized in the same departure', () => {
  hasCode(eventView, /Modifier mon inscription/);
  hasCode(eventView, /S’inscrire/);
  hasCode(eventView, /Inscrire un autre pilote/);
  hasCode(eventView, /ux-summary-registration-actions/);
  lacksCode(eventView, /ux-summary-create-crew/);
  hasCode(eventView, /data-crew-builder-open data-departure="\$\{departure\.id\}"/);
  hasCode(eventView, /crew:departure=>crewButton\(event,departure\)/);
  hasCode(crews, /data-departure="\$\{departure\.id\}"/);
  lacksCode(registration, /\+ Ajouter un pilote/);
});

test('a registration is editable by its pilot and the managers, not by whoever entered him', () => {
  hasCode(core, /reg\.participant_user_id === actor\.user\.id/);
  hasCode(apiShared, /function canManageRegistration\(reg: Row, actor: Actor\)/);
  hasCode(apiShared, /return personal\(reg, actor\) \|\| isRegistrationManager\(actor\)/);
  hasCode(eventList, /canManageRegistration\(reg, actor\)/);
});

test('organizers and admins can edit every registration without owning it', () => {
  hasCode(apiShared, /return can\(actor, 'manage_registrations'\);/);
  hasCode(worker, /if \(!canManageRegistration\(reg,(actor|who)\)\) fail\(403/);
});

test('creator metadata is only exposed to creator participant or managers', () => {
  hasCode(eventList, /actor\.user\.id === creatorId \|\| actor\.user\.id === participantUserId \|\| isRegistrationManager\(actor\)/);
  hasCode(eventList, /addedByName:canSeeCreator \? reg\.creator_name \|\| '' : ''/);
  hasCode(registration, /registration-origin-info/);
  hasCode(registration, /Inscription ajoutée par/);
});

test('all the categories of a pilot are in one entry, saved and withdrawn together (Nathan 2026-12-22)', () => {
  lacksCode(registration + eventView, /autre catégorie|Ajouter une catégorie/);
  hasCode(registration, /api\(`\/api\/races\/\$\{event\.id\}\/entries`,'PUT'/);
  hasCode(eventView, /if\(mine\.length\)\{main=\{action:'delete-registration',label:'Me désinscrire'/);
  hasCode(actions, /entries=race\.format==='solo'\?\[reg\]:pilotEntries\(departure,reg\)/);
});

test('crew assignment still locks extra categories', () => {
  const migration = fs.readFileSync('migrations/0014_lock_categories_after_crew_assignment.sql', 'utf8');
  assert.match(migration, /CREATE TRIGGER participant_assigned_insert BEFORE INSERT ON registrations/);
});

test('the last step offers the same entry on the other starts of the race', () => {
  hasCode(registration, /Ajouter d’autres horaires \?/);
  // Only a new entry of one's own, on future starts where he is not entered yet.
  hasCode(registration, /if\(stateDraft\.id\|\|stateDraft\.forOther\|\|stateDraft\.locked\|\|!stateDraft\.category\)return \[\];/);
  hasCode(registration, /!\(item\.availability\|\|\[\]\)\.some\(\(reg: Registration\)=>reg\.mine\)/);
  hasCode(registration, /for\(const other of others\)for\(const category of draft\.categories\)items\.push/);
  hasCode(actions, /refreshAfterSave\(result\.notice\|\|'Inscription enregistrée\.'\)/);
  // Two steps, no summary (Nathan 2026-12-24): under the hours; Enter only submits on the last step.
  hasCode(registration, /export function lastRegistrationStep\(\)\{return 2;\}/);
  hasCode(registration, /\$\{otherStartsField\(event,departure,stateDraft\)\}\$\{moreFields\(departure,stateDraft\)\}/);
  hasCode(registration, /data-last-step="\$\{last\}"/);
});

test('no choice moves on by itself: « Continuer » on every step (Nathan 2026-12-21)', () => {
  const actions = fs.readFileSync('front/app/actions.ts', 'utf8');
  lacksCode(actions, /advanceRegistration/);
  hasCode(registration, /const next=step<last\?button\('registration-step'/);
});

test('step 1: several categories, « Peu importe la voiture » unless the pilot picks some (Nathan 2026-12-22)', () => {
  hasCode(registration, /export const REGISTRATION_STEPS=\['Catégories et voitures','Tes heures'\];/);
});

test('two steps: the last one saves, says what is missing under its title, and folds what is rarely filled in (Nathan 2026-12-24)', () => {
  lacksCode(registration.slice(registration.indexOf('export function renderSteppedRegistration')), /registration-summary|Récapitulatif/);
  hasCode(registration, /stateDraft\.id\?'Enregistrer':other\?'Inscrire le pilote':'M’inscrire'/);
  hasCode(actions, /if\(showSoloEntryGap\(form\)\|\|showRaceEntryGap\(form\)\)return;/);
  // Opened when there is something in it; the stream of an admin stays in view.
  hasCode(
    registration,
    /stateDraft\.moreOpen\?\?Boolean\(\(stateDraft\.preferredPilot&&!stateDraft\.soloDriver\)\|\|stateDraft\.comment\)/
  );
  hasCode(registration, /\$\{planning\?'':streamField\(event,departure,stateDraft\)\}\$\{otherStartsField/);
});

test('the community comes before the numbered steps: « Étape 1 » is said once', () => {
  assert.doesNotMatch(registration, /Étape 1 · Communauté/);
});
