import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {
  matchLmuCircuit,
  matchLmuCategories,
  parseDiscordWeeklyMessage,
  parseSpecialEventsArticle,
  parseChampionshipSeason,
  parsePastedLmuText
} from '../server/lmu-parsers.ts';
import {
  saveLmuConfig,
  syncLmuEvents,
  importPastedLmu,
  lmuSupervision,
  getLmuWeeklySolo,
  hasLmuWeeklySolo,
  resolveLmuConflict,
  LMU_IMPORT_AUTHOR,
  lmuAutoSyncDue
} from '../server/lmu-sync.ts';
import {dailyInterval} from '../shared/lmu-schedule.ts';
import {lmuSoloAvailable} from '../server/dev-environment.ts';
import {mainNavigation} from '../front/main-navigation.ts';
import {mergeCommunityRaces} from '../server/lmu-community-merge.ts';
import {officialMatch, makeOfficial} from '../server/official-match.ts';

const MIGRATIONS = readdirSync(new URL('../migrations/', import.meta.url))
  .filter(n => n.endsWith('.sql'))
  .sort();
const NOW = Date.parse('2026-12-16T10:00:00Z');

class D1 {
  db: any;
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys=ON;');
    for (const file of MIGRATIONS) {
      this.db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
    }
  }
  prepare(sql) {
    const self = this;
    return {
      params: [],
      bind(...params) {
        this.params = params;
        return this;
      },
      async first() {
        return self.db.prepare(sql).get(...this.params) || null;
      },
      async all() {
        return {results: self.db.prepare(sql).all(...this.params)};
      },
      async run() {
        const result = self.db.prepare(sql).run(...this.params);
        return {meta: {changes: Number(result.changes)}};
      }
    };
  }
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const results = [];
      for (const s of statements) results.push(await s.run());
      this.db.exec('COMMIT');
      return results;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

const DISCORD_DEC_15 = `Daily Race Schedule from: 15th December 2026

**Beginner [Bronze SR]**
starts every 12min, 20 car splits, high assists allowed, tyre warmers enabled, tyres: 8
__LMGT3 Fixed__: Spa (WEC), LMGT3 Class, fixed setup, 20m races
__LMP3 Fixed__: Fuji (WEC), LMP3 Class, fixed setup, 20m races
__LMGTE Fixed__: Le Mans (WEC), LMGTE Am Class, fixed setup, 20m races
__Logitech McLaren G Challenge - Q5__: Monza (WEC), McLaren 720S LMGT3, fixed setup, 15m races

**Intermediate [Silver SR]**
starts every 20min, 30m races, low assists allowed, no tyre warmers, tyres: 10
__Garage 56 Sprint__: Road Atlanta (RC), Garage 56 NASCAR, 54 car splits, open setup
__Prototype Classic__: Interlagos (WEC), LMP2 (WEC) & LMGTE Am Classes, 38 car splits, open setup
__ELMS Sprint Trophy__: Barcelona (ELMS), LMP2 (ELMS) LMP3 & LMGT3 Classes, 44 car splits, open setup

**Advanced [Gold SR]**
starts every 30min, no assists allowed, no tyre warmers, tyres: 10
__Hypersprint Series__: Monza (WEC), Hypercar Class, 30m races, 38 car splits, open setup
__One Stint Sprint__: Sebring (WEC), Hypercar & Garage 56 NASCAR Classes, 40m races, 38 car splits, open setup
starts every 45min
__ELMS Super 60__: Indianapolis (RC), LMP2 (ELMS) (70L fuel tank) LMP3 (70L fuel tank) & LMGT3 (75% VE/NRG) Classes, 60m races, 62 car splits, open setup
__WEC-Xperience__: Watkins Glen (GP), Hypercar LMP2 (WEC) & LMGT3 classes, 70% VE/NRG, 60m races, 54 car splits, open setup

**Special Events (Team)**
__6 Hours of Watkins Glen [Player SR B2, Lineup Open Entry]__: Watkins Glen (GP), Hypercar LMP2 (WEC) & LMGT3 Classes, 54 car splits, 360m races, open setup, no tyre warmers, tyres: 20
UTC Days & Times: Fri, Sat, Sun @ 0300 0900 1300 1700 2200
Qualifying start time in-game: 4pm, temp 25c, clear skies
Race start time in-game: 1210pm, temp low: 26c | temp high: 29c, mostly clear skies throughout`;

const DISCORD_DEC_22 = `Daily Race Schedule from: 22nd December 2026

**Beginner [Bronze SR]**
starts every 12min, 20 car splits, high assists allowed, tyre warmers enabled, tyres: 8
__LMGT3 Fixed__: Portimão (WEC), LMGT3 Class, fixed setup, 20m races

**Weekly Races (Solo)**
__WEC Weekly [SR S2]__: Monza (CG), Hypercar & Garage 56 NASCAR Classes, 38 car splits, 90m races, open setup, no tyre warmers, tyres: 10
UTC Days & Times: Wed, Fri, Sun @ every 2h from 0100 UTC
__NASCAR NO LIMITS [SR S2]__: Qatar (Short), Garage 56 NASCAR, 38 car splits, 25m races, open setup, no tyre warmers, tyres: 10, !!track limits disabled!!
UTC Days & Times: Thu, Sat, Mon @ every hour`;

const SEASON_14_FORUM = `
Online Championships Season 14 starts: 15th Dec 2026 1400 UTC, ends: 9th February 2027

Golden Hour GTs
Car Class: LMGT3
Setups: Open
Entry Requirement: Bronze 2 SR
Session Lengths: 3min Practice, 12min Private Quali, 60min Races
Attempts: 3
Fuel Use & Tyre Wear Scalers: 70% VE LIMIT, 1x scalars (default)
Tyres Available (q+r): 8
Track Limits: Strict (5pts)
Sessions start (UTC): Tuesday, Saturday: 1500, 1700, 1900, 2100 | Wednesday, Sunday (next day UTC): 0100, 0400, 0600, 0900, 1100
Week 1: Watkins Glen (GP) | Week 2: Silverstone (ELMS) | Week 3: Monza (WEC) | Week 4: Barcelona (ELMS) | Week 5: Laguna Seca (RC) | Week 6: Interlagos (WEC) | Week 7: Indianapolis (RC) | Week 8: Sebring (WEC)

2.4h Series
Car Class: Hypercar & WEC LMP2 & LMGT3
Setups: Open
Entry Requirement: Gold 2 SR
Session Lengths: 3min Practice, 12min Private Quali, 144min Races
Attempts: 2
Fuel Use & Tyre Wear Scalers: 1x (default)
Tyres Available (q+r): 10
Track Limits: Strict (8pts)
Sessions start (UTC): Friday & Sunday: 1500, 1700, 1900, 2100 | Saturday & Monday (next day UTC): 0100, 0400, 0600, 0900, 1100
Week 1: Bahrain (WEC) | Week 2: Barcelona (ELMS) | Week 3: Watkins Glen (GP) | Week 4: Qatar (WEC) | Week 5: Le Mans (WEC) | Week 6: Indianapolis (RC) | Week 7: Imola (ELMS) | Week 8: Silverstone (ELMS)

TEAM CHAMPIONSHIP: ELMS US Tour
Car Class: ELMS LMP2 & LMP3 & LMGT3
Setups: Open
Entry Requirement: Lineup Bronze 2 SR; player B2 SR, no Rookie or Warning badges
Session Lengths: 5min Practice, 15min Private Quali, Race lengths listed below
Split Size: Max supported at layout
Attempts: 2
Fuel Use & Tyre Wear Scalers: 1x (default)
Tyres Available (q+r): 4h race: 10, 6h race: 16, 8h race: 20
Track Limits: Strict (8pts)
Drop Rounds: 1
Sessions start (UTC): Saturday: 0100, 1200, 1800 UTC
Week 1: off | Week 2: 4 Hours of Road Atlanta (RC) | Week 3: off | Week 4: 8 Hours of Daytona (RC) | Week 5: off | Week 6: 6 Hours of Watkins Glen (GP) | Week 7: off | Week 8: 6 Hours of Indianapolis (RC)
`;

const SPECIAL_CALENDAR_HTML = `<article>
<h1>UPDATED – Special Events Calendar Q3/4 2026</h1>
<p>w/c 15/12 – 6 Hours Watkins Glen – Hypercar, WEC LMP2, LMGT3</p>
<p>w/c 29/12 – 4 Hours TBA – Hypercar, LMGT3</p>
</article>`;

