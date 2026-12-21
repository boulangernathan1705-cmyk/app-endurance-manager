import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import app from '../server/worker-with-migrations.mjs';
import {publishDue, purgeDrafts, remindUnpublished} from '../server/planning.mjs';

// The streamer's planning end to end: prepared events stay out of the site until they are published.
const SITE='https://commu-dev.endurance-manager.app';
const C1='e0a1c0de-0000-4000-8000-000000000001', G1='900000000000000001', ADMIN_ROLE='900000000000000002';
const MAX='100000000000000001', LEO='200000000000000001', PILOT='200000000000000002';
const MIGRATIONS=readdirSync(new URL('../migrations/',import.meta.url)).filter(name=>name.endsWith('.sql')).sort();
class D1 {
  constructor(){this.db=new DatabaseSync(':memory:');this.db.exec('PRAGMA foreign_keys=ON;');for(const file of MIGRATIONS)this.db.exec(readFileSync(new URL(`../migrations/${file}`,import.meta.url),'utf8'));}
  prepare(sql){const self=this;return {params:[],bind(...params){this.params=params;return this;},async first(){return self.db.prepare(sql).get(...this.params)||null;},async all(){return {results:self.db.prepare(sql).all(...this.params)};},async run(){const result=self.db.prepare(sql).run(...this.params);return {meta:{changes:Number(result.changes)}};}};}
  async batch(statements){this.db.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());this.db.exec('COMMIT');return results;}catch(error){this.db.exec('ROLLBACK');throw error;}}
}
const sha=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join('');

async function setup(){
  const DB=new D1(), db=DB.db;
  db.prepare('UPDATE communities SET discord_guild_id=?,modules=? WHERE id=?').run(G1,JSON.stringify({soloRaces:true}),C1);
  const perm=db.prepare('INSERT OR REPLACE INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)');
  perm.run(C1,G1,'["access","endurance","solo_open"]');perm.run(C1,ADMIN_ROLE,'["access","endurance","solo_open","admin"]');
  const tokens={};
  for(const [user,name,roles] of [[MAX,'Max',[ADMIN_ROLE]],[LEO,'Leo',[ADMIN_ROLE]],[PILOT,'Alice',[]]]){
    db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(user,name);tokens[user]=user.repeat(4).slice(0,64);
    db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(await sha(tokens[user]),user,4102444800);
    db.prepare("INSERT INTO memberships(community_id,user_id,discord_roles,status,checked_at,created_at) VALUES(?,?,?,'member',?,0)").run(C1,user,JSON.stringify(roles),4102444800);
  }
  const env={DB,APP_ORIGIN:SITE,BASE_DOMAIN:'endurance-manager.app',SITE_ENV:'development',COMMUNITY:'commu-dev',ADMIN_DISCORD_IDS:'100000000000000009',
    DISCORD_CLIENT_ID:'app-id',DISCORD_CLIENT_SECRET:'secret',ASSETS:{fetch:async()=>new Response('static')}};
  async function call(user,path,method='GET',data){
    const headers={'CF-Connecting-IP':user,Cookie:`__Secure-em_dev_session=${tokens[user]}`};
    if(method!=='GET'){headers.Origin=SITE;headers['Content-Type']='application/json';}
    const response=await app.fetch(new Request(SITE+path,{method,headers,body:method==='GET'?undefined:JSON.stringify(data||{})}),env,{waitUntil(){}});
    return {status:response.status,data:await response.json().catch(()=>null)};
  }
  const names=async user=>(await call(user,'/api/races?game=lmu')).data.events.map(event=>event.name).sort();
  return {db,env,call,names};
}
const race=(over={},round={})=>({name:'Soirée LMU',format:'solo',sim:'lmu',access:'open',categories:[],details:{streamTime:'20:00',streamEnd:'23:30'},
  rounds:[{circuit:'spa',durationMinutes:120,categories:['GT3'],...round}],departures:[{date:'2090-10-15',time:'21:00',tbd:false}],...over});

