import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker from '../server/worker.mjs';
import {linkTestServer, allowCrews, setMember, ORGA_ROLE} from './fixtures/discord-server.mjs';

// Vision pilote: one calendar for the pilot on every address, made of his communities' races, never more.
const ROOT='https://site.example';
const ADMIN='111111111111111111', PILOT='222222222222222222', MATE='333333333333333333';
const DEV='e0a1c0de-0000-4000-8000-000000000001', TEST='e0a1c0de-0000-4000-8000-000000000002';
const MIGRATIONS=readdirSync(new URL('../migrations/',import.meta.url)).filter(name=>name.endsWith('.sql')).sort();

class D1 {
  constructor(){this.db=new DatabaseSync(':memory:');this.db.exec('PRAGMA foreign_keys=ON;');for(const file of MIGRATIONS)this.db.exec(readFileSync(new URL(`../migrations/${file}`,import.meta.url),'utf8'));}
  prepare(sql){const self=this;return {params:[],bind(...params){this.params=params;return this;},async first(){return self.db.prepare(sql).get(...this.params)||null;},async all(){return {results:self.db.prepare(sql).all(...this.params)};},async run(){const result=self.db.prepare(sql).run(...this.params);return {meta:{changes:Number(result.changes)}};}};}
  async batch(statements){this.db.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());this.db.exec('COMMIT');return results;}catch(error){this.db.exec('ROLLBACK');throw error;}}
}

function harness(){
  const DB=new D1();
  DB.db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES(?,'commu-test','Commu Test','TEST',0)").run(TEST);
  linkTestServer(DB.db, DEV); allowCrews(DB.db, DEV);
  DB.db.prepare("UPDATE communities SET discord_guild_id='900000000000000009' WHERE id=?").run(TEST);
  DB.db.prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)').run(TEST,'900000000000000009',JSON.stringify(['access']));
  const env={DB,APP_ORIGIN:ROOT,COMMUNITY:'commu-dev',DISCORD_CLIENT_ID:'app-id',DISCORD_CLIENT_SECRET:'test-only-secret',ADMIN_DISCORD_IDS:ADMIN,BASE_DOMAIN:'site.example',ASSETS:{fetch:async()=>new Response('static')}};
  const jars=new Map();
  async function req(path,method='GET',data,actor='guest'){
    const jar=jars.get(actor)||{};
    const headers={'CF-Connecting-IP':actor,'Cookie':Object.entries(jar).map(([k,v])=>`${k}=${v}`).join('; ')};
    if(method!=='GET'){headers.Origin=ROOT;headers['Content-Type']='application/json';}
    const response=await worker.fetch(new Request(ROOT+path,{method,headers,body:method==='GET'?undefined:JSON.stringify(data||{})}),env);
    for(const raw of response.headers.getSetCookie()){const [pair]=raw.split(';');const i=pair.indexOf('=');const name=pair.slice(0,i),value=pair.slice(i+1);if(value)jar[name]=value;else delete jar[name];}
    jars.set(actor,jar);
    return {status:response.status,data:await response.clone().json().catch(()=>null)};
  }
  async function login(discordId,actor,name){
    const start=await worker.fetch(new Request(ROOT+'/api/auth/discord',{headers:{'CF-Connecting-IP':actor}}),env);
    const state=new URL(start.headers.get('Location')).searchParams.get('state');
    const jar={};for(const raw of start.headers.getSetCookie()){const [pair]=raw.split(';');const i=pair.indexOf('=');jar[pair.slice(0,i)]=pair.slice(i+1);}jars.set(actor,jar);
    const realFetch=globalThis.fetch;
    globalThis.fetch=async url=>new Response(JSON.stringify(String(url).endsWith('/token')?{access_token:'mock'}:{id:discordId,username:name}),{headers:{'Content-Type':'application/json'}});
    try{await req(`/api/auth/discord/callback?code=test&state=${state}`,'GET',null,actor);}finally{globalThis.fetch=realFetch;}
    for(const community of [DEV,TEST])setMember(DB.db,discordId,discordId===ADMIN?[ORGA_ROLE]:[],{communityId:community});
  }
  return {DB,env,req,login};
}
const race=(name,date='2090-10-15')=>({name,circuit:'spa',categories:['Hypercar','GT3'],departures:[{date,time:'20:00'}]});
const calendar=async(req,actor,everywhere=true)=>(await req('/api/events'+(everywhere?'?everywhere=1':''),'GET',null,actor)).data.events;