test('circuit and category matchers handle LMU layouts and Garage 56 Innovative class', () => {
  assert.equal(matchLmuCircuit('Watkins Glen (GP)'), 'watkins-glen');
  assert.equal(matchLmuCircuit('Watkins Glen (Short)'), 'watkins-glen-short');
  assert.equal(matchLmuCircuit('Monza (CG)'), 'monza-curva-grande');
  assert.equal(matchLmuCircuit('Spa-Francorchamps (Endurance)'), 'spa-endurance');
  assert.equal(matchLmuCircuit('Paul Ricard (1a)'), 'paul-ricard-1a');
  assert.equal(matchLmuCircuit('BahrainWEC'), 'bahrain');
  assert.equal(matchLmuCircuit('Road Atlanta (RC)'), 'road-atlanta');
  assert.equal(matchLmuCircuit('TBA'), '');
  assert.deepEqual(matchLmuCategories('Hypercar LMP2 (WEC) & LMGT3 Classes'), ['Hypercar', 'LMP2 WEC', 'GT3']);
  assert.deepEqual(matchLmuCategories('ELMS LMP2 & LMP3 & LMGT3'), ['LMP2 ELMS', 'LMP3', 'GT3']);
  assert.deepEqual(matchLmuCategories('Hypercar & Garage 56 NASCAR Classes'), ['Hypercar', 'Innovative']);
  // « New Years Multiclass Madness », week of 29/12/2026.
  assert.deepEqual(matchLmuCategories('Le Mans (Mulsanne), All Classes, 62 car splits, 90m races'), [
    'Hypercar',
    'LMP2 ELMS',
    'LMP2 WEC',
    'LMP3',
    'GT3',
    'GTE',
    'Innovative'
  ]);
});

test('Discord weekly parser separates Team Special Events from Daily and Weekly Solo races', () => {
  const dec15 = parseDiscordWeeklyMessage(DISCORD_DEC_15, {publishedAt: NOW, messageId: 'm15'});
  assert.equal(dec15.weekStart, '2026-12-15');
  assert.equal(dec15.weeklySolo.daily.bronze.races.length, 4);
  assert.equal(dec15.weeklySolo.daily.silver.races.length, 3);
  assert.equal(dec15.weeklySolo.daily.gold.races.length, 4);
  assert.equal(dec15.weeklySolo.weekly.length, 0);
  // « starts every 12min » is shared by the races of the block (RaceControl: each bronze race every 48 min), and it is
  // not the race length: the silver races last 30 min.
  const {bronze, silver, gold} = dec15.weeklySolo.daily;
  const intervals = (group: any) => group.races.map((race: any) => dailyInterval(race, group));
  assert.deepEqual(intervals(bronze), [48, 48, 48, 48]);
  assert.deepEqual(intervals(silver), [60, 60, 60]);
  assert.deepEqual(intervals(gold), [60, 60, 90, 90]);
  assert.deepEqual(
    silver.races.map((race: any) => race.durationMinutes),
    [30, 30, 30]
  );
  assert.deepEqual(
    gold.races.map((race: any) => race.durationMinutes),
    [30, 40, 60, 60]
  );
  assert.equal(dailyInterval({}, {cadence: 'Toutes les 30min / 45min', races: [{}, {}]}), 0);
  assert.equal(dec15.teamEvents.length, 1);

  const glen = dec15.teamEvents[0];
  assert.equal(glen.input.name, '6 Hours of Watkins Glen');
  assert.equal(glen.input.circuit, 'watkins-glen');
  assert.equal(glen.input.durationMinutes, 360);
  assert.deepEqual(glen.input.categories, ['Hypercar', 'LMP2 WEC', 'GT3']);
  assert.equal(glen.input.departures.length, 15);
  assert.equal(glen.input.schedulePending, false);
  assert.equal(glen.input.details.grid, 54);
  assert.equal(glen.input.details.tyres, 20);
  assert.equal(glen.input.details.fairShare, true);
  assert.equal(glen.input.details.trackLimits, 'normal');
  assert.deepEqual(glen.input.details.weatherSlots, ['clear', 'clear', 'clear', 'clear', 'clear']);
  assert.match(glen.input.details.weatherNote, /26–29 °C/);

  const dec22 = parseDiscordWeeklyMessage(DISCORD_DEC_22, {publishedAt: NOW, messageId: 'm22'});
  assert.equal(dec22.weekStart, '2026-12-22');
  assert.equal(dec22.teamEvents.length, 0);
  assert.equal(dec22.weeklySolo.weekly.length, 2);
  assert.equal(dec22.weeklySolo.weekly[0].name, 'WEC Weekly');
  assert.equal(dec22.weeklySolo.weekly[0].durationMinutes, 90);
});

test('Season Championship parser extracts Team Championship rounds and keeps Solo Championships separate', () => {
  const season = parseChampionshipSeason(SEASON_14_FORUM, {
    publishedAt: NOW,
    url: 'https://community.lemansultimate.com/index.php?threads/s14.19788/'
  });
  assert.equal(season.season, 14);
  assert.equal(season.startDate, '2026-12-15');
  assert.equal(season.endDate, '2027-02-09');
  assert.equal(season.teamEvents.length, 4);
  assert.equal(season.soloChampionships.length, 2);

  const [r2, r4, r6, r8] = season.teamEvents;
  assert.equal(r2.input.eventType, 'lmu');
  assert.equal(r2.input.circuit, 'road-atlanta');
  assert.equal(r2.input.durationMinutes, 240);
  assert.equal(r2.input.details.tyres, 10);
  assert.equal(r2.input.details.trackLimits, 'strict');
  // Two attempts: the round comes back the Saturday after, in the « off » week, and after the season's last week too.
  assert.deepEqual(
    r2.input.departures.map(d => new Date(d.startsAt).toISOString().slice(0, 16)),
    ['2026-12-26T01:00', '2026-12-26T12:00', '2026-12-26T18:00', '2027-01-02T01:00', '2027-01-02T12:00', '2027-01-02T18:00']
  );
  assert.deepEqual(
    [r4, r6, r8].map(round => round.input.departures.length),
    [6, 6, 6]
  );
  assert.equal(new Date(r8.input.departures[5].startsAt).toISOString(), '2027-02-13T18:00:00.000Z');
  // Two rounds in a row: the first one does not run over the second.
  const inARow = parseChampionshipSeason(
    SEASON_14_FORUM.replace('Week 3: off | Week 4: 8 Hours', 'Week 3: 4 Hours of Imola (ELMS) | Week 4: 8 Hours'),
    {
      publishedAt: NOW
    }
  );
  assert.equal(inARow.teamEvents[0].input.departures.length, 3);

  assert.equal(r4.input.circuit, 'daytona');
  assert.equal(r4.input.durationMinutes, 480);
  assert.equal(r4.input.details.tyres, 20);
  assert.equal(r6.input.circuit, 'watkins-glen');
  assert.equal(r6.input.durationMinutes, 360);
  assert.equal(r6.input.details.tyres, 16);
  assert.equal(r8.input.circuit, 'indianapolis');
});

test('Championship parser keeps an explicit zero joker distinct from an absent value', () => {
  const withZero = parseChampionshipSeason(SEASON_14_FORUM.replace('Drop Rounds: 1', 'Drop Rounds: 0'), {publishedAt: NOW});
  assert.equal(withZero.teamChampionships[0].dropRounds, 0);
  assert.equal(withZero.soloChampionships[0].dropRounds, null);
});

test('Special Events article parser extracts known events and skips TBA tracks cleanly', () => {
  const res = parseSpecialEventsArticle(SPECIAL_CALENDAR_HTML, {publishedAt: NOW});
  assert.equal(res.events.length, 1);
  assert.equal(res.events[0].input.circuit, 'watkins-glen');
  assert.equal(res.events[0].input.schedulePending, true);
  assert.equal(res.skipped.length, 1);
  assert.equal(res.skipped[0].reason, 'circuit');
});

