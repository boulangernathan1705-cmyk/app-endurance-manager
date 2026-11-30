import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {timeAttackApi,timeAttackAvailable} from '../server/time-attack.mjs';

const at=Date.parse('2026-12-01T00:01:00+01:00'),month='2026-12',next='2027-01';
const manager={user:{id:'m',name:'Manager'},permissions:new Set(['access','time_attack'])};
const pilot={user:{id:'p',name:'Pilot'},permissions:new Set(['access'])};
const a={id:'a',slug:'tdz',modules:{soloRaces:true}},b={id:'b',slug:'test',modules:{soloRaces:true}};
const setup=()=>{
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(`PRAGMA foreign_keys=ON;CREATE TABLE communities(id TEXT PRIMARY KEY);CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT);CREATE TABLE memberships(user_id TEXT,community_id TEXT,status TEXT,nickname TEXT);INSERT INTO communities VALUES('a'),('b');INSERT INTO users VALUES('m','Manager'),('p','Pilot');INSERT INTO memberships VALUES('p','a','member','Pseudo TDZ');`);
 sqlite.exec(readFileSync(new URL('../migrations/0110_time_attack.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){return {bind(...args){return {async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};}};}};
 const call=async(actor,community,route,method='GET',input,now=at)=>{
   const path='/api/time-attack'+route;
   try{const response=await timeAttackApi(path.split('?')[0],method,new Request('https://tdz.example'+path,{method,headers:{'Content-Type':'application/json'},body:input?JSON.stringify(input):undefined}),{DB,SITE_ENV:'development'},actor,community,now);return {status:response.status,data:await response.json()};}
   catch(e){return {status:e.status,message:e.message};}
 };
 return {call,sqlite};
};
const combo=(m=month)=>({month:m,sim:'ams2',car:'Ultima',circuit:'Cadwell Park',dlc:false,description:''});
test('real Time Attack: scope, permissions, future publication and archives',async()=>{
 const {call}=setup();
 assert.equal(timeAttackAvailable({},a),true);
 assert.equal(timeAttackAvailable({},b),false);
 assert.equal((await call(pilot,a,'')).data.current,null);
 assert.equal((await call(pilot,a,'/combo','PUT',combo())).status,403);
 assert.equal((await call(manager,a,'/combo','PUT',combo(next))).status,200);
 assert.equal((await call(pilot,a,'')).data.upcoming.length,0);
 assert.equal((await call(manager,a,'')).data.upcoming.length,1);
 assert.equal((await call(pilot,b,'')).data.current,null);
 assert.equal((await call(manager,a,'/combo','PUT',combo())).status,200);
 let response=await call(pilot,a,'');
 assert.equal(response.data.entries.length,0);
 assert.equal(response.data.current.circuit,'Cadwell Park');
 assert.equal((await call(pilot,a,'/lap','POST',{month,version:999,ms:80100})).status,409);
 assert.equal((await call(pilot,a,'/lap','POST',{month,version:1,ms:80100})).status,200);
 assert.equal((await call(pilot,a,'/lap','POST',{month,version:1,ms:90000})).data.entries[0].ms,80100);
 response=await call(pilot,a,'/lap','POST',{month,version:1,ms:79000});
 assert.deepEqual(response.data.entries,[{id:'self',name:'Pseudo TDZ',ms:79000}]);
 assert.equal((await call(manager,a,'/combo','PUT',{...combo(),car:'Different'})).status,409);
 assert.equal((await call(manager,a,'/combo','PUT',{...combo(),description:'Bonjour'})).status,200);
 assert.equal((await call(pilot,a,'/lap','POST',{month,version:1,ms:78000})).status,409);
 assert.equal((await call(pilot,b,'/lap','POST',{month,version:2,ms:78000})).status,409);
 const january=Date.parse('2027-01-01T00:00:00+01:00');
 assert.equal((await call(pilot,a,'','GET',undefined,january)).data.current.month,next);
 response=await call(pilot,a,'?month='+month,'GET',undefined,january);
 assert.equal(response.data.entries[0].ms,79000);
 assert.notEqual(response.data.entries[0].id,'self');
 assert.equal((await call(pilot,a,'/lap','POST',{month,version:2,ms:78000},january)).status,400);
 assert.equal((await call(manager,a,'/combo','PUT',combo(),january)).status,400);
});
