import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const registration=fs.readFileSync('front/app/registration.mjs','utf8');
const actions=fs.readFileSync('front/app/actions.mjs','utf8');
const clientCore=fs.readFileSync('front/app/core.mjs','utf8');
const eventView=fs.readFileSync('front/app/event-view.mjs','utf8');
const crews=fs.readFileSync('front/app/crews.mjs','utf8');
const core=fs.readFileSync('server/core.mjs','utf8');
const worker=fs.readFileSync('server/worker.mjs','utf8');
const eventList=fs.readFileSync('server/event-list.mjs','utf8');
const apiShared=fs.readFileSync('server/api-shared.mjs','utf8');
const game=fs.readFileSync('game.html','utf8');

test('all logged in pilots can use the Discord pilot picker',()=>{
  assert.match(worker,/if \(!actor\.user\) fail\(401,'Connecte-toi avec Discord pour choisir un pilote\.'/);
  // Only the members of the community (its Discord server) can be picked.
  assert.match(eventList,/FROM memberships m JOIN users u ON u\.id=m\.user_id/);
  assert.doesNotMatch(core,/if \(!manager\) fail\(403,'Seuls les organisateurs peuvent inscrire un autre pilote\.'/);
  // The participant request is independent of the race request but stays session-scoped.
  assert.match(clientCore,/participantsNeeded \? \(session\.user && member \? api\('\/api\/participants'\)\.then\(result=>result\.participants\) : \[\]\) : state\.participants/);
  assert.match(clientCore,/if \(participantsNeeded\) \{\s*state\.participants=participants;\s*state\.participantsLoaded=true;/);
  assert.match(eventView,/Inscrire un autre pilote/);
  assert.match(registration,/name="participant"/);
  assert.match(registration,/participantUserId/);
});

test('Discord identity is authoritative when another pilot is selected',()=>{
  assert.match(core,/data\.name=await communityName\(env,discordUser\.id,cid\)\|\|discordUser\.name/);
  assert.match(core,/data\.nameKey=data\.name\.normalize/);
  assert.match(core,/Ce pseudo correspond à un pilote Discord\. Sélectionne son compte dans la liste\./);
});

test('external pilots stay owned by the account that created them',()=>{
  assert.match(core,/user_id IS NULL AND guest_hash IS NULL AND created_by=\? AND lower\(name\)=lower\(\?\)/);
  assert.match(core,/\.bind\(cid,actor\.user\.id,data\.name\)/, 'and scoped to the community of the race');
  assert.match(core,/Connecte-toi avec Discord pour inscrire un autre pilote/);
});

test('adding and editing another pilot use the same native registration form',()=>{
  assert.match(registration,/function renderRegistrationWorkspace\(event,departure\)/);
  assert.match(registration,/function renderRegistrationForm\(event,departure,stateDraft=draftFor\(departure\)\)/);
  assert.match(registration,/renderAvailabilityTimeline\(\{departure,duration,status:stateDraft\.status,interactive:true/);
  assert.match(actions,/case 'new-registration'/);
  assert.match(actions,/forOther:!!state\.user/);
  assert.match(actions,/case 'edit-registration'/);
  assert.match(actions,/state\.drafts\[departure\.id\]=registrationDraft\(reg\)/);
  assert.doesNotMatch(game,/front\/registration-sharing\.mjs|ux-refinement\.js/);
  assert.match(game,/app\.js\?v=[0-9]+-[a-z0-9-]+/i);
});

test('personal registration and crew creation stay contextualized in the same departure',()=>{
  assert.match(eventView,/Modifier mon inscription/);
  assert.match(eventView,/S’inscrire/);
  assert.match(eventView,/Inscrire un autre pilote/);
  assert.match(eventView,/ux-summary-registration-actions/);
  assert.doesNotMatch(eventView,/ux-summary-create-crew/);
  assert.match(crews,/crew-section-create/);
  assert.match(eventView,/data-crew-builder-open data-departure="\$\{departure\.id\}"/);
  assert.match(eventView,/renderPilots\(event,departure,\{crewAction:crewButton/);
  assert.match(crews,/data-departure="\$\{departure\.id\}"/);
  assert.doesNotMatch(registration,/\+ Ajouter un pilote/);
});

test('Discord registrations are editable by both creator and participant',()=>{
  assert.match(core,/reg\.participant_user_id === actor\.user\.id/);
  assert.match(core,/reg\.owner_user_id === actor\.user\.id/);
  assert.match(apiShared,/function canManageRegistration\(reg, actor\)/);
  assert.match(apiShared,/owned\(reg, actor\) \|\| isRegistrationManager\(actor\)/);
  assert.match(eventList,/canManageRegistration\(reg, actor\)/);
});

test('organizers and admins can edit every registration without owning it',()=>{
  assert.match(apiShared,/return can\(actor, 'manage_registrations'\);/);
  assert.match(worker,/if \(!canManageRegistration\(reg,(actor|who)\)\) fail\(403/);
});

test('creator metadata is only exposed to creator participant or managers',()=>{
  assert.match(eventList,/actor\.user\.id === creatorId \|\| actor\.user\.id === participantUserId \|\| isRegistrationManager\(actor\)/);
  assert.match(eventList,/addedByName:canSeeCreator \? \(userNames\.get\(creatorId\) \|\| ''\) : ''/);
  assert.match(registration,/registration-origin-info/);
  assert.match(registration,/Inscription ajoutée par/);
});

test('self and managed pilots can still add another category',()=>{
  assert.match(registration,/function renderAddCategoryAction/);
  assert.match(registration,/Ajouter une catégorie/);
  assert.match(registration,/const canAdd=!!source&&!assigned&&stateDraft\.mode!=='category'&&event\.categories/);
  assert.match(registration,/registration-workspace-actions/);
  assert.match(registration,/category-add-button/);
});

test('crew assignment still locks extra categories',()=>{
  const migration=fs.readFileSync('migrations/0014_lock_categories_after_crew_assignment.sql','utf8');
  assert.match(migration,/CREATE TRIGGER participant_assigned_insert BEFORE INSERT ON registrations/);
});

test('the summary offers the same entry on the other starts of the race', () => {
  assert.match(registration,/Ajouter d’autres horaires \?/);
  // Only a new entry of one's own, on future starts where this category is not entered yet.
  assert.match(registration,/if\(stateDraft\.id\|\|stateDraft\.forOther\|\|stateDraft\.mode==='category'\|\|stateDraft\.status==='unavailable'\|\|!stateDraft\.category\)return \[\];/);
  assert.match(registration,/!\(item\.availability\|\|\[\]\)\.some\(reg=>reg\.mine&&reg\.category===stateDraft\.category\)/);
  assert.match(registration,/await api\(`\/api\/races\/\$\{event\.id\}\/departures\/\$\{other\.id\}\/registrations`,'POST',\{\.\.\.payload,stream:undefined,version:undefined\}\)/);
  assert.match(actions,/refreshAfterSave\(result\.notice\|\|'Inscription enregistrée\.'\)/);
  // Offered in the summary (3 steps: category and cars, hours, summary); Enter only submits on the last step.
  assert.match(registration,/export function lastRegistrationStep\(\)\{return 3;\}/);
  assert.match(registration,/<\/div>\$\{otherStartsField\(event,departure,stateDraft\)\}/);
  assert.match(registration,/data-last-step="\$\{last\}"/);
});

test('a choice that answers its step moves on by itself (any car, whole race); a category shows its cars', () => {
  const actions=fs.readFileSync('front/app/actions.mjs','utf8');
  assert.match(actions,/function advanceRegistration\(event,departure,from,to=from\+1\)/);
  assert.match(actions,/draft\.carAny=false; rerenderRegistrationSection\(event,departure,'\[data-action="category"\]\[aria-pressed="true"\]',renderEvent\);/);
  assert.match(actions,/if\(value==='whole'&&advanceRegistration\(event,departure,2,lastRegistrationStep\(event,departure,draft\)\)\)break;/);
  assert.match(actions,/if\(departure\)advanceRegistration\(event,departure,1\);/);
  // Nothing moves while the step still misses something; back to the summary when coming from it.
  assert.match(actions,/catch\{return false;\}/);
  assert.match(actions,/draft\.returnToSummary\?last:/);
});

test('step 1 shows the cars of the chosen category under the categories (Nathan 2026-12-21)', () => {
  assert.match(registration,/export const REGISTRATION_STEPS=\['Catégorie et voiture','Heures de présence','Récapitulatif'\];/);
  assert.match(registration,/<div class="registration-category-cars">\$\{carPreferenceChoices\(stateDraft\.category,stateDraft\.cars,stateDraft\.carAny,`Voiture\(s\) en \$\{esc\(stateDraft\.category\)\}`\)\}<\/div>/);
  assert.match(registration,/\$\{summaryRow\(1,'Voiture\(s\)',cars\)\}\$\{summaryRow\(2,'Présence',/);
  assert.match(actions,/if\(step===1&&!draft\.carAny&&!\(draft\.cars\|\|\[\]\)\.length\)throw Error/);
});

test('a closed start shows its pilots: after each crew, then without a crew', () => {
  const planning=fs.readFileSync('front/app/planning.mjs','utf8');
  assert.match(planning,/data-tip="Sans équipage"/);
  assert.match(planning,/list\.map\(esc\)\.join\(' · '\)/);
  assert.match(planning,/' data-crew-line'/);
});