test('end-to-end D1 sync imports ONLY team endurances into events, populates weekly solo separately, is idempotent, and protects occupied races', async () => {
  const DB = new D1();
  const env: any = {DB};
  assert.equal(await hasLmuWeeklySolo(env), false);

  await assert.rejects(() => saveLmuConfig(env, {discordChannelId: 'abc'}), /Identifiant/);
  await assert.rejects(() => saveLmuConfig(env, {seasonForumUrl: 'https://evil.example.com/x'}), /officiel/);
  await saveLmuConfig(
    env,
    {
      discordChannelId: '1329485710293847561',
      seasonForumUrl: 'https://community.lemansultimate.com/index.php?threads/le-mans-ultimate-online-championships-season-14.19788/'
    },
    NOW
  );

  const fetchImpl = async url => {
    const u = String(url);
    if (u.includes('wp-json')) {
      return Response.json([
        {
          link: 'https://lemansultimate.com/special-events-calendar-q3-4-2026/',
          title: {rendered: 'UPDATED – Special Events Calendar Q3/4 2026'},
          content: {rendered: ''}
        },
        {
          link: 'https://lemansultimate.com/season-14-online-championships-are-live/',
          title: {rendered: 'Season 14 Online Championships are LIVE!'},
          content: {rendered: ''}
        }
      ]);
    }
    if (u.includes('special-events-calendar')) return new Response(SPECIAL_CALENDAR_HTML, {status: 200});
    if (u.includes('online-championships-season-14')) return new Response(`<article>${SEASON_14_FORUM}</article>`, {status: 200});
    return new Response('', {status: 404});
  };
  const discordFetch = async () => [
    {id: 'm22', timestamp: '2026-12-17T11:40:00Z', content: DISCORD_DEC_22},
    {id: 'm15', timestamp: '2026-12-11T17:39:00Z', content: DISCORD_DEC_15}
  ];

  const first = await syncLmuEvents(env, {fetchImpl, discordFetch, timestamp: NOW});
  assert.equal(first.status, 'ok');
  assert.equal(first.created, 5); // 1 Special Event + 4 Team Championship rounds
  assert.equal(first.weeklyWeeks, 2);

  // Calendar events table must contain ONLY team endurances, ZERO solo/daily/weekly solo races.
  const rows = DB.db
    .prepare(
      'SELECT id, name, format, event_type, circuit, duration_minutes, driver_change_required, created_by, departures FROM events ORDER BY last_start ASC'
    )
    .all();
  assert.equal(rows.length, 5);
  assert.ok(rows.every(r => r.format === 'endurance' && r.driver_change_required === 1 && r.created_by === LMU_IMPORT_AUTHOR));
  const glen = rows.find(r => r.name === '6 Hours of Watkins Glen');
  assert.equal(JSON.parse(glen.departures).length, 15);

  // Read-only weekly solo page has both weeks + Season 14 solo championships attached.
  assert.equal(await hasLmuWeeklySolo(env), true);
  const solo = await getLmuWeeklySolo(env);
  assert.equal(solo.weeks.length, 2);
  assert.equal(solo.weeks[0].weekStart, '2026-12-15');
  assert.equal(solo.weeks[0].championships.season, 14);
  assert.equal(solo.weeks[0].championships.series.length, 2);
  assert.equal(solo.weeks[1].weekStart, '2026-12-22');
  assert.equal(solo.weeks[1].weekly.length, 2);

  // Idempotent replay creates zero duplicates.
  const second = await syncLmuEvents(env, {fetchImpl, discordFetch, timestamp: NOW + 60_000});
  assert.equal(second.created, 0);
  assert.equal(second.updated, 0);
  assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM events').get().n, 5);

  // Occupied race protection: if a pilot registers and the source later changes duration, record a conflict instead of overwriting.
  const depId = JSON.parse(glen.departures)[0].id;
  DB.db.prepare("INSERT INTO users(id,name,created_at) VALUES('u1','Nathan',0)").run();
  DB.db
    .prepare(
      "INSERT INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES('p1','Nathan','u1','u1',0,'e0a1c0de-0000-4000-8000-000000000001')"
    )
    .run();
  DB.db
    .prepare(
      `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
    VALUES('reg1',?,?,'u1','u1','Nathan','nathan','GT3','x','[]',1,'whole',1,'p1','e0a1c0de-0000-4000-8000-000000000001')`
    )
    .run(glen.id, depId);

  const editedDiscord = DISCORD_DEC_15.replace('360m races', '480m races');
  const third = await syncLmuEvents(env, {
    fetchImpl,
    discordFetch: async () => [{id: 'm15', timestamp: '2026-12-17T12:00:00Z', content: editedDiscord}],
    timestamp: NOW + 120_000
  });
  assert.equal(third.conflicts, 1);
  assert.equal(DB.db.prepare('SELECT duration_minutes FROM events WHERE id=?').get(glen.id).duration_minutes, 360);
  const sup: any = await lmuSupervision(env);
  assert.equal(sup.conflicts.length, 1);
  assert.equal(sup.conflicts[0].canApply, true);

  // Keeping current values closes the conflict without touching registrations.
  await resolveLmuConflict(env, sup.conflicts[0].source_key, sup.conflicts[0].updated_at, 'keep');
  assert.equal((await lmuSupervision(env)).conflicts.length, 0);
});

test('Weather LMU does not give stays unknown, and an old invented clear sky is removed unless edited by hand', async () => {
  const DB = new D1();
  const env: any = {DB};
  await saveLmuConfig(env, {discordChannelId: '1329485710293847561'}, NOW);
  // No weather in the message: nothing is written. « clear skies » in the message: five clear slots.
  const silent = DISCORD_DEC_15.split('\n')
    .filter(line => !/start time in-game/i.test(line))
    .join('\n');
  const read = parseDiscordWeeklyMessage(silent, {publishedAt: NOW});
  assert.equal(read.teamEvents[0].input.details.weatherSlots, undefined);

  await importPastedLmu(env, silent, {preview: false, timestamp: NOW});
  const details = () => JSON.parse(DB.db.prepare("SELECT details FROM events WHERE circuit='watkins-glen'").get().details);
  assert.equal(details().weatherSlots, undefined);

  // A race imported by the previous version: five invented « clear », in the race and in its import reference.
  const write = (sky: string[], reference: string[]) => {
    const row = DB.db.prepare("SELECT id, details FROM events WHERE circuit='watkins-glen'").get();
    DB.db.prepare('UPDATE events SET details=? WHERE id=?').run(JSON.stringify({...JSON.parse(row.details), weatherSlots: sky}), row.id);
    for (const item of DB.db.prepare('SELECT external_id, source_snapshot FROM lmu_imports WHERE event_id=?').all(row.id)) {
      const snapshot = JSON.parse(item.source_snapshot);
      snapshot.details.weatherSlots = reference;
      DB.db.prepare('UPDATE lmu_imports SET source_snapshot=? WHERE external_id=?').run(JSON.stringify(snapshot), item.external_id);
    }
  };
  const clear = Array(5).fill('clear');
  write(clear, clear);
  await importPastedLmu(env, silent, {preview: false, timestamp: NOW + 60_000});
  assert.equal(details().weatherSlots, undefined);
  assert.equal(details().fairShare, true);

  // Slots typed by an organiser stay, whatever the import says.
  const typed = ['clear', 'clear', 'overcast', 'overcastRain', 'clear'];
  write(typed, clear);
  await importPastedLmu(env, silent, {preview: false, timestamp: NOW + 120_000});
  assert.deepEqual(details().weatherSlots, typed);
});

test('Discord empty message content reports Message Content Intent diagnostic and copy-paste preview/import works', async () => {
  const DB = new D1();
  const env: any = {DB};
  await saveLmuConfig(env, {discordChannelId: '1329485710293847561'}, NOW);
  const emptyRes = await syncLmuEvents(env, {
    fetchImpl: async () => new Response('', {status: 404}),
    discordFetch: async () => [{id: '1', timestamp: '2026-12-15T10:00:00Z', content: ''}],
    timestamp: NOW
  });
  assert.match(emptyRes.sources.discord.error, /Message Content Intent/i);

  // Copy-paste preview writes nothing to DB.
  const prev = await importPastedLmu(env, DISCORD_DEC_15, {preview: true, timestamp: NOW});
  assert.equal(prev.preview, true);
  assert.equal(prev.detected, 'discord-weekly');
  assert.equal(prev.teamEvents.length, 1);
  assert.equal(prev.weeklySolo.dailyCount, 11);
  assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM events').get().n, 0);

  // Confirm copy-paste imports cleanly.
  const applied = await importPastedLmu(env, DISCORD_DEC_15, {preview: false, timestamp: NOW});
  assert.equal(applied.created, 1);
  assert.equal(applied.weeklyWeeks, 1);
  assert.equal(parsePastedLmuText('rien ici').detected, 'unknown');
});

test('mainNavigation shows Courses Solo when lmuWeeklySolo is true, as a plain link after iRacing', () => {
  const lmuOn = mainNavigation({access: 'member', permissions: [], lmuWeeklySolo: true}, 'lmu');
  assert.deepEqual(
    lmuOn.map(i => i.label),
    ['Calendrier', 'Courses Solo']
  );
  assert.equal(lmuOn[1].href, '/solo');

  const iracing = mainNavigation({access: 'member', permissions: [], lmuWeeklySolo: true}, 'iracing');
  assert.deepEqual(
    iracing.map(i => [i.href, i.action]),
    [
      ['/', 'week'],
      ['/solo', undefined]
    ]
  );

  const lmuOff = mainNavigation({access: 'member', permissions: [], lmuWeeklySolo: false}, 'lmu');
  assert.deepEqual(
    lmuOff.map(i => i.label),
    ['Calendrier']
  );
});