async function setup(){
  const h=harness();
  await h.login(ADMIN,'admin','Orga');await h.login(PILOT,'pilot','Alice');await h.login(MATE,'mate','Bob');
  h.env.COMMUNITY='commu-dev';
  assert.equal((await h.req('/api/events','POST',race('Course DEV'),'admin')).status,201);
  assert.equal((await h.req('/api/events','POST',race('Officielle','2090-10-16'),'admin')).status,201);
  h.DB.db.prepare("UPDATE events SET community_id='official' WHERE name='Officielle'").run();
  h.env.COMMUNITY='commu-test';
  assert.equal((await h.req('/api/events','POST',race('Course TEST','2090-10-17'),'admin')).status,201);
  h.env.COMMUNITY='commu-dev';
  return h;
}

test('the pilot calendar shows the races of all his communities, each with its site, the official race once', async () => {
  const {req}=await setup();
  const names=list=>list.map(event=>event.name).sort();
  // Without « everywhere », the address keeps its own list (other pages, older clients).
  assert.deepEqual(names(await calendar(req,'pilot',false)),['Course DEV','Officielle']);
  const events=await calendar(req,'pilot');
  assert.deepEqual(names(events),['Course DEV','Course TEST','Officielle']);
  assert.equal(events.find(event=>event.name==='Course TEST').site.slug,'commu-test');
  assert.equal(events.find(event=>event.name==='Course DEV').site.slug,'commu-dev');
  assert.match(events.find(event=>event.name==='Course TEST').site.url,/^https:\/\/commu-test\.site\.example\/$/);
  assert.equal(events.find(event=>event.name==='Officielle').site,undefined);
});

test('the pilot calendar never reads a community without « Accès », nor one he left', async () => {
  const {req,DB}=await setup();
  DB.db.prepare("UPDATE community_role_permissions SET permissions='[]' WHERE community_id=?").run(TEST);
  assert.deepEqual((await calendar(req,'pilot')).map(event=>event.name).sort(),['Course DEV','Officielle']);
  DB.db.prepare("UPDATE community_role_permissions SET permissions=? WHERE community_id=?").run(JSON.stringify(['access']),TEST);
  DB.db.prepare("UPDATE memberships SET status='left' WHERE community_id=? AND user_id=?").run(TEST,PILOT);
  assert.deepEqual((await calendar(req,'pilot')).map(event=>event.name).sort(),['Course DEV','Officielle']);
});

test('several communities never widen a right: an organiser here is a pilot there', async () => {
  const {req,env,DB}=await setup();
  DB.db.prepare("UPDATE community_role_permissions SET permissions=? WHERE community_id=?").run(JSON.stringify(['access','endurance']),TEST);
  setMember(DB.db,PILOT,[ORGA_ROLE],{communityId:DEV});
  // Bob enters the TEST race on its own address.
  env.COMMUNITY='commu-test';
  const testRace=(await calendar(req,'mate',false)).find(event=>event.name==='Course TEST');
  const departure=testRace.departures[0];
  assert.equal((await req(`/api/events/${testRace.id}/departures/${departure.id}/registrations`,'POST',{name:'x',category:'GT3',status:'whole'},'mate')).status,201);
  // Alice organises DEV (crews) but is only a pilot in TEST: on the DEV address, Bob's TEST entry stays read-only.
  env.COMMUNITY='commu-dev';
  const seen=(await calendar(req,'pilot')).find(event=>event.name==='Course TEST');
  const entry=seen.departures[0].availability.find(reg=>reg.name==='Bob');
  assert.ok(entry);
  assert.equal(entry.canEdit,false);
  // On the DEV address, the same organiser may change a DEV entry of Bob (his right there).
  const devRace=(await calendar(req,'pilot')).find(event=>event.name==='Course DEV');
  assert.equal((await req(`/api/events/${devRace.id}/departures/${devRace.departures[0].id}/registrations`,'POST',{name:'x',category:'GT3',status:'whole'},'mate')).status,201);
  assert.equal((await calendar(req,'pilot')).find(event=>event.name==='Course DEV').departures[0].availability.find(reg=>reg.name==='Bob').canEdit,true);
});

