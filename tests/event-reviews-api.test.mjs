import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import app from '../server/worker-with-migrations.mjs';
import {solicitEventReviews, purgeEventDiscussions, REVIEW_GRACE, REVIEW_WINDOW, REVIEW_REPLY_WINDOW, REVIEW_RETENTION} from '../server/event-reviews.mjs';

// « Avis et discussions » end to end through the Worker, with every kind of account: entered pilot, absent pilot,
// waiting list, member not entered, admin, a member of another community, on two community sites.
const DEV='https://commu-dev.endurance-manager.app', OTHER='https://commu-test.endurance-manager.app';
const C1='e0a1c0de-0000-4000-8000-000000000001', C2='c-test', G1='900000000000000001', G2='900000000000000091', ADMIN_ROLE='900000000000000002';
const MANAGER='100000000000000009', ADMIN='100000000000000001', ALICE='200000000000000001', BOB='200000000000000002', CHLOE='200000000000000003', DAN='200000000000000004', EVE='200000000000000005';
const MIGRATIONS=readdirSync(new URL('../migrations/',import.meta.url)).filter(name=>name.endsWith('.sql')).sort();
class D1 {
  constructor(){this.db=new DatabaseSync(':memory:');this.db.exec('PRAGMA foreign_keys=ON;');for(const file of MIGRATIONS)this.db.exec(readFileSync(new URL(`../migrations/${file}`,import.meta.url),'utf8'));}
  prepare(sql){const self=this;return {params:[],bind(...params){this.params=params;return this;},async first(){return self.db.prepare(sql).get(...this.params)||null;},async all(){return {results:self.db.prepare(sql).all(...this.params)};},async run(){const result=self.db.prepare(sql).run(...this.params);return {meta:{changes:Number(result.changes)}};}};}
  async batch(statements){this.db.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());this.db.exec('COMMIT');return results;}catch(error){this.db.exec('ROLLBACK');throw error;}}
}
const sha=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const realNow=Date.now;
function at(time){Date.now=()=>time;}
test.afterEach(()=>{Date.now=realNow;});