test('Discord Markdown headings (###), emojis, forwarded snapshots, and 2-step TBA->exact upgrade work cleanly', async () => {
  const rawDiscordHeadings = `## 🎅Daily Race Schedule from: 15th December 2026 🎄

### Beginner [Bronze SR]
starts every 12min, 20 car splits, high assists allowed, tyre warmers enabled, tyres: 8
- __LMGT3 Fixed__: Spa (WEC), LMGT3 Class, fixed setup, 20m races

### Special Events (Team)
> __6 Hours of Watkins Glen [Player SR B2, No <:rookie:123> badges]__: Watkins Glen (GP), Hypercar LMP2 (WEC) & LMGT3 Classes, 54 car splits, 360m races, open setup, no tyre warmers, tyres: 20
UTC Days & Times: Fri, Sat, Sun @ 0300 0900 1300 1700 2200
Race start time in-game: 1210pm, temp low: 26c | temp high: 29c, mostly clear skies throughout

### Weekly Races (Solo)
🇺🇸__NASCAR NO LIMITS__🦅 [SR S2]: Qatar (Short), Garage 56 NASCAR, 38 car splits, 25m races, open setup, no tyre warmers, tyres: 10, !!track limits disabled!!
UTC Days & Times: Thu, Sat, Mon @ every hour`;

  const parsed = parseDiscordWeeklyMessage(rawDiscordHeadings, {publishedAt: NOW});
  assert.ok(parsed);
  assert.equal(parsed.weeklySolo.daily.bronze.races.length, 1);
  assert.equal(parsed.weeklySolo.weekly.length, 1);
  assert.equal(parsed.weeklySolo.weekly[0].name, 'NASCAR NO LIMITS');
  assert.equal(parsed.teamEvents.length, 1);
  assert.equal(parsed.teamEvents[0].input.departures.length, 15);
  assert.equal(parsed.teamEvents[0].input.schedulePending, false);

  // Step 1 on Friday evening (18:00 UTC): lemansultimate.com creates 6 Hours Watkins Glen as schedulePending (Sunday TBA horizon).
  const fridayEvening = Date.parse('2026-12-18T18:00:00Z');
  const DB = new D1();
  const env: any = {DB};
  await saveLmuConfig(env, {discordChannelId: '1329485710293847561'}, fridayEvening);
  const fetchStep1 = async url => {
    if (url.includes('wp-json'))
      return new Response(
        JSON.stringify([
          {
            link: 'https://lemansultimate.com/special-events-calendar-q3-4-2026/',
            title: {rendered: 'Special Events Calendar Q3/4 2026'},
            content: {rendered: ''}
          }
        ]),
        {status: 200}
      );
    if (url.includes('special-events-calendar')) return new Response(SPECIAL_CALENDAR_HTML, {status: 200});
    return new Response('', {status: 404});
  };
  const step1 = await syncLmuEvents(env, {
    fetchImpl: fetchStep1,
    discordFetch: async () => [{id: 'other', timestamp: '2026-12-18T10:00:00Z', content: 'Hotfix v1.5.1 live!'}],
    timestamp: fridayEvening
  });
  assert.equal(step1.created, 1);
  assert.match(step1.sources.discord.error, /Aucun planning hebdomadaire/i);
  const stubRow = DB.db.prepare('SELECT name, schedule_pending, departures FROM events').get();
  assert.equal(stubRow.schedule_pending, 1);
  assert.equal(JSON.parse(stubRow.departures).length, 1);

  // Step 2: Forwarded Discord message (message_snapshots) with ### headings upgrades Watkins Glen to exact starts & fills weekly solo.
  const step2 = await syncLmuEvents(env, {
    fetchImpl: fetchStep1,
    discordFetch: async () => [
      {
        id: 'fwd1',
        timestamp: '2026-12-18T18:05:00Z',
        content: '',
        message_snapshots: [{message: {content: rawDiscordHeadings}}]
      }
    ],
    timestamp: fridayEvening + 60_000
  });
  assert.equal(step2.updated, 1);
  assert.equal(step2.weeklyWeeks, 1);
  const upgraded = DB.db.prepare('SELECT name, schedule_pending, departures FROM events').get();
  assert.equal(upgraded.schedule_pending, 0);
  assert.equal(JSON.parse(upgraded.departures).length, 15);
  const sup = await lmuSupervision(env);
  assert.equal(sup.weeklySoloWeeks[0].dailyCount, 1);
  assert.equal(sup.weeklySoloWeeks[0].weeklyCount, 1);
});

test('Changing seasonForumUrl ignores stale cache/ETag from previous URL and reports unparseable season pages', async () => {
  const DB = new D1();
  const env: any = {DB};
  const seenHeaders = [];
  const fetchImpl = async (url, opts) => {
    seenHeaders.push({url, ifNoneMatch: opts?.headers?.['If-None-Match'] || ''});
    if (url.includes('wp-json')) return new Response('[]', {status: 200});
    if (url.includes('empty-article'))
      return new Response('<html><body>No schedule yet</body></html>', {status: 200, headers: {ETag: '"etag-old"'}});
    if (url.includes('season-14'))
      return new Response(
        `<html><body><p>Online Championships Season 14 starts: 15<sup>th</sup> Dec 2026 1400 UTC, ends: 9th February 2027</p>${SEASON_14_FORUM.slice(95)}</body></html>`,
        {status: 200, headers: {ETag: '"etag-new"'}}
      );
    return new Response('', {status: 404});
  };

  await saveLmuConfig(env, {seasonForumUrl: 'https://lemansultimate.com/empty-article/'}, NOW);
  const first = await syncLmuEvents(env, {fetchImpl, timestamp: NOW});
  assert.equal(first.sources.season.status, 'unavailable');
  assert.match(first.sources.season.error, /Aucun championnat LMU/i);

  // Switching to the real Season 14 forum URL must NOT reuse "etag-old" and must import all 4 ELMS US Tour rounds.
  await saveLmuConfig(env, {seasonForumUrl: 'https://community.lemansultimate.com/index.php?threads/season-14.19788/'}, NOW + 1000);
  const second = await syncLmuEvents(env, {fetchImpl, timestamp: NOW + 2000});
  const s14Call = seenHeaders.find(h => h.url.includes('season-14'));
  assert.equal(s14Call.ifNoneMatch, '');
  assert.equal(second.status, 'ok');
  assert.equal(second.created, 4);
  assert.equal(second.sources.season.teamCount, 4);
  assert.equal(second.sources.season.soloCount, 2);
});

test('A season cached by an older parser is read again instead of reusing its ETag', async () => {
  const DB = new D1();
  const env: any = {DB};
  const seenHeaders = [];
  const forum = 'https://community.lemansultimate.com/index.php?threads/season-14.19788/';
  const fetchImpl = async (url, opts) => {
    if (url.includes('season-14')) {
      seenHeaders.push(opts?.headers?.['If-None-Match'] || '');
      if (opts?.headers?.['If-None-Match']) return new Response(null, {status: 304});
      return new Response(
        `<html><body><p>Online Championships Season 14 starts: 15<sup>th</sup> Dec 2026 1400 UTC, ends: 9th February 2027</p>${SEASON_14_FORUM.slice(95)}</body></html>`,
        {status: 200, headers: {ETag: '"etag-s14"'}}
      );
    }
    return url.includes('wp-json') ? new Response('[]', {status: 200}) : new Response('', {status: 404});
  };
  await saveLmuConfig(env, {seasonForumUrl: forum}, NOW);
  await syncLmuEvents(env, {fetchImpl, timestamp: NOW});
  const keys = DB.db
    .prepare('SELECT name, payload FROM lmu_sync_sources')
    .all()
    .filter(row => row.payload.includes('season-14'));
  assert.ok(keys.length);
  // Same cache as before the parser fix: no parser version.
  for (const row of keys) {
    const old = JSON.parse(row.payload);
    delete old.__lmuParser;
    DB.db.prepare('UPDATE lmu_sync_sources SET payload=? WHERE name=?').run(JSON.stringify(old), row.name);
  }
  seenHeaders.length = 0;
  await syncLmuEvents(env, {fetchImpl, timestamp: NOW + 60_000});
  assert.equal(seenHeaders[0], '');
  seenHeaders.length = 0;
  await syncLmuEvents(env, {fetchImpl, timestamp: NOW + 120_000});
  assert.equal(seenHeaders[0], '"etag-s14"');
});