test('the main community gives the banner on every address, only among his communities', async () => {
  const {req}=await setup();
  assert.equal((await req('/api/session','GET',null,'pilot')).data.home,null);
  // First sign-in with several communities: he is asked to choose, once chosen never again.
  assert.equal((await req('/api/session','GET',null,'pilot')).data.askHome,true);
  assert.equal((await req('/api/me/home-community','PUT',{communityId:TEST},'pilot')).status,200);
  assert.equal((await req('/api/session','GET',null,'pilot')).data.askHome,false);
  const session=(await req('/api/session','GET',null,'pilot')).data;
  assert.equal(session.home.slug,'commu-test');
  assert.equal(session.communities.find(item=>item.slug==='commu-test').home,true);
  assert.equal((await req('/api/me/home-community','PUT',{communityId:'e0a1c0de-0000-4000-8000-0000000000ff'},'pilot')).status,403);
  assert.equal((await req('/api/me/home-community','PUT',{communityId:''},'pilot')).status,200);
  assert.equal((await req('/api/session','GET',null,'pilot')).data.home,null);
});

// A platform manager sees every community in his list: his calendar reads them all, on every address, even one
// whose Discord server he is not on (Nathan 2026-12-16: the TDZ events were missing from the FMT address).
test('the platform manager calendar reads every community of his list, on every address', async () => {
  const {req,DB}=await setup();
  DB.db.prepare("UPDATE memberships SET status='left' WHERE user_id=? AND community_id=?").run(ADMIN,TEST);
  const names=(await calendar(req,'admin')).map(event=>event.name).sort();
  assert.deepEqual(names,['Course DEV','Course TEST','Officielle']);
  // A pilot who left that server still does not see it.
  DB.db.prepare("UPDATE memberships SET status='left' WHERE user_id=? AND community_id=?").run(PILOT,TEST);
  assert.deepEqual((await calendar(req,'pilot')).map(event=>event.name).sort(),['Course DEV','Officielle']);
});

// « Rendre officielle » (Nathan 2026-12-16): only a platform manager, after a check against the official race.
const officialRace=(name,date,minutes,type='special')=>({name,circuit:'spa',categories:['Hypercar','GT3'],eventType:type,durationMinutes:minutes,departures:[{date,time:'20:00'}],official:true});

test('make official: checked against the official copy on the site, which it replaces when empty', async () => {
  const {req,DB}=await setup();
  assert.equal((await req('/api/events','POST',officialRace('6 Hours of Spa','2090-10-15',240),'admin')).status,201);
  const copy=DB.db.prepare("SELECT id FROM events WHERE name='6 Hours of Spa'").get().id;
  DB.db.prepare("INSERT INTO iracing_imports(community_id,external_id,event_id,created_at) VALUES('official','special:spa-6:2090-10-15',?,0)").run(copy);
  const race=DB.db.prepare("SELECT id,version FROM events WHERE name='Course DEV'").get();
  assert.equal((await req(`/api/events/${race.id}/official`,'GET',null,'pilot')).status,403);
  const check=(await req(`/api/events/${race.id}/official`,'GET',null,'admin')).data;
  assert.equal(check.match.source,'site');
  assert.equal(check.match.name,'6 Hours of Spa');
  assert.deepEqual(check.diffs.map(diff=>[diff.field,diff.expected]),[['name','6 Hours of Spa'],['durationMinutes',240]]);
  assert.equal(check.blocked,'');
  // Only the duration is corrected; the name is kept.
  assert.equal((await req(`/api/events/${race.id}/official`,'POST',{version:race.version,apply:['durationMinutes']},'admin')).status,200);
  const row=DB.db.prepare('SELECT community_id,name,duration_minutes,duration_hours FROM events WHERE id=?').get(race.id);
  assert.deepEqual({...row},{community_id:'official',name:'Course DEV',duration_minutes:240,duration_hours:4});
  assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM events WHERE id=?').get(copy).n,0);
  assert.equal(DB.db.prepare("SELECT event_id FROM iracing_imports WHERE external_id='special:spa-6:2090-10-15'").get().event_id,race.id);
});

