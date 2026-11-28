import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {readStreamPreference,streamPreferenceStatement} from '../server/event-stream-preferences.mjs';
import {eventStreamUrl} from '../shared/stream.mjs';

test('stream preferences are persistent, private per organiser and community, and explicitly updated',async()=>{
  const db=new DatabaseSync(':memory:');
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE communities(id TEXT PRIMARY KEY); INSERT INTO users VALUES('a'),('b'); INSERT INTO communities VALUES('tdz'),('other');");
    db.exec(readFileSync(new URL('../migrations/0110_event_stream_preferences.sql',import.meta.url),'utf8'));
    const env={DB:{prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args),run:async()=>db.prepare(sql).run(...args)}}}}}};
    const data={format:'solo',sim:'lmu',details:{type:'OPEN',streamTime:'20:00',streamUrl:'https://www.twitch.tv/chaine_a',streamerName:'A'}};
    assert.equal(await readStreamPreference(env,'tdz','a'),null);
    assert.equal(streamPreferenceStatement(env,'tdz','a',{},data),null);
    await streamPreferenceStatement(env,'tdz','a',{rememberStream:true},data).run();
    assert.deepEqual(await readStreamPreference(env,'tdz','a'),{streamUrl:data.details.streamUrl,streamerName:'A'});
    assert.equal(await readStreamPreference(env,'tdz','b'),null);
    assert.equal(await readStreamPreference(env,'other','a'),null);
    const updated={...data,details:{...data.details,streamUrl:'https://www.twitch.tv/chaine_b',streamerName:'B'}};
    assert.equal(streamPreferenceStatement(env,'tdz','a',{rememberStream:false},updated),null);
    await streamPreferenceStatement(env,'tdz','a',{rememberStream:true},updated).run();
    assert.equal((await readStreamPreference(env,'tdz','a')).streamerName,'B');
    assert.equal(streamPreferenceStatement(env,'tdz','a',{rememberStream:true},{...data,details:{...data.details,streamTime:''}}),null);
    db.exec("DELETE FROM users WHERE id='a'");
    assert.equal(await readStreamPreference(env,'tdz','a'),null);
  } finally {db.close();}
});
test('event channel has priority, legacy events use community channel, explicit empty disables fallback',()=>{
  const fallback='https://www.twitch.tv/community';
  assert.equal(eventStreamUrl({},fallback),fallback);
  assert.equal(eventStreamUrl({streamUrl:'https://www.twitch.tv/organisateur'},fallback),'https://www.twitch.tv/organisateur');
  assert.equal(eventStreamUrl({streamUrl:''},fallback),'');
});