test('a prepared event is seen by those who create the races, never by the pilots', async () => {
  const {call,names,db}=await setup();
  const made=await call(LEO,'/api/planning','POST',{event:race()});
  assert.equal(made.status,201,JSON.stringify(made.data));
  assert.deepEqual((await call(LEO,'/api/planning')).data.drafts.map(item=>[item.event.name,item.missing]),[['Soirée LMU','']]);
  assert.equal((await call(MAX,'/api/planning')).data.drafts.length,1);
  assert.equal((await call(PILOT,'/api/planning')).status,403);
  for(const user of [MAX,LEO,PILOT])assert.deepEqual(await names(user),[]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM discord_pending').get().n,0,'Discord knows nothing of it');
  assert.equal((await call(PILOT,`/api/planning/${made.data.id}`,'DELETE',{version:1})).status,403);
  assert.equal((await call(MAX,`/api/planning/${made.data.id}`,'DELETE',{version:1})).status,200);
  assert.equal((await call(LEO,'/api/planning')).data.drafts.length,0);
});

test('published: the event appears for everyone with its creator, and leaves the prepared ones', async () => {
  const {call,names,db}=await setup();
  const {data:{id}}=await call(LEO,'/api/planning','POST',{event:race()});
  assert.deepEqual((await call(MAX,'/api/planning/publish','POST',{ids:[id],at:'now'})).data,{published:1});
  assert.deepEqual(await names(PILOT),['Soirée LMU']);
  const row=db.prepare('SELECT id,created_by,community_id FROM events').get();
  assert.deepEqual({...row},{id,created_by:LEO,community_id:C1});
  assert.equal(db.prepare('SELECT event_id FROM discord_pending WHERE community_id=?').get(C1).event_id,id);
  assert.equal((await call(LEO,'/api/planning')).data.drafts.length,0);
  assert.equal((await call(MAX,'/api/planning/publish','POST',{ids:[id],at:'now'})).status,409,'already online');
  // The next event of the same kind starts from this one, without its password.
  const [model]=(await call(LEO,'/api/planning')).data.models;
  assert.equal(model.sim,'lmu');assert.equal(model.time,'21:00');assert.equal(model.details.streamEnd,'23:30');assert.equal(model.rounds[0].durationMinutes,120);
});

test('without its circuit an event can be prepared, not published; anything else wrong is refused at once', async () => {
  const {call,names}=await setup();
  const {status,data}=await call(LEO,'/api/planning','POST',{event:race({}, {circuit:''})});
  assert.equal(status,201);
  const draft=(await call(LEO,'/api/planning')).data.drafts[0];
  assert.equal(draft.missing,'Circuit à choisir');assert.equal(draft.event.circuit,'');assert.deepEqual(draft.event.rounds[0].categories,['GT3']);
  for(const at of ['now',Date.parse('2090-10-01T18:00:00Z')])assert.match((await call(LEO,'/api/planning/publish','POST',{ids:[data.id],at})).data.error,/circuit à choisir/);
  assert.equal((await call(LEO,'/api/planning','POST',{event:race({name:''})})).status,400);
  assert.equal((await call(LEO,'/api/planning','POST',{event:race({departures:[{date:'2024-10-15',time:'21:00'}]})})).status,400);
  assert.equal((await call(LEO,'/api/planning','POST',{event:race({official:true})})).status,403);
  assert.equal((await call(LEO,`/api/planning/${data.id}`,'PATCH',{version:1,event:race()})).status,200);
  assert.equal((await call(LEO,`/api/planning/${data.id}`,'PATCH',{version:1,event:race()})).status,409);
  assert.equal((await call(LEO,'/api/planning/publish','POST',{ids:[data.id],at:'now'})).status,200);
  assert.deepEqual(await names(PILOT),['Soirée LMU']);
});

test('at the chosen time every event goes online together; an incomplete one stays prepared', async () => {
  const {call,names,env,db}=await setup(),when=Date.now()+3600_000,ids=[];
  for(const name of ['Lundi','Mardi','Jeudi'])ids.push((await call(LEO,'/api/planning','POST',{event:race({name})})).data.id);
  assert.equal((await call(LEO,'/api/planning/publish','POST',{ids,at:when})).status,200);
  assert.equal((await call(LEO,'/api/planning/publish','POST',{ids,at:Date.now()-1000})).status,400);
  const drafts=(await call(LEO,'/api/planning')).data.drafts;
  assert.ok(drafts.every(item=>item.publishAt===when));
  // Jeudi loses its circuit after being planned.
  const last=drafts.find(item=>item.id===ids[2]);
  assert.equal((await call(LEO,`/api/planning/${ids[2]}`,'PATCH',{version:last.version,event:race({name:'Jeudi'},{circuit:''})})).status,200);
  assert.equal(await publishDue(env,when-1),0);
  assert.equal(await publishDue(env,when),2);
  assert.equal(await publishDue(env,when),0);
  assert.deepEqual(await names(PILOT),['Lundi','Mardi']);
  assert.deepEqual({...db.prepare('SELECT id,publish_at FROM event_drafts').get()},{id:ids[2],publish_at:null});
});

test('the date can be taken off; the day before, the creator is told once that nothing is published', async () => {
  const {call,env,db}=await setup(),start=Date.parse('2090-10-15T19:00:00Z');
  const {data:{id}}=await call(LEO,'/api/planning','POST',{event:race()});
  await call(LEO,'/api/planning/publish','POST',{ids:[id],at:Date.now()+3600_000});
  assert.equal(await remindUnpublished(env,start-3600_000),0,'planned to go online: nothing to say');
  assert.equal((await call(LEO,'/api/planning/publish','POST',{ids:[id],at:null})).status,200);
  assert.equal(await remindUnpublished(env,start-25*3600_000),0);
  assert.equal(await remindUnpublished(env,start-3600_000),1);
  assert.equal(await remindUnpublished(env,start-3600_000),0);
  const told=db.prepare('SELECT user_id,kind FROM notifications').all();
  assert.deepEqual(told.map(item=>({...item})),[{user_id:LEO,kind:'planning_unpublished'}]);
  await purgeDrafts(env,start+31*86400_000);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_drafts').get().n,0);
});

test('an official race being prepared belongs to the platform managers', async () => {
  const {call,env,db}=await setup();
  env.ADMIN_DISCORD_IDS=MAX;
  const {data:{id},status}=await call(MAX,'/api/planning','POST',{event:race({name:'6h de Spa',format:'endurance',durationMinutes:360,circuit:'spa',categories:['Hypercar'],official:true})});
  assert.equal(status,201);
  assert.deepEqual((await call(MAX,'/api/planning')).data.drafts.map(item=>[item.official,item.mine]),[[true,true]]);
  assert.deepEqual((await call(LEO,'/api/planning')).data.drafts,[]);
  for(const at of ['now',Date.parse('2090-10-01T18:00:00Z'),null])assert.equal((await call(LEO,'/api/planning/publish','POST',{ids:[id],at})).status,409);
  assert.equal((await call(LEO,`/api/planning/${id}`,'PATCH',{version:1,event:race()})).status,404);
  assert.equal((await call(LEO,`/api/planning/${id}`,'DELETE',{version:1})).status,404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n,0);
  assert.equal((await call(MAX,'/api/planning/publish','POST',{ids:[id],at:'now'})).status,200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n,1);
});

test('an endurance with several starts and a stream are prepared the same way', async () => {
  const {call,names}=await setup();
  const endurance=await call(LEO,'/api/planning','POST',{event:{name:'6h de Spa',format:'endurance',durationMinutes:360,circuit:'spa',categories:['Hypercar'],departures:[{id:'x',date:'2090-10-15',time:'20:00'},{date:'2090-10-16',time:'15:00'}]}});
  assert.equal(endurance.status,201,JSON.stringify(endurance.data));
  const stream=await call(LEO,'/api/planning','POST',{event:{name:'Discussion',format:'solo',sim:'stream',details:{streamTime:'20:00',streamEnd:'22:00'},departures:[{date:'2090-10-14',time:'20:00'}]}});
  assert.equal(stream.status,201,JSON.stringify(stream.data));
  assert.deepEqual((await call(LEO,'/api/planning')).data.drafts.map(item=>item.event.departures.length),[1,2]);
  await call(LEO,'/api/planning/publish','POST',{ids:[endurance.data.id,stream.data.id],at:'now'});
  assert.deepEqual(await names(PILOT),['6h de Spa','Discussion']);
});
