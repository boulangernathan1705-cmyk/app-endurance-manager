import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';

// Cloudflare D1 counts every row read (5 million a day on the free plan). The searches repeated all day by the bot
// and the bell must stay on the small indexes of migration 0129, never on the whole history.
const migrations = new URL('../migrations/', import.meta.url);
const db = new DatabaseSync(':memory:');
for (const file of readdirSync(migrations)
  .filter(name => name.endsWith('.sql'))
  .sort())
  db.exec(readFileSync(new URL(file, migrations), 'utf8'));
const source = (name: string) => readFileSync(new URL(`../server/${name}`, import.meta.url), 'utf8');
const plan = (sql: string) =>
  db
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...Array(sql.split('?').length - 1).fill('0'))
    .map(row => row.detail)
    .join('\n');

test('the weekly turn only looks at the week messages still open', () => {
  const due = source('discord-weekly.ts').match(/"(EXISTS \(SELECT 1 FROM discord_recap_publications p [^"]+)"/)![1];
  assert.match(plan(`SELECT community_id FROM community_recap_settings WHERE ${due}`), /discord_open_weeks_by_community/);
});

test('the threads to fill only come from the threads still open', () => {
  const sql = source('recap-discord.ts').match(
    /`(SELECT p\.community_id,p\.event_id,p\.channel_id[^`]+ORDER BY p\.members_checked_at)`/
  )![1];
  const steps = plan(sql);
  assert.match(steps, /discord_open_threads/);
  assert.doesNotMatch(steps, /SCAN p/);
});

test('the bell counts the unread notifications only', () => {
  const visible = source('notifications.ts').match(/const VISIBLE =\s+"([^"]+)"/)![1];
  assert.match(plan(`SELECT COUNT(DISTINCT id) AS n FROM notifications WHERE ${visible} AND read_at IS NULL`), /notifications_unread/);
});

test('the reminders read the coming races once, whatever the number of communities', () => {
  const sql = source('race-bell-reminders.ts').match(/`(SELECT k\.value AS community_id[^`]+)LIMIT/)![1];
  assert.match(plan(sql), /^SEARCH e USING INDEX events_last_start_clock/);
});

test('the agenda lookup finds a pilot’s entries through participants_user_id', () => {
  const sql = source('agenda.ts').match(/`(SELECT e\.id,e\.name,e\.sim[\s\S]+?LIMIT 500)`/)![1];
  const steps = plan(sql);
  assert.match(steps, /participants_user_id/);
  assert.doesNotMatch(steps, /SCAN p\b/);
});

test('the alert dispatcher finds active channels through alert_channels_site', () => {
  const sql = source('alerts.ts').match(/`(INSERT OR IGNORE INTO alert_sent[\s\S]+?LIMIT \$\{PER_RUN\}) RETURNING/i)![1];
  const select = sql
    .replace(/^INSERT OR IGNORE INTO alert_sent\([^)]+\)\s*/i, '')
    .replace(/\$\{FRESH\}/g, '3600')
    .replace(/\$\{isDevelopment\(env\)\s*\?\s*"[^"]*"\s*:\s*''\}/g, '')
    .replace(/\$\{PER_RUN\}/g, '20')
    .replace(/\?1/g, '10000')
    .replace(/\?2/g, "'https://site.example'");
  const steps = plan(select);
  assert.match(steps, /alert_channels_site/);
  assert.doesNotMatch(steps, /SCAN a\b/);
});

test('stream crew lookups use registrations_community_user instead of scanning the whole community', () => {
  const sql = source('stream-crew.ts')
    .match(/`(SELECT r\.user_id,e\.id AS event_id[\s\S]+?ORDER BY r\.created_at,r\.id,c\.id)`/)![1]
    .replace(/\$\{sim === 'iracing' \? "[^"]+" : "[^"]+"\}/, "e.circuit NOT LIKE 'iracing-%'");
  const steps = plan(sql);
  assert.match(steps, /registrations_community_user/);
  assert.doesNotMatch(steps, /SCAN r\b/);
  assert.doesNotMatch(steps, /USING INDEX registrations_community\b/);
});