test('Permanent community.lemansultimate.com forum URL auto-discovers online-discussion and picks the highest Season thread', async () => {
  const DB = new D1();
  const env: any = {DB};
  const forumRootHtml = `<html><body>
    <a href="/index.php?forums/general-discussion.6/">General Discussion</a>
    <a href="/index.php?forums/online-discussion.8/">Online Discussion</a>
  </body></html>`;
  const onlineDiscussionHtml = `<html><body>
    <a href="/index.php?threads/online-championships.19680/">Online Championships</a>
    <a href="/index.php?threads/le-mans-ultimate-online-championships-season-13.19175/">Le Mans Ultimate Online Championships: Season 13</a>
    <a href="/index.php?threads/le-mans-ultimate-online-championships-season-14.19788/latest">Dec 9, 2026</a>
    <a href="/index.php?threads/le-mans-ultimate-online-championships-season-14.19788/">Le Mans Ultimate Online Championships: Season 14</a>
  </body></html>`;
  const fetchImpl = async url => {
    if (url.includes('wp-json')) return new Response('[]', {status: 200});
    if (url === 'https://community.lemansultimate.com/') return new Response(forumRootHtml, {status: 200});
    if (url === 'https://community.lemansultimate.com/index.php?forums/online-discussion.8/')
      return new Response(onlineDiscussionHtml, {status: 200});
    if (url === 'https://community.lemansultimate.com/index.php?threads/le-mans-ultimate-online-championships-season-14.19788/') {
      return new Response(`<article>${SEASON_14_FORUM}</article>`, {status: 200});
    }
    return new Response('', {status: 404});
  };

  await saveLmuConfig(env, {seasonForumUrl: 'https://community.lemansultimate.com/'}, NOW);
  const res = await syncLmuEvents(env, {fetchImpl, timestamp: NOW});
  assert.equal(res.status, 'ok');
  assert.equal(res.created, 4);
  assert.equal(res.weeklyWeeks, 2);
  assert.equal(res.sources.season.season, 14);
  assert.equal(
    res.sources.season.url,
    'https://community.lemansultimate.com/index.php?threads/le-mans-ultimate-online-championships-season-14.19788/'
  );

  // getLmuWeeklySolo returns the complete season (all 8 solo rounds + Team Championship linked to live eventId).
  const soloPayload = await getLmuWeeklySolo(env);
  assert.ok(soloPayload.season);
  assert.equal(soloPayload.season.season, 14);
  assert.equal(soloPayload.season.soloChampionships.length, 2);
  assert.equal(soloPayload.season.soloChampionships[0].rounds.length, 8);
  assert.ok(soloPayload.season.soloChampionships[0].scheduleRules.length >= 2);
  assert.equal(soloPayload.season.teamChampionships.length, 1);
  assert.equal(soloPayload.season.teamChampionships[0].name, 'ELMS US Tour');
  assert.equal(soloPayload.season.teamChampionships[0].rounds.length, 4);
  assert.ok(soloPayload.season.teamChampionships[0].rounds.every(r => typeof r.eventId === 'string' && r.eventId.length > 10));
});