async function setup(T,extra={}){
  const DB=new D1(), db=DB.db, s=Math.floor(T/1000);
  const modules=JSON.stringify({eventReviews:true,eventReviewsSince:T-30*86400000,soloRaces:true});
  db.prepare('UPDATE communities SET discord_guild_id=?,modules=? WHERE id=?').run(G1,modules,C1);
  db.prepare('INSERT INTO communities(id,slug,name,short_name,discord_guild_id,modules,created_at) VALUES(?,?,?,?,?,?,0)').run(C2,'commu-test','Commu Test','TEST',G2,modules);
  const perm=db.prepare('INSERT OR REPLACE INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)');
  perm.run(C1,G1,'["access","endurance","solo_open"]');perm.run(C1,ADMIN_ROLE,'["access","endurance","admin"]');perm.run(C2,G2,'["access","endurance","solo_open"]');
  const tokens={};
  for(const [user,name,community,roles] of [[ADMIN,'Max',C1,[ADMIN_ROLE]],[ALICE,'Alice',C1,[]],[BOB,'Bob',C1,[]],[CHLOE,'Chloé',C1,[]],[DAN,'Dan',C1,[]],[EVE,'Eve',C2,[]],[MANAGER,'Nathan',C1,[]]]){
    db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(user,name);
    tokens[user]=user.repeat(4).slice(0,64);
    db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(await sha(tokens[user]),user,4102444800);
    db.prepare("INSERT INTO memberships(community_id,user_id,discord_roles,status,checked_at,created_at) VALUES(?,?,?,'member',?,?)").run(community,user,JSON.stringify(roles),4102444800,s);
  }
  const env={DB,APP_ORIGIN:DEV,BASE_DOMAIN:'endurance-manager.app',SITE_ENV:'development',COMMUNITY:'commu-dev',ADMIN_DISCORD_IDS:MANAGER,
    DISCORD_CLIENT_ID:'app-id',DISCORD_CLIENT_SECRET:'secret',ASSETS:{fetch:async()=>new Response('static')},...extra};
  async function call(site,user,path,method='GET',data){
    const headers={'CF-Connecting-IP':user||'anon',Cookie:user?`__Secure-em${env.SITE_ENV==='development'?'_dev':''}_session=${tokens[user]}`:''};
    if(method!=='GET'){headers.Origin=site;headers['Content-Type']='application/json';}
    const response=await app.fetch(new Request(site+path,{method,headers,body:method==='GET'?undefined:JSON.stringify(data||{})}),env,{waitUntil(){}});
    return {status:response.status,data:await response.json().catch(()=>null)};
  }
  return {DB,db,env,call};
}
// A finished race: start S, 60 minutes, in the given community (or official), with entries [user, community, departure].
function race(db,{id,community,starts,capacity=null,format='endurance',entries=[],absent=[]}){
  const departures=starts.map((startsAt,i)=>({id:`${id}-d${i}`,startsAt}));
  db.prepare(`INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,capacity,rounds,duration_minutes,community_id,details,sim)
    VALUES(?,?,'["GT3"]',?,1,?,0,1,'private','spa',0,?,'open',?,'[]',60,?,'{}','lmu')`).run(id,`Course ${id}`,JSON.stringify(departures),ADMIN,format,capacity,community);
  entries.forEach(([user,entryCommunity,departure=0],i)=>{
    const participant=`${id}-p-${user}`;
    db.prepare('INSERT OR IGNORE INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,0,?)').run(participant,user,user,user,entryCommunity);
    db.prepare(`INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
      VALUES(?,?,?,?,?,?,?,'GT3','BMW M4','[]',1,'whole',?,?,?)`).run(`${id}-r-${user}-${departure}`,id,`${id}-d${departure}`,user,user,user,user,i+1,participant,entryCommunity);
  });
  for(const [user,entryCommunity] of absent) db.prepare('INSERT INTO event_absences(event_id,user_id,community_id,created_at) VALUES(?,?,?,0)').run(id,user,entryCommunity);
  return {opens:Math.max(...starts)+60*60000+REVIEW_GRACE};
}

