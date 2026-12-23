import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {feedbackTiming, saveFeedbackRating, addFeedbackMessage} from '../server/event-feedback-store.ts';
import {REVIEW_WINDOW, REVIEW_RETENTION} from '../server/review-rules.ts';

const sql = name => readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8');
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE events(id TEXT PRIMARY KEY);
 CREATE TABLE communities(id TEXT PRIMARY KEY);
 CREATE TABLE users(id TEXT PRIMARY KEY);
 INSERT INTO events VALUES('race'),('other');
 INSERT INTO communities VALUES('a'),('b');
 INSERT INTO users VALUES('pilot'),('fan');
 `);
  for (const name of [
    '0107_event_reviews.sql',
    '0108_event_review_half_stars.sql',
    '0109_event_review_discussions.sql',
    '0116_event_review_reactions.sql',
    '0117_event_stream_reviews.sql'
  ])
    db.exec(sql(name));
  db.exec(`INSERT INTO event_review_sessions(event_id,community_id,opens_at,closes_at) VALUES('race','a',100,200);
 INSERT INTO event_review_eligible VALUES('race','a','pilot');
 INSERT INTO event_reviews(event_id,community_id,user_id,rating,comment,created_at,updated_at,public,review_key) VALUES('race','a','pilot',4,'Course',100,110,1,'same');
 INSERT INTO event_stream_reviews(event_id,community_id,user_id,rating,comment,review_key,opens_at,created_at,updated_at) VALUES('race','a','pilot',4.5,'Stream','same',100,120,130);
 INSERT INTO event_stream_reviews(event_id,community_id,user_id,rating,comment,review_key,opens_at,created_at,updated_at) VALUES('race','b','fan',3,'Other community','other',100,120,130);
 INSERT INTO event_review_replies VALUES('reply','same','fan','Fan','Reply',140,140);
 INSERT INTO event_review_hearts VALUES('same','fan');
 INSERT INTO event_review_reply_hearts VALUES('reply','pilot');`);
  db.exec(sql('0122_unified_event_feedback.sql'));
  const env: any = {
    DB: {
      prepare(q) {
        return {
          bind(...params) {
            return {
              async first() {
                return db.prepare(q).get(...params) || null;
              },
              async run() {
                return db.prepare(q).run(...params);
              }
            };
          }
        };
      }
    }
  };
  return {db, env};
}

test('migration keeps both comments and reactions but counts only the most recent rating per community member', () => {
  const {db} = fixture();
  assert.equal(db.prepare("SELECT rating FROM event_feedback_ratings WHERE community_id='a'").get().rating, 4.5);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM event_feedback_ratings').get().n, 2);
  assert.deepEqual(
    db
      .prepare("SELECT id FROM event_feedback_messages WHERE community_id='a' ORDER BY id")
      .all()
      .map(r => r.id),
    ['course:same', 'reply:reply', 'stream:same']
  );
  assert.equal(db.prepare("SELECT parent_id FROM event_feedback_messages WHERE id='reply:reply'").get().parent_id, 'course:same');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM event_feedback_hearts').get().n, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM event_reviews').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM event_stream_reviews').get().n, 2);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  db.close();
});

test('rating and multiple comments are independent, scoped by event and community', async () => {
  const {db, env} = fixture(),
    scope = {eventId: 'race', communityId: 'a'};
  await addFeedbackMessage(env, scope, {id: 'new1', userId: 'fan', input: {comment: 'First'}}, 200);
  await addFeedbackMessage(env, scope, {id: 'new2', userId: 'fan', input: {comment: 'Second'}}, 201);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM event_feedback_ratings WHERE community_id='a' AND user_id='fan'").get().n, 0);
  await saveFeedbackRating(env, scope, 'fan', {rating: 3.5}, 202);
  await saveFeedbackRating(env, scope, 'fan', {rating: 5}, 203);
  assert.equal(db.prepare("SELECT rating FROM event_feedback_ratings WHERE community_id='a' AND user_id='fan'").get().rating, 5);
  db.prepare("DELETE FROM event_feedback_ratings WHERE event_id='race' AND community_id='a' AND user_id='fan'").run();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM event_feedback_messages WHERE id IN ('new1','new2')").get().n, 2);
  await assert.rejects(() =>
    addFeedbackMessage(env, scope, {id: 'bad', userId: 'fan', parentId: 'stream:other', input: {comment: 'cross community'}}, 204)
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM event_feedback_messages WHERE id='bad'").get().n, 0);
  db.close();
});

test('opens at the first dated start without changing the end-based rating and retention deadlines', () => {
  const first = 1000000,
    last = first + 3600000;
  const event = {departures: JSON.stringify([{startsAt: last}, {startsAt: 1, tbd: true}, {startsAt: first}]), duration_minutes: 60};
  const timing = feedbackTiming(event);
  assert.equal(timing.opensAt, first);
  const end = last + 3600000 + 30 * 60000;
  assert.equal(timing.ratingEndsAt, end + REVIEW_WINDOW);
  assert.equal(timing.discussionEndsAt, end + REVIEW_RETENTION);
  assert.equal(feedbackTiming({departures: '[{"tbd":true,"startsAt":1}]'}), null);
  assert.equal(
    feedbackTiming({sim: 'stream', departures: [{startsAt: first}], details: {streamTime: '10:00', streamEnd: '12:00'}}).opensAt,
    first
  );
});