test('make official: an official copy with entries stops it; a race that looks like nothing is only made official', async () => {
  const {req,DB}=await setup();
  assert.equal((await req('/api/events','POST',officialRace('6 Hours of Spa','2090-10-15',240),'admin')).status,201);
  const copy=DB.db.prepare("SELECT id,departures FROM events WHERE name='6 Hours of Spa'").get();
  const departure=JSON.parse(copy.departures)[0].id;
  assert.equal((await req(`/api/events/${copy.id}/departures/${departure}/registrations`,'POST',{name:'x',category:'GT3',status:'whole',communityId:DEV},'mate')).status,201);
  const race=DB.db.prepare("SELECT id,version FROM events WHERE name='Course DEV'").get();
  assert.match((await req(`/api/events/${race.id}/official`,'GET',null,'admin')).data.blocked,/déjà avec des inscrits/);
  assert.equal((await req(`/api/events/${race.id}/official`,'POST',{version:race.version},'admin')).status,409);
  assert.equal(DB.db.prepare('SELECT community_id FROM events WHERE id=?').get(race.id).community_id,DEV);
  // Another day: nothing alike, the race is only made official.
  DB.db.prepare("UPDATE events SET departures=json_set(departures,'$[0].startsAt',?) WHERE id=?").run(Date.parse('2090-10-25T18:00:00Z'),race.id);
  const check=(await req(`/api/events/${race.id}/official`,'GET',null,'admin')).data;
  assert.equal(check.match,null);
  assert.equal((await req(`/api/events/${race.id}/official`,'POST',{version:race.version},'admin')).status,200);
  assert.equal(DB.db.prepare('SELECT community_id FROM events WHERE id=?').get(race.id).community_id,'official');
});

test('make official: checked against a special event of the saved iRacing calendar, linked to the import', async () => {
  const {req,DB}=await setup();
  const season={season:{code:'2090S4'},championships:[],special_events:[{slug:'pcc-vir',name:'THE Production Car Challenge @ViR',date_start:'2090-10-15',date_end:'2090-10-16',track_name:'ViR Grand Course',car_class:'Production Car Challenge Cars',duration_minutes:240}]};
  DB.db.prepare("INSERT INTO iracing_sync_sources(name,payload,saved_at) VALUES('manifest',?,0),('season:2090S4',?,0)").run(JSON.stringify({current:'2090S4'}),JSON.stringify(season));
  DB.db.prepare("UPDATE events SET circuit='iracing-vir' WHERE name='Course DEV'").run();
  const race=DB.db.prepare("SELECT id,version FROM events WHERE name='Course DEV'").get();
  const check=(await req(`/api/events/${race.id}/official`,'GET',null,'admin')).data;
  assert.equal(check.match.source,'iracing');
  assert.deepEqual(check.diffs.map(diff=>[diff.field,diff.expected]),[['name','THE Production Car Challenge @ViR'],['durationMinutes',240]]);
  assert.equal((await req(`/api/events/${race.id}/official`,'POST',{version:race.version,apply:['name','durationMinutes']},'admin')).status,200);
  const row=DB.db.prepare('SELECT community_id,name,duration_minutes FROM events WHERE id=?').get(race.id);
  assert.deepEqual({...row},{community_id:'official',name:'THE Production Car Challenge @ViR',duration_minutes:240});
  // The import now knows this race: it never creates a copy.
  assert.equal(DB.db.prepare("SELECT event_id FROM iracing_imports WHERE external_id LIKE 'special:pcc-vir:%'").get().event_id,race.id);
});
