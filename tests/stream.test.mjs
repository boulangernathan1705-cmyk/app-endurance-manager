import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEvent} from '../server/core.mjs';
import {buildCalendarPayload} from '../server/discord-weekly-format.mjs';
import {streamUrl,streamDetails,isStreamLogo,STREAM_LOGO_MAX_LENGTH,streamSpan} from '../shared/stream.mjs';
import {readFileSync} from 'node:fs';

const stream = details => ({name:'LES 6H DE SPA', format:'solo', sim:'stream', details, departures:[{date:'2090-10-15', time:'00:00'}]});

test('a stream needs one time and starts at the earliest of its times', () => {
  assert.throws(() => validateEvent(stream({})), /heure du stream/);
  assert.throws(() => validateEvent(stream({raceSim:'lmu'})), /heure du stream ou celle du départ/);
  const race = validateEvent(stream({streamTime:'19:45', raceSim:'lmu', raceTime:'20:00', streamUrl:'tondeuz'}));
  assert.equal(race.sim, 'stream');
  assert.equal(race.departures[0].time, '19:45');
  assert.deepEqual(race.details, {streamTime:'19:45', raceSim:'lmu', raceTime:'20:00', streamUrl:'https://www.twitch.tv/tondeuz'});
  assert.equal(race.capacity, null);
  // Only the race's start: it is the stream's start too.
  assert.equal(validateEvent(stream({raceSim:'iracing', raceTime:'21:00'})).departures[0].time, '21:00');
  // Not a race: no race time kept.
  assert.deepEqual(validateEvent(stream({streamTime:'18:00', raceTime:'20:00'})).details, {streamTime:'18:00'});
  assert.throws(() => validateEvent(stream({streamTime:'18:00', raceSim:'ams2'})), /LMU ou iRacing/);
  assert.throws(() => validateEvent(stream({streamTime:'18:00', streamUrl:'https://example.com/live'})), /Twitch, YouTube ou Kick/);
});

test('a stream stays a stream once created, and an event never becomes one', () => {
  const existing = {format:'solo', sim:'stream', departures:'[]'};
  assert.throws(() => validateEvent({...stream({streamTime:'19:00'}), sim:'lmu', rounds:[{circuit:'spa', durationMinutes:30}]}, existing), /reste un stream/);
  assert.throws(() => validateEvent(stream({streamTime:'19:00'}), {format:'solo', sim:'lmu', departures:'[]'}), /reste un stream/);
});

test('stream addresses: a Twitch name or a Twitch, YouTube or Kick channel', () => {
  assert.equal(streamUrl('@Tondeuz'), 'https://www.twitch.tv/tondeuz');
  assert.equal(streamUrl('youtube.com/@chaine'), 'https://youtube.com/@chaine');
  assert.equal(streamUrl('https://evil.example/twitch.tv'), null);
});

test('the week’s calendar shows the stream, its crew and its link', () => {
  const event = {id:'e1', name:'LES 6H DE SPA', sim:'stream', circuits:[''], startsAt:Date.UTC(2090, 9, 15, 17, 45), capacity:null, entered:0,
    stream:{streamTime:'19:45', raceSim:'lmu', raceTime:'20:00', streamUrl:'https://www.twitch.tv/tondeuz', crew:{eventName:'6h de Spa', crew:'Équipage A', pilots:['Pilote 1', 'Pilote 2']}}};
  const box = buildCalendarPayload({periodLabel:'semaine', events:[event]}, {url:'https://tdz.example'}).embeds[0].fields[0];
  assert.match(box.name, /^🎙/);
  assert.match(box.value, /📺 Stream 19h45 sur \[Twitch\]\(https:\/\/www\.twitch\.tv\/tondeuz\) · 🏁 Départ 20h00 · 🎮 LMU/);
  assert.match(box.value, /6h de Spa avec l’\*\*Équipage A\*\* · Pilote 1, Pilote 2/);
  assert.doesNotMatch(box.value, /places|personne/);
});

test('free activity, description and streamer identity survive validation without a simulator restriction', () => {
  const details={isRace:true,activity:'Automobilista 2',streamerName:'La Praline',description:'Préparation de la course.\nPuis relais en équipe.',raceTime:'20:00'};
  const result=validateEvent(stream(details));
  assert.equal(result.departures[0].time,'20:00');
  assert.deepEqual(result.details,details);
  assert.equal(streamDetails({details:result.details}).raceSim,'');
  const discussion=validateEvent(stream({...details,isRace:false,streamTime:'19:00',activity:'Discussion avec le chat'}));
  assert.equal(discussion.details.raceTime,undefined);
  assert.equal(discussion.details.activity,'Discussion avec le chat');
  assert.equal(streamDetails({details:{raceSim:'lmu',raceTime:'21:00'}}).activity,'Le Mans Ultimate');
  assert.equal(streamDetails({details:{raceSim:'iracing'}}).isRace,true);
  assert.equal(validateEvent(stream({...details,activity:'Le Mans Ultimate'})).details.raceSim,'lmu');
});