test('Manual 5-slot weather edits survive subsequent LMU syncs and occupied lookalike events merge with zero registration or crew loss', async () => {
  const DB = new D1();
  const env: any = {DB};
  const commId = 'e0a1c0de-0000-4000-8000-000000000001';
  const manualDepId = 'dep-manual-1';
  const manualStartMs = Date.parse('2026-12-19T13:15:00Z'); // 15 min off official 13:00 UTC start
  const customWeather = ['clear', 'lightClouds', 'overcastRain', 'overcastRain', 'clear'];

  DB.db.prepare("INSERT INTO users(id,name,created_at) VALUES('u1','Nathan',0)").run();

  // Nathan created the official Watkins Glen endurance manually with a wrong duration (4h instead of 6h),
  // a 15-min shifted start, and his own 5 in-game weather slots — plus 1 registered pilot in a crew.
  DB.db
    .prepare(
      `INSERT INTO events(id, community_id, name, format, sim, details, access, capacity, rounds, duration_hours, duration_minutes, event_type, circuit, schedule_pending, driver_change_required, categories, departures, created_by, created_at)
    VALUES('ev-manual-glen','official','6h Watkins Glen (manuel)','endurance',NULL,?,'open',NULL,'[]',4,240,'special','watkins-glen',0,1,?,?, 'u1', 1)`
    )
    .run(
      JSON.stringify({weatherSlots: customWeather}),
      JSON.stringify(['Hypercar', 'GT3']),
      JSON.stringify([{id: manualDepId, date: '2026-12-19', time: '14:15', startsAt: manualStartMs}])
    );
  DB.db
    .prepare("INSERT INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES('p1','Nathan','u1','u1',0,?)")
    .run(commId);
  DB.db
    .prepare(
      `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
    VALUES('reg-glen','ev-manual-glen',?,'u1','u1','Nathan','nathan','GT3','Porsche','[]',1,'whole',1,'p1',?)`
    )
    .run(manualDepId, commId);
  DB.db
    .prepare(
      `INSERT INTO crews(id,event_id,departure_id,name,category,car,created_at,community_id)
    VALUES('crew-glen','ev-manual-glen',?,'FMT #1','GT3','Porsche',1,?)`
    )
    .run(manualDepId, commId);
  DB.db.prepare("INSERT INTO crew_members(registration_id,crew_id) VALUES('reg-glen','crew-glen')").run();

  // LMU sync runs with Discord official Watkins Glen (6h, 15 starts including 2026-12-19T13:00:00Z, 54 cars, 20 tyres).
  const res = await importPastedLmu(env, DISCORD_DEC_15, {preview: false, timestamp: NOW});
  assert.equal(res.created, 0); // ZERO duplicate created!
  assert.equal(res.conflicts, 1);
  assert.equal(DB.db.prepare("SELECT COUNT(*) AS n FROM events WHERE community_id='official'").get().n, 1);

  // Non-destructive details were completed (fairShare, trackLimits, grid, tyres) while Nathan's 5 custom weatherSlots were PRESERVED!
  const beforeMerge = DB.db.prepare("SELECT name, duration_minutes, details FROM events WHERE id='ev-manual-glen'").get();
  assert.equal(beforeMerge.duration_minutes, 240); // Protected until manager confirms merge
  const det = JSON.parse(beforeMerge.details);
  assert.equal(det.fairShare, true);
  assert.equal(det.trackLimits, 'normal');
  assert.equal(det.grid, 54);
  assert.equal(det.tyres, 20);
  assert.deepEqual(det.weatherSlots, customWeather);

  // Manager clicks « Fusionner et corriger (sans perdre les inscrits) ».
  const sup: any = await lmuSupervision(env);
  assert.equal(sup.conflicts.length, 1);
  assert.equal(sup.conflicts[0].canApply, true);
  // A second registration for the same pilot and category on a nearby departure must never be deleted.
  const originalDeps = DB.db.prepare("SELECT departures FROM events WHERE id='ev-manual-glen'").get().departures;
  const secondDep = {id: 'dep-manual-2', date: '2026-12-19', time: '14:30', startsAt: Date.parse('2026-12-19T13:30:00Z')};
  DB.db.prepare("UPDATE events SET departures=? WHERE id='ev-manual-glen'").run(JSON.stringify([...JSON.parse(originalDeps), secondDep]));
  DB.db
    .prepare(
      `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
    VALUES('reg-second','ev-manual-glen',?,'u1','u1','Nathan','nathan','GT3','Porsche','[]',1,'whole',1,'p1',?)`
    )
    .run(secondDep.id, commId);
  await assert.rejects(
    resolveLmuConflict(env, sup.conflicts[0].source_key, sup.conflicts[0].updated_at, 'apply', {at: NOW}),
    /Deux inscriptions/
  );
  assert.equal(DB.db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE event_id='ev-manual-glen'").get().n, 2);
  assert.equal(DB.db.prepare("SELECT duration_minutes FROM events WHERE id='ev-manual-glen'").get().duration_minutes, 240);
  DB.db.prepare("DELETE FROM registrations WHERE id='reg-second'").run();
  DB.db.prepare("UPDATE events SET departures=? WHERE id='ev-manual-glen'").run(originalDeps);
  const applied = await resolveLmuConflict(env, sup.conflicts[0].source_key, sup.conflicts[0].updated_at, 'apply', {at: NOW});
  assert.equal(applied.ok, true);
  assert.equal(applied.remapped, true);

  // Event now has the official 6h duration, official name, all 15 official starts, AND Nathan's custom weatherSlots intact!
  const afterMerge = DB.db
    .prepare("SELECT name, duration_minutes, categories, details, departures FROM events WHERE id='ev-manual-glen'")
    .get();
  assert.equal(afterMerge.name, '6 Hours of Watkins Glen');
  assert.equal(afterMerge.duration_minutes, 360);
  assert.deepEqual(JSON.parse(afterMerge.details).weatherSlots, customWeather);
  const finalDeps = JSON.parse(afterMerge.departures);
  assert.equal(finalDeps.length, 15);
  const expectedClosest = finalDeps.find(d => d.startsAt === Date.parse('2026-12-19T13:00:00Z'));
  assert.ok(expectedClosest);

  // Pilot registration, crew, and crew membership survived intact and moved onto the closest official departure!
  const reg = DB.db.prepare("SELECT departure_id, category FROM registrations WHERE id='reg-glen'").get();
  const crew = DB.db.prepare("SELECT departure_id, name FROM crews WHERE id='crew-glen'").get();
  const member = DB.db.prepare("SELECT crew_id FROM crew_members WHERE registration_id='reg-glen'").get();
  assert.equal(reg.departure_id, expectedClosest.id);
  assert.equal(crew.departure_id, expectedClosest.id);
  assert.equal(member.crew_id, 'crew-glen');

  // Re-running LMU sync afterwards creates zero duplicates and keeps Nathan's 5 custom weatherSlots!
  const replay = await importPastedLmu(env, DISCORD_DEC_15, {preview: false, timestamp: NOW + 60_000});
  assert.equal(replay.created, 0);
  assert.equal(replay.conflicts, 0);
  assert.deepEqual(
    JSON.parse(DB.db.prepare("SELECT details FROM events WHERE id='ev-manual-glen'").get().details).weatherSlots,
    customWeather
  );
});

test('officialMatch recognizes cached LMU official races and makeOfficial links them in lmu_imports', async () => {
  const DB = new D1();
  const env: any = {DB};
  const commId = 'e0a1c0de-0000-4000-8000-000000000001';
  DB.db.prepare("INSERT INTO users(id,name,created_at) VALUES('u1','Nathan',0)").run();
  // Populate cached LMU Special Events article in lmu_sync_sources (without creating the official event yet).
  const parsed = parseSpecialEventsArticle(SPECIAL_CALENDAR_HTML, {publishedAt: NOW});
  DB.db
    .prepare('INSERT INTO lmu_sync_sources(name, payload, etag, saved_at) VALUES(?,?,?,?)')
    .run('special-calendar', JSON.stringify({__lmuSourceUrl: 'https://lemansultimate.com/special/', data: parsed}), null, NOW);

  // Community creates its own Watkins Glen endurance (with wrong duration 240 min instead of 360 min).
  DB.db
    .prepare(
      `INSERT INTO events(id, community_id, name, format, sim, details, access, capacity, rounds, duration_hours, duration_minutes, event_type, circuit, schedule_pending, driver_change_required, categories, departures, created_by, created_at)
    VALUES('ev-comm-glen',?,'Watkins Glen FMT','endurance',NULL,'{}','open',NULL,'[]',4,240,'special','watkins-glen',0,1,?,?, 'u1', 1)`
    )
    .run(
      commId,
      JSON.stringify(['Hypercar', 'LMP2 WEC', 'GT3']),
      JSON.stringify([{id: 'd1', date: '2026-12-19', time: '14:00', startsAt: Date.parse('2026-12-19T13:00:00Z')}])
    );

  const row = DB.db.prepare("SELECT * FROM events WHERE id='ev-comm-glen'").get();
  const match = await officialMatch(env, row, NOW);
  assert.ok(match);
  assert.equal(match.source, 'lmu');
  assert.equal(match.durationMinutes, 360);

  // Manager promotes it to official and applies the official duration & name.
  const promoted = await makeOfficial(env, row, {version: row.version, apply: ['name', 'durationMinutes'], at: NOW});
  assert.equal(promoted.ok, true);
  assert.equal(promoted.durationMinutes, 360);

  // It is now linked in lmu_imports so a subsequent LMU sync does NOT duplicate it!
  const linked = DB.db.prepare("SELECT event_id FROM lmu_imports WHERE community_id='official' AND event_id='ev-comm-glen'").get();
  assert.ok(linked);
});

test('A date without a year takes the year closest to its publication (Q1 calendar published in December)', () => {
  const q1 = parseSpecialEventsArticle('<p>Special Events Calendar</p><p>w/c 12/01 – 6 Hours Spa – Hypercar, LMGT3</p>', {
    publishedAt: Date.parse('2026-12-21T10:00:00Z')
  });
  assert.deepEqual(
    q1.events.map(event => event.weekStart),
    ['2027-01-12']
  );
  // The article's own date wins over the sync date (an old Q3 article read in March stays in the past year).
  const old = parseSpecialEventsArticle(
    '<meta property="article:published_time" content="2026-09-20T10:00:00+00:00"><p>Special Events Calendar</p><p>w/c 13/10 – 6 Hours Spa – Hypercar, LMGT3</p>',
    {publishedAt: Date.parse('2027-03-01T10:00:00Z')}
  );
  assert.deepEqual(
    old.events.map(event => event.weekStart),
    ['2026-10-13']
  );
  // With the year in the title, the lines after December go on into the next year.
  const titled = parseSpecialEventsArticle(
    '<p>Special Events Calendar 2026</p><p>w/c 15/12 – 6 Hours Spa – Hypercar, LMGT3</p><p>w/c 12/01 – 6 Hours Fuji – Hypercar, LMGT3</p>',
    {publishedAt: Date.parse('2026-12-01T10:00:00Z')}
  );
  assert.deepEqual(
    titled.events.map(event => event.weekStart),
    ['2026-12-15', '2027-01-12']
  );
  const discord = parseDiscordWeeklyMessage(
    'Daily Race Schedule from: 5th January\n\n**Beginner [Bronze SR]**\nstarts every 12min, 20 car splits\n__LMGT3 Fixed__: Spa (WEC), LMGT3 Class, fixed setup, 20m races',
    {publishedAt: Date.parse('2026-12-30T18:00:00Z')}
  );
  assert.equal(discord.weekStart, '2027-01-05');
});

test('A Special Event dated another week by Discord updates the calendar one instead of making a second race', async () => {
  const DB = new D1();
  const env: any = {DB};
  await saveLmuConfig(env, {discordChannelId: '1329485710293847561'}, NOW);
  const fetchImpl = async url => {
    const u = String(url);
    if (u.includes('wp-json'))
      return Response.json([
        {
          link: 'https://lemansultimate.com/special-events-calendar-q3-4-2026/',
          title: {rendered: 'Special Events Calendar Q3/4 2026'},
          content: {rendered: ''}
        }
      ]);
    if (u.includes('special-events-calendar')) return new Response(SPECIAL_CALENDAR_HTML, {status: 200});
    return new Response('', {status: 404});
  };
  // The Discord header gives Monday 14th, the calendar Tuesday 15th: two keys for the same race.
  const monday = DISCORD_DEC_15.replace('from: 15th December 2026', 'from: 14th December 2026');
  const result = await syncLmuEvents(env, {
    fetchImpl,
    discordFetch: async () => [{id: 'm14', timestamp: '2026-12-15T11:40:00Z', content: monday}],
    timestamp: NOW
  });
  assert.equal(result.created, 1);
  const rows = DB.db.prepare("SELECT id, schedule_pending, departures FROM events WHERE circuit='watkins-glen'").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].schedule_pending, 0);
  assert.equal(JSON.parse(rows[0].departures).length, 15);
  assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM lmu_imports WHERE event_id=?').get(rows[0].id).n, 2);
  // Replayed: still one race, nothing changed.
  const again = await syncLmuEvents(env, {
    fetchImpl,
    discordFetch: async () => [{id: 'm14', timestamp: '2026-12-15T11:40:00Z', content: monday}],
    timestamp: NOW + 60_000
  });
  assert.equal(again.created + again.updated + again.conflicts, 0);
  assert.equal(DB.db.prepare("SELECT COUNT(*) AS n FROM events WHERE circuit='watkins-glen'").get().n, 1);
});