test('only confirmed, present pilots are asked and may vote; the others read without voting; another community sees nothing',async()=>{
  const T=Date.UTC(2026,10,20,20);
  const {db,env,call}=await setup(T);
  const {opens}=race(db,{id:'solo',community:C1,starts:[T],capacity:2,format:'solo',entries:[[ALICE,C1],[BOB,C1],[CHLOE,C1]],absent:[[BOB,C1]]});
  at(opens-1);
  assert.equal(await solicitEventReviews(env,opens-1),0,'not before the end + 30 min');
  assert.deepEqual((await call(DEV,ALICE,'/api/events/solo/review')).data,{available:false});
  at(opens);
  assert.equal(await solicitEventReviews(env,opens),1);
  assert.equal(await solicitEventReviews(env,opens+60000),0,'a second pass adds nothing');
  assert.deepEqual(db.prepare("SELECT user_id FROM notifications WHERE kind='event_review'").all().map(r=>r.user_id),[ALICE],'absent (Bob) and waiting (Chloé) are not asked');
  const view=user=>call(DEV,user,'/api/events/solo/review');
  const feed=(user,site=DEV,mode='recent')=>call(site,user,'/api/event-reviews/feed?mode='+mode);
  assert.equal((await feed(ALICE)).data.items[0].pending,true);
  assert.equal((await feed(ALICE)).data.items[0].comments,null);
  assert.equal((await feed(EVE,OTHER)).data.items.length,0);
  assert.equal((await view(ALICE)).data.canVote,true);
  for(const user of [BOB,CHLOE,DAN]){const {data}=await view(user);assert.equal(data.canVote,false);assert.equal(data.canReply,false);}
  assert.equal((await view(ADMIN)).data.canReply,true);
  for(const user of [BOB,CHLOE,DAN]) assert.equal((await call(DEV,user,'/api/events/solo/review','PUT',{rating:4,public:true})).status,403);
  assert.equal((await call(DEV,EVE,'/api/events/solo/review')).status,403,'not a member of this community');
  assert.equal((await call(OTHER,EVE,'/api/events/solo/review')).status,404,'a private race of another community does not exist there');
  // Alice: half stars, Unicode, then edits, then the community reads it with her nickname.
  assert.equal((await call(DEV,ALICE,'/api/events/solo/review','PUT',{rating:3.5,comment:'Très bien 🏁 <b>gras</b>',public:true})).status,200);
  assert.equal((await call(DEV,ALICE,'/api/events/solo/review','PUT',{rating:4.5,comment:'Très bien 🏁 <b>gras</b>',public:true})).status,200);
  const threads=(await call(DEV,DAN,'/api/events/solo/review/threads')).data;
  assert.equal(threads.reviews.length,1);assert.equal(threads.reviews[0].author,'Alice');assert.equal(threads.reviews[0].rating,4.5);
  assert.equal(threads.reviews[0].comment,'Très bien 🏁 <b>gras</b>','stored as text; the page escapes it');
  assert.equal((await call(DEV,DAN,'/api/events/solo/review/threads?mode=comments')).data.reviews.length,1);
  assert.equal((await call(DEV,DAN,'/api/events/solo/review/threads?mode=ratings')).data.reviews.length,0);
  const key=threads.reviews[0].key;
  db.prepare('UPDATE memberships SET discord_avatar=?,discord_role_color=? WHERE user_id=? AND community_id=?').run('a'.repeat(32),'#33aaee',ALICE,C1);
  const summary=(await feed(DAN)).data.items[0];
  assert.equal(summary.comments,1);assert.equal(summary.preview.author,'Alice');assert.equal(summary.average,null);
  assert.equal(summary.preview.avatarUrl,'https://cdn.discordapp.com/avatars/'+ALICE+'/'+ 'a'.repeat(32)+'.png?size=128');
  assert.equal(summary.preview.roleColor,'#33aaee');assert.equal(summary.preview.mine,false);
  assert.equal((await feed(ALICE)).data.items[0].preview.mine,true);
  assert.equal((await feed(ALICE,DEV,'mine')).data.items[0].id,'solo');
  assert.equal((await call(DEV,DAN,`/api/events/solo/review/${key}/replies`,'POST',{comment:'moi aussi'})).status,403,'not entered: reads only');
  at(opens+1000);
  assert.equal((await call(DEV,ADMIN,`/api/events/solo/review/${key}/replies`,'POST',{comment:'Merci !'})).status,200);
  db.prepare('UPDATE memberships SET discord_avatar=?,discord_role_color=? WHERE user_id=? AND community_id=?').run('b'.repeat(32),'#ff9900',ADMIN,C1);
  const latest=(await feed(DAN)).data.items[0].preview;
  assert.equal(latest.author,'Max');assert.equal(latest.roleColor,'#ff9900');assert.equal(latest.avatarUrl,'https://cdn.discordapp.com/avatars/'+ADMIN+'/'+ 'b'.repeat(32)+'.png?size=128');
  assert.equal((await call(DEV,ALICE,`/api/events/solo/review/${key}/replies`,'POST',{comment:'x',replyTo:['bad']})).status,400);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind='event_review_reply' AND user_id=?").get(ALICE).n,1);
  const heart='/api/events/solo/review/'+key+'/heart';
  const reply=(await call(DEV,DAN,'/api/events/solo/review/'+key+'/replies')).data.replies[0];
  const replyHeart='/api/events/solo/review/'+key+'/replies/'+reply.id+'/heart';
  const notifications=db.prepare('SELECT COUNT(*) n FROM notifications').get().n;
  assert.deepEqual((await call(DEV,DAN,heart,'PUT')).data,{heartCount:1,hearted:true});
  assert.deepEqual((await call(DEV,DAN,heart,'PUT')).data,{heartCount:1,hearted:true},'idempotent');
  assert.deepEqual((await call(DEV,BOB,heart,'GET')).data,{authors:['Dan'],more:false});
  assert.deepEqual((await call(DEV,DAN,heart,'DELETE')).data,{heartCount:0,hearted:false});
  assert.deepEqual((await call(DEV,BOB,heart,'PUT')).data,{heartCount:1,hearted:true});
  assert.deepEqual((await call(DEV,DAN,replyHeart,'PUT')).data,{heartCount:1,hearted:true});
  assert.equal((await call(DEV,DAN,'/api/events/solo/review/threads')).data.reviews[0].hearted,false);
  assert.equal((await call(DEV,DAN,'/api/events/solo/review/threads')).data.reviews[0].heartCount,1);
  assert.equal((await call(DEV,DAN,'/api/events/solo/review/'+key+'/replies')).data.replies[0].hearted,true);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM notifications').get().n,notifications);
  // Votes close after 7 days; replies close at 30 days, reading closes at 90 days, even before the purge.
  at(opens+REVIEW_WINDOW);
  assert.equal((await call(DEV,ALICE,'/api/events/solo/review','PUT',{rating:5,public:true})).status,403);
  assert.equal((await call(DEV,BOB,'/api/events/solo/review/threads')).status,200);
  at(opens+REVIEW_REPLY_WINDOW);
  assert.equal((await view(ALICE)).data.canReply,false);
  assert.equal((await view(ALICE)).data.replyClosed,true);
  assert.equal((await call(DEV,DAN,heart,'PUT')).status,403);
  assert.equal((await call(DEV,DAN,replyHeart,'GET')).status,200);
  assert.equal((await feed(DAN)).data.items[0].replyClosed,true);
  assert.equal((await feed(DAN)).data.items[0].comments,2);
  assert.equal((await call(DEV,DAN,'/api/events/solo/review/threads')).status,200);
  assert.equal((await call(DEV,ADMIN,`/api/events/solo/review/${key}/replies`,'POST',{comment:'Trop tard'})).status,403);
  assert.equal(await purgeEventDiscussions(env,opens+REVIEW_REPLY_WINDOW),0);
  at(opens+REVIEW_RETENTION);
  assert.equal((await call(DEV,DAN,'/api/events/solo/review/threads')).status,403);
  assert.equal((await call(DEV,ADMIN,`/api/events/solo/review/${key}/replies`)).status,403);
  assert.deepEqual((await call(DEV,ADMIN,'/api/event-reviews/admin?event=solo')).data.reviews,[]);
  assert.equal(await purgeEventDiscussions(env,opens+REVIEW_RETENTION),1);
  for(const table of ['event_reviews','event_review_eligible','event_review_replies','event_review_hearts','event_review_reply_hearts']) assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0,table);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind LIKE 'event_review%'").get().n,0);
  const archived=(await feed(ADMIN,DEV,'archived')).data.items[0];
  assert.equal(archived.preview,null);assert.equal(archived.comments,null);assert.equal(archived.average,4.5);
  const listed=(await call(DEV,ADMIN,'/api/event-reviews/admin')).data.events[0];
  assert.deepEqual([listed.count,listed.average],[1,4.5],'the aggregate stays, without identities');
});