test('new stream fields are bounded and logos must be small inline raster images', () => {
  const base={streamTime:'19:00',isRace:false};
  for(const [key,max] of [['activity',100],['streamerName',60],['description',1200]]){
    assert.throws(()=>validateEvent(stream({...base,[key]:'x'.repeat(max+1)})),/caractères/);
    assert.throws(()=>validateEvent(stream({...base,[key]:{text:'bad'}})),/caractères/);
  }
  assert.throws(()=>validateEvent(stream({...base,isRace:'false'})),/course/);
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
  assert.equal(validateEvent(stream({...base,logoUrl:png})).details.logoUrl,png);
  for(const logoUrl of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://example.com/logo.png','data:image/png;base64,PHNjcmlwdD4=',png+'x'.repeat(12000),123]){
    assert.throws(()=>validateEvent(stream({...base,logoUrl})),/Logo invalide/);
    assert.equal(isStreamLogo(logoUrl),false);
  }
  assert.equal(streamDetails({details:{...base,logoUrl:'javascript:bad',streamUrl:'javascript:bad'}}).logoUrl,'');
  assert.equal(streamDetails({details:{streamUrl:'javascript:bad'}}).streamUrl,'');
  // Even maximum-length Unicode fields plus the largest logo fit the existing JSON request limit.
  const largest={...base,activity:'😀'.repeat(50),streamerName:'😀'.repeat(30),description:'😀'.repeat(600),logoUrl:'x'.repeat(STREAM_LOGO_MAX_LENGTH)};
  assert.ok(new TextEncoder().encode(JSON.stringify(stream(largest))).length<24000);
});


test('a stream and an event keep the end of their stream, shown « 19h45–23h » on the week (Nathan 2026-11-02)', () => {
  assert.equal(validateEvent(stream({streamTime:'19:45', streamEnd:'23:00'})).details.streamEnd, '23:00');
  assert.throws(() => validateEvent(stream({streamTime:'19:45', streamEnd:'25:00'})), /fin du stream invalide/);
  assert.equal(streamSpan('19:45', '23:00'), '19h45–23h');
  assert.equal(streamSpan('21:00', ''), '21h');
  assert.equal(streamSpan('', '23:30'), 'jusqu’à 23h30');
  assert.equal(streamSpan('', ''), '');
  const week = readFileSync(new URL('../front/app/week-view.mjs', import.meta.url), 'utf8');
  // The link opens the stream without opening the race (the card is a button).
  assert.match(week, /data-stream-url=/);
  assert.match(week, /stopPropagation\(\);\s*window\.open\(link\.dataset\.streamUrl,'_blank','noopener,noreferrer'\)/);
});

test('une seule règle « même course » pour le calendrier et l’affiche du jour', async () => {
  const {isEnduranceTwin, sameRaceName} = await import('../shared/stream.mjs');
  const at = Date.parse('2026-11-13T19:00:00Z');
  assert.equal(sameRaceName(' Production Endurance Challenge ', 'production endurance challenge'), true);
  assert.equal(sameRaceName('', ''), false);
  assert.equal(isEnduranceTwin({name:'PEC', startsAt:at + 30 * 60000}, {name:'pec', startsAt:at}), true);
  assert.equal(isEnduranceTwin({name:'PEC', startsAt:at + 61 * 60000}, {name:'PEC', startsAt:at}), false);
});


test('TDZ solo event saves its own stream identity, only when streamed',()=>{
  const event=details=>({name:'Course TDZ',format:'solo',sim:'lmu',access:'open',rounds:[{circuit:'spa',durationMinutes:30}],details,departures:[{date:'2090-10-15',time:'21:00'}]});
  assert.deepEqual(validateEvent(event({type:'OPEN',streamTime:'20:00',streamUrl:'organisateur_test',streamerName:' Pilote '})).details,{type:'OPEN',streamTime:'20:00',streamUrl:'https://www.twitch.tv/organisateur_test',streamerName:'Pilote'});
  assert.equal(validateEvent(event({type:'OPEN',streamTime:'20:00',streamUrl:''})).details.streamUrl,'');
  assert.equal(validateEvent(event({type:'OPEN',streamUrl:'organisateur_test'})).details.streamUrl,undefined);
  assert.throws(()=>validateEvent(event({type:'OPEN',streamTime:'20:00',streamUrl:'https://example.com/live'})),/Twitch, YouTube ou Kick/);
});