test('An upcoming imported race no source lists any more is reported, never deleted, and the report closes when it is back', async () => {
  const DB = new D1();
  const env: any = {DB};
  const calendar = lines => async url => {
    const u = String(url);
    if (u.includes('wp-json'))
      return Response.json([
        {
          link: 'https://lemansultimate.com/special-events-calendar-q1-2027/',
          title: {rendered: 'Special Events Calendar Q1'},
          content: {rendered: ''}
        }
      ]);
    if (u.includes('special-events-calendar'))
      return new Response(`<article><h1>Special Events Calendar</h1>${lines.map(line => `<p>${line}</p>`).join('')}</article>`, {
        status: 200
      });
    return new Response('', {status: 404});
  };
  const watkins = 'w/c 15/12 – 6 Hours Watkins Glen – Hypercar, LMGT3',
    spa = 'w/c 22/12 – 6 Hours Spa – Hypercar, LMGT3',
    fuji = 'w/c 29/12 – 6 Hours Fuji – Hypercar, LMGT3';
  assert.equal((await syncLmuEvents(env, {fetchImpl: calendar([watkins, spa, fuji]), timestamp: NOW})).created, 3);
  const gone = await syncLmuEvents(env, {fetchImpl: calendar([watkins, fuji]), timestamp: NOW + 60_000});
  assert.equal(gone.missing, 1);
  assert.equal(DB.db.prepare("SELECT COUNT(*) AS n FROM events WHERE circuit='spa'").get().n, 1);
  const report: any = (await lmuSupervision(env)).conflicts;
  assert.equal(report.length, 1);
  assert.equal(report[0].details.reason, 'missing');
  assert.equal(report[0].canApply, false);
  // Read again: no second report.
  assert.equal((await syncLmuEvents(env, {fetchImpl: calendar([watkins, fuji]), timestamp: NOW + 120_000})).missing, 0);
  // A source that failed covers nothing: no report from it.
  await resolveLmuConflict(env, report[0].source_key, report[0].updated_at, 'keep');
  assert.equal((await syncLmuEvents(env, {fetchImpl: async () => new Response('', {status: 500}), timestamp: NOW + 180_000})).missing, 0);
  // Listed again: the report is gone, and a new disappearance is reported again.
  await syncLmuEvents(env, {fetchImpl: calendar([watkins, spa, fuji]), timestamp: NOW + 240_000});
  assert.equal(DB.db.prepare("SELECT COUNT(*) AS n FROM lmu_sync_conflicts WHERE source_key LIKE 'missing:%'").get().n, 0);
  assert.equal((await syncLmuEvents(env, {fetchImpl: calendar([watkins, fuji]), timestamp: NOW + 300_000})).missing, 1);
  // The last race of the article removed: its week is still covered by the article's « w/c » lines.
  const last = await syncLmuEvents(env, {
    fetchImpl: calendar([watkins, spa, 'w/c 29/12 – 4 Hours TBA – Hypercar, LMGT3']),
    timestamp: NOW + 360_000
  });
  assert.equal(last.missing, 1);
  assert.deepEqual(
    DB.db
      .prepare('SELECT e.circuit FROM lmu_sync_conflicts c JOIN events e ON e.id=c.event_id WHERE c.resolved_at IS NULL')
      .all()
      .map(row => row.circuit),
    ['fuji']
  );
});

test('Discord messages of the same week: the newest wins, and a Daily-only message keeps the Weekly races', async () => {
  const DB = new D1();
  const env: any = {DB};
  await saveLmuConfig(env, {discordChannelId: '1329485710293847561'}, NOW);
  const dailyOnly = DISCORD_DEC_22.split('**Weekly Races (Solo)**')[0].replace('Portimão (WEC)', 'Spa (WEC)');
  // Discord answers newest first.
  await syncLmuEvents(env, {
    fetchImpl: async () => new Response('', {status: 404}),
    discordFetch: async () => [
      {id: 'new', timestamp: '2026-12-18T10:00:00Z', content: dailyOnly},
      {id: 'old', timestamp: '2026-12-17T10:00:00Z', content: DISCORD_DEC_22}
    ],
    timestamp: NOW
  });
  const week = (await getLmuWeeklySolo(env)).weeks.find(item => item.weekStart === '2026-12-22');
  assert.equal(week.daily.bronze.races[0].circuit, 'spa');
  assert.equal(week.weekly.length, 2);
  // An explicit « None this week » empties the Weekly races.
  const cancelled = `${dailyOnly}\n**Weekly Races (Solo)**\nNone this week`;
  await syncLmuEvents(env, {
    fetchImpl: async () => new Response('', {status: 404}),
    discordFetch: async () => [{id: 'newest', timestamp: '2026-12-19T10:00:00Z', content: cancelled}],
    timestamp: NOW + 60_000
  });
  assert.equal((await getLmuWeeklySolo(env)).weeks.find(item => item.weekStart === '2026-12-22').weekly.length, 0);
});

test('Automatic LMU check: Tuesday and Thursday at 20:00 Paris time, once', async () => {
  const DB = new D1();
  const env: any = {DB};
  assert.equal(await lmuAutoSyncDue(env, Date.parse('2026-12-22T19:07:00Z')), true); // Tuesday 20:07 Paris (winter)
  assert.equal(await lmuAutoSyncDue(env, Date.parse('2026-12-24T19:37:00Z')), true); // Thursday 20:37
  assert.equal(await lmuAutoSyncDue(env, Date.parse('2026-12-23T19:07:00Z')), false); // Wednesday
  assert.equal(await lmuAutoSyncDue(env, Date.parse('2026-12-22T18:53:00Z')), false); // 19:53
  assert.equal(await lmuAutoSyncDue(env, Date.parse('2027-06-22T18:07:00Z')), true); // summer time
  // Every source down, saved Solo weeks only written again: a failure, tried again at the next minute of 20 h.
  DB.db.prepare("INSERT INTO lmu_weekly_solo(week_start, payload, updated_at) VALUES('2026-12-22', '{}', 0)").run();
  const down = await syncLmuEvents(env, {
    fetchImpl: async () => new Response('', {status: 500}),
    timestamp: Date.parse('2026-12-22T19:07:00Z'),
    mode: 'auto'
  });
  assert.equal(down.status, 'failed');
  assert.equal(await lmuAutoSyncDue(env, Date.parse('2026-12-22T19:23:00Z')), true);
  await syncLmuEvents(env, {fetchImpl: async () => Response.json([]), timestamp: Date.parse('2026-12-22T19:23:00Z'), mode: 'auto'});
  assert.equal(await lmuAutoSyncDue(env, Date.parse('2026-12-22T19:37:00Z')), false);
});

// A community race at Watkins Glen the same weekend, with one pilot in a crew and a comment.
function communityGlen(DB, {starts = ['2026-12-19T13:00:00Z'], minutes = 360, type = 'special', category = 'GT3'} = {}) {
  const community = DB.db.prepare('SELECT id FROM communities LIMIT 1').get().id;
  DB.db.prepare("INSERT INTO users(id,name,created_at) VALUES('u1','Pilote',0)").run();
  DB.db
    .prepare("INSERT INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES('p1','Pilote','u1','u1',0,?)")
    .run(community);
  const departures = starts.map((iso, index) => ({id: `d${index}`, date: iso.slice(0, 10), time: '14:00', startsAt: Date.parse(iso)}));
  DB.db
    .prepare(
      `INSERT INTO events(id,community_id,name,format,details,access,rounds,duration_hours,duration_minutes,event_type,circuit,schedule_pending,driver_change_required,categories,departures,created_by,created_at)
    VALUES('ev-comm',?,'6H WATKINS','endurance','{}','open','[]',?,?,?,'watkins-glen',0,1,?,?,'u1',1)`
    )
    .run(community, minutes / 60, minutes, type, JSON.stringify([category]), JSON.stringify(departures));
  DB.db
    .prepare(
      `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
    VALUES('reg','ev-comm','d0','u1','u1','Pilote','pilote',?,'','[]',1,'whole',1,'p1',?)`
    )
    .run(category, community);
  DB.db
    .prepare(
      "INSERT INTO crews(id,event_id,departure_id,name,category,car,created_at,community_id) VALUES('crew','ev-comm','d0','#1',?,'',1,?)"
    )
    .run(category, community);
  DB.db.prepare("INSERT INTO crew_members(registration_id,crew_id) VALUES('reg','crew')").run();
  for (const [id, parent] of [
    ['m1', null],
    ['m2', 'm1']
  ])
    DB.db
      .prepare(
        `INSERT INTO event_feedback_messages(event_id,community_id,id,user_id,parent_id,comment,created_at,updated_at)
    VALUES('ev-comm',?,?,'u1',?,'Présent',1,1)`
      )
      .run(community, id, parent);
  return community;
}
const glenRaces = DB => DB.db.prepare("SELECT id,community_id,departures FROM events WHERE circuit='watkins-glen'").all();