test('an official race with several starts: each community has its own reviews and keys',async()=>{
  const T=Date.UTC(2026,10,20,12);
  const {db,env,call}=await setup(T);
  const {opens}=race(db,{id:'official1',community:'official',starts:[T,T+3*3600000],entries:[[ALICE,C1,0],[EVE,C2,1]]});
  at(opens);
  assert.equal(await solicitEventReviews(env,opens),2,'one session per community');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind='event_review'").get().n,2);
  assert.equal((await call(DEV,ALICE,'/api/events/official1/review','PUT',{rating:2,comment:'Alice',public:true})).status,200);
  assert.equal((await call(OTHER,EVE,'/api/events/official1/review','PUT',{rating:5,comment:'Eve',public:true})).status,200);
  const dev=(await call(DEV,DAN,'/api/events/official1/review/threads')).data.reviews;
  assert.deepEqual(dev.map(r=>r.author),['Alice']);
  const eveKey=db.prepare('SELECT review_key FROM event_reviews WHERE user_id=?').get(EVE).review_key;
  assert.equal((await call(DEV,ADMIN,`/api/events/official1/review/${eveKey}/heart`,'PUT')).status,404);
  assert.equal((await call(DEV,ADMIN,`/api/events/official1/review/${eveKey}/replies`)).status,404,'a key of another community is unknown here');
  assert.equal((await call(DEV,ADMIN,`/api/events/official1/review/${eveKey}/comment`,'DELETE')).status,404,'an admin moderates only his community');
  assert.equal(db.prepare('SELECT comment FROM event_reviews WHERE user_id=?').get(EVE).comment,'Eve');
  assert.equal((await call(OTHER,EVE,'/api/events/official1/review','DELETE')).status,200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_reviews').get().n,1);
});

test('races that cannot open never hold back the next ones, and a late purge catches up in bounded passes',async()=>{
  const T=Date.UTC(2026,10,20,12);
  const {db,env}=await setup(T);
  // A pending start dated after the real one: SQL keeps the race, the review window is already over.
  for(let i=0;i<6;i++){
    const departures=[{id:'real',startsAt:T-8*86400000},{id:'tbd',tbd:true,startsAt:T-86400000+i}];
    db.prepare(`INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,rounds,duration_minutes,community_id,details,sim)
      VALUES(?,?,'["GT3"]',?,1,?,0,1,'private','spa',0,'endurance','open','[]',60,?,'{}','lmu')`).run(`stuck${i}`,`Stuck ${i}`,JSON.stringify(departures),ADMIN,C1);
    db.prepare('INSERT OR IGNORE INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,0,?)').run(`good-p-${ALICE}`,'Alice',ALICE,ALICE,C1);
    db.prepare(`INSERT INTO registrations(id,event_id,departure_id,user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id) VALUES(?,?,'real',?,'a','a','GT3','x','[]',1,'whole',0,?,?)`).run(`rs${i}`,`stuck${i}`,ALICE,`good-p-${ALICE}`,C1);
  }
  race(db,{id:'good',community:C1,starts:[T-12*3600000],entries:[[ALICE,C1]]});
  assert.equal(await solicitEventReviews(env,T),1);
  assert.ok(db.prepare("SELECT 1 FROM event_review_sessions WHERE event_id='good'").get());
  // Twelve sessions past 90 days: five per pass, the oldest first, never more.
  for(let i=0;i<12;i++){
    db.prepare(`INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,rounds,community_id,details) VALUES(?,?,'[]','[]',1,?,0,1,'private','spa',0,'endurance','open','[]',?,'{}')`).run(`old${i}`,`Old ${i}`,ADMIN,C1);
    db.prepare('INSERT INTO event_review_sessions(event_id,community_id,opens_at,closes_at) VALUES(?,?,?,?)').run(`old${i}`,C1,T-REVIEW_RETENTION-(12-i)*1000,0);
  }
  assert.deepEqual([await purgeEventDiscussions(env,T),await purgeEventDiscussions(env,T),await purgeEventDiscussions(env,T),await purgeEventDiscussions(env,T)],[5,5,2,0]);
});

test('dev only: a platform manager runs the two review passes by hand; production and other members cannot',async()=>{
  const T=Date.UTC(2026,10,20,12);
  const {db,call}=await setup(T);
  const {opens}=race(db,{id:'manual',community:C1,starts:[T],entries:[[ALICE,C1]]});
  at(opens);
  assert.equal((await call(DEV,ADMIN,'/api/event-reviews/dev-run','POST')).status,403,'a community admin is not a platform manager');
  assert.equal((await call(DEV,MANAGER,'/api/event-reviews/dev-run','GET')).status,405);
  assert.deepEqual((await call(DEV,MANAGER,'/api/event-reviews/dev-run','POST')).data,{opened:1,archived:0});
  assert.equal((await call(DEV,MANAGER,'/api/event-reviews/admin')).data.devRun,true);
  const prod=await setup(T,{SITE_ENV:'production'});
  assert.equal((await prod.call(DEV,MANAGER,'/api/event-reviews/dev-run','POST')).status,404);
  assert.equal((await prod.call(DEV,MANAGER,'/api/event-reviews/admin')).data.devRun,false);
});