test('A race a community had already created merges into the official one with its entries, crews and comments', async () => {
  const DB = new D1(),
    env = {DB};
  const community = communityGlen(DB);
  const result = await importPastedLmu(env as any, DISCORD_DEC_15, {timestamp: NOW});
  assert.equal(result.created, 1);
  assert.equal(result.merged, 1);
  assert.equal(result.conflicts, 0);
  const [race, ...others] = glenRaces(DB);
  assert.equal(others.length, 0);
  assert.equal(race.community_id, 'official');
  const start = JSON.parse(race.departures).find(d => d.startsAt === Date.parse('2026-12-19T13:00:00Z')).id;
  assert.deepEqual(
    {...DB.db.prepare("SELECT event_id,departure_id,community_id FROM registrations WHERE id='reg'").get()},
    {event_id: race.id, departure_id: start, community_id: community}
  );
  assert.equal(DB.db.prepare("SELECT departure_id FROM crews WHERE id='crew'").get().departure_id, start);
  assert.equal(DB.db.prepare("SELECT crew_id FROM crew_members WHERE registration_id='reg'").get().crew_id, 'crew');
  assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM event_feedback_messages WHERE event_id=?').get(race.id).n, 2);
  assert.equal(DB.db.prepare("SELECT event_id FROM notifications WHERE user_id='u1' AND kind='race_official'").get().event_id, race.id);
  // Replayed: nothing more to do.
  const again = await importPastedLmu(env as any, DISCORD_DEC_15, {timestamp: NOW + 60_000});
  assert.equal(again.merged + again.conflicts + again.created, 0);
});

test('A community race that differs is reported, and merges only when a manager says so', async () => {
  const DB = new D1(),
    env = {DB};
  communityGlen(DB, {starts: ['2026-12-17T13:00:00Z', '2026-12-19T13:00:00Z']});
  const result = await importPastedLmu(env as any, DISCORD_DEC_15, {timestamp: NOW});
  assert.equal(result.merged, 0);
  assert.equal(result.conflicts, 1);
  assert.equal(glenRaces(DB).length, 2);
  assert.equal((await importPastedLmu(env as any, DISCORD_DEC_15, {timestamp: NOW + 60_000})).conflicts, 0);
  const [report]: any[] = (await lmuSupervision(env as any)).conflicts;
  assert.equal(report.canApply, true);
  assert.equal(report.registrations, 1);
  assert.deepEqual(
    report.details.fields.map(item => item.field),
    ['starts']
  );
  assert.deepEqual(report.details.fields[0].local, [Date.parse('2026-12-17T13:00:00Z')]);
  await resolveLmuConflict(env as any, report.source_key, report.updated_at, 'apply', {at: NOW});
  const races = glenRaces(DB);
  assert.equal(races.length, 1);
  assert.equal(DB.db.prepare("SELECT event_id FROM registrations WHERE id='reg'").get().event_id, races[0].id);
  assert.equal((await lmuSupervision(env as any)).conflicts.length, 0);
});

test('A community race kept separate, private, or in a missing category is never merged by the sync', async () => {
  const kept = new D1();
  communityGlen(kept, {minutes: 240});
  await importPastedLmu({DB: kept as any} as any, DISCORD_DEC_15, {timestamp: NOW});
  const [report]: any[] = (await lmuSupervision({DB: kept as any} as any)).conflicts;
  assert.deepEqual(
    report.details.fields.map(item => item.field),
    ['durationMinutes']
  );
  await resolveLmuConflict({DB: kept as any} as any, report.source_key, report.updated_at, 'keep', {at: NOW});
  kept.db.prepare("UPDATE events SET duration_minutes=360,duration_hours=6 WHERE id='ev-comm'").run();
  assert.equal((await importPastedLmu({DB: kept as any} as any, DISCORD_DEC_15, {timestamp: NOW + 60_000})).merged, 0);
  assert.equal(glenRaces(kept).length, 2);

  const closed = new D1();
  communityGlen(closed, {type: 'private'});
  const result = await importPastedLmu({DB: closed as any} as any, DISCORD_DEC_15, {timestamp: NOW});
  assert.equal(result.merged + result.conflicts, 0);

  const missing = new D1();
  communityGlen(missing, {category: 'LMP3'});
  assert.equal((await importPastedLmu({DB: missing as any} as any, DISCORD_DEC_15, {timestamp: NOW})).merged, 0);
  const [blocked]: any[] = (await lmuSupervision({DB: missing as any} as any)).conflicts;
  assert.equal(blocked.canApply, false);
  assert.match(blocked.details.blocked, /LMP3/);
});

test('Courses Solo are open on dev and in production (Nathan 2026-12-22)', () => {
  assert.equal(lmuSoloAvailable({SITE_ENV: 'development'} as any), true);
  assert.equal(lmuSoloAvailable({SITE_ENV: 'production'} as any), true);
});

test('A report no longer true (race made private or started) cannot be merged', async () => {
  const DB = new D1(),
    env = {DB};
  communityGlen(DB, {minutes: 240});
  await importPastedLmu(env as any, DISCORD_DEC_15, {timestamp: NOW});
  const [report]: any[] = (await lmuSupervision(env as any)).conflicts;
  const apply = at => resolveLmuConflict(env as any, report.source_key, report.updated_at, 'apply', {at});
  await assert.rejects(apply(Date.parse('2026-12-19T14:00:00Z')), /a changé/);
  DB.db.prepare("UPDATE events SET event_type='private' WHERE id='ev-comm'").run();
  await assert.rejects(apply(NOW), /a changé/);
  assert.equal(glenRaces(DB).length, 2);
});

test('Two official races on the circuit the same weekend: the community race goes to the exact one', async () => {
  const DB = new D1(),
    env = {DB};
  await importPastedLmu(env as any, DISCORD_DEC_15, {timestamp: NOW});
  const exact = glenRaces(DB)[0].id;
  // A shorter Special Event on the Friday, listed first.
  DB.db
    .prepare(
      `INSERT INTO events(id,community_id,name,format,details,access,rounds,duration_hours,duration_minutes,event_type,circuit,schedule_pending,driver_change_required,categories,departures,created_by,created_at)
    VALUES('aa-special','official','4H','endurance','{}','open','[]',4,240,'special','watkins-glen',0,1,'["GT3"]',?,'system:lmu',1)`
    )
    .run(JSON.stringify([{id: 's1', date: '2026-12-18', time: '14:00', startsAt: Date.parse('2026-12-18T13:00:00Z')}]));
  DB.db.prepare("INSERT INTO lmu_imports(community_id,external_id,event_id) VALUES('official','lmu:special:x','aa-special')").run();
  communityGlen(DB);
  assert.equal((await mergeCommunityRaces(env as any, NOW)).merged, 1);
  assert.equal(DB.db.prepare("SELECT event_id FROM registrations WHERE id='reg'").get().event_id, exact);
});

test('Starts corrected by hand on an empty imported race are reported, not overwritten', async () => {
  const DB = new D1(),
    env = {DB};
  await importPastedLmu(env as any, DISCORD_DEC_15, {timestamp: NOW});
  const [race] = glenRaces(DB),
    starts = JSON.parse(race.departures);
  starts[0].startsAt += 60_000;
  DB.db.prepare('UPDATE events SET departures=? WHERE id=?').run(JSON.stringify(starts), race.id);
  const again = await importPastedLmu(env as any, DISCORD_DEC_15, {timestamp: NOW + 60_000});
  assert.equal(again.updated, 0);
  assert.equal(again.conflicts, 1);
  assert.equal(JSON.parse(glenRaces(DB)[0].departures)[0].startsAt, starts[0].startsAt);
  const [report]: any[] = (await lmuSupervision(env as any)).conflicts;
  assert.equal(report.details.fields[0].reason, 'manual');
});

test('A message that only says « None this week » empties the Weekly races', () => {
  const parsed = parseDiscordWeeklyMessage('Daily Race Schedule from: 22nd December 2026\n\n**Weekly Races (Solo)**\nNone this week', {
    publishedAt: NOW
  });
  assert.deepEqual(parsed.weeklySolo.sections, ['weekly']);
  assert.equal(parsed.weeklySolo.weekly.length, 0);
});

test('LMU sync rejects oversized chunked responses without buffering the whole body', async () => {
  const DB = new D1(),
    env = {DB};
  await saveLmuConfig(env as any, {enabled: true, sources: {weeklyScheduleUrl: 'https://lmu.example/weekly.json'}});
  let reads = 0,
    cancelled = false,
    calls = 0;
  const chunk = new Uint8Array(1_000_000);
  const result = await syncLmuEvents(env as any, {
    timestamp: NOW,
    mode: 'manual',
    fetchImpl: async () => {
      calls++;
      if (calls > 1) return new Response('', {status: 404});
      const stream = new ReadableStream({
        pull(controller) {
          reads++;
          if (reads > 20) controller.close();
          else controller.enqueue(chunk);
        },
        cancel() {
          cancelled = true;
        }
      });
      return new Response(stream, {status: 200, headers: {'Content-Type': 'application/json'}});
    }
  });
  assert.equal(cancelled, true, 'expected reader.cancel() to be called on overflow');
  assert.ok(reads <= 5, `expected stream to abort early, got ${reads}`);
  assert.equal(result.sources.news.status, 'unavailable');
  assert.ok(result.errors.some(err => /lemansultimate\.com/.test(err)));
});
