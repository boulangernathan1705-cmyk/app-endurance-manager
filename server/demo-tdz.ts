// The development site only (Nathan 2026-12-22): weeks like those of the TDZ, all fictional, to try the site on. Written
// straight into the community, so nobody is notified and nothing goes to Discord. Made again or taken out, only its
// own rows go: what the organisers create themselves stays.
import type {Community, Env, Row, Statement} from './types.ts';
import {fail, id, now} from './core.ts';
import {DEMO_USER, literal, parisDay, start} from './demo.ts';

const PILOTS = [
  'Alex Moreau',
  'Léa Fontaine',
  'Tom Weber',
  'Sara Lopes',
  'Nico Varga',
  'Jules Martin',
  'Eva Kowal',
  'Rafa Ortiz',
  'Hugo Leclair',
  'Maya Chen',
  'Ben Carter',
  'Yann Duret',
  'Inès Roy',
  'Paul Novak',
  'Zoé Lambert',
  'Marc Olsen',
  'Lina Petit',
  'Théo Garnier',
  'Ana Silva',
  'Loïc Perrin',
  'Nora Lind',
  'Karl Meyer',
  'Emma Rossi',
  'Sam Dubois'
];
const STREAM = {streamTime: '20:00', streamEnd: '23:30'};
// One race of 90 min, as they usually run them.
const long = (circuit: string, more: Row = {}) => ({
  circuit,
  durationMinutes: 90,
  categories: [],
  practice: 20,
  qualifying: 10,
  weather: 'random',
  ...more
});
const short = (circuit: string, more: Row = {}) => ({
  circuit,
  durationMinutes: 35,
  categories: [],
  practice: 5,
  qualifying: 10,
  weather: 'random',
  ...more
});

// The six weeks, Monday first: three behind, this one, two ahead. After them the planning is empty.
const WEEKS = [-3, -2, -1, 0, 1, 2];
const pick = <T>(list: T[], week: number): T => list[(week + 3) % list.length];
function weekOf(week: number): Row[] {
  const iracing = pick(
      [
        ['DAYTONA Road', 'GT3'],
        ['WATKINS GLEN', 'LMP3'],
        ['LEDENON', 'FF1600']
      ],
      week
    ),
    evo = pick(
      [
        ['NURBURGRING GP', 'DTM'],
        ['MONZA', 'GT4'],
        ['BRANDS HATCH', 'Road cars']
      ],
      week
    );
  const [first, second] = pick(
      [
        ['imola', 'monza'],
        ['spa', 'silverstone'],
        ['portimao', 'fuji']
      ],
      week
    ),
    training = pick(['spa', 'le-mans', 'bahrain'], week);
  const rally = {
    name: 'BOUBOULES RALLY',
    sim: 'acrally',
    capacity: 16,
    minutes: 60,
    rounds: [{circuit: 'ALÉATOIRE', durationMinutes: 60, categories: [], capacity: 16, weather: 'random', car: 'Tirage au sort'}],
    details: {
      type: 'BOULOULES',
      note: 'Deux passages',
      ...STREAM,
      rallyHost: 'Alex Moreau',
      rallyCarMode: 'car',
      rallyStages: ['ALÉATOIRE'],
      rallyEstimatedMinutes: 60
    }
  };
  const kart = {
    name: 'BOUBOULES AMS2',
    sim: 'ams2',
    minutes: 30,
    rounds: [
      {circuit: 'GRANJA VIANA', durationMinutes: 15, categories: [], practice: 0, qualifying: 15, weather: 'random', category: 'KART GX390'}
    ],
    details: {type: 'BOULOULES', note: 'Karting puis stock-cars', ...STREAM}
  };
  const gridfest = {
    name: 'GRIDFEST LMU',
    sim: 'lmu',
    capacity: 30,
    minutes: 85,
    categories: ['GT3'],
    rounds: [{circuit: 'le-mans', durationMinutes: 60, categories: ['GT3'], practice: 15, qualifying: 10}],
    details: {
      type: 'Gridfest',
      ...STREAM,
      streamers: ['Alpha', 'Bravo'].map(name => ({id: id(), name, capacity: 15, twitchUrl: '', logoUrl: ''}))
    }
  };
  return [
    {
      day: 0,
      name: 'OPEN iRACING',
      sim: 'iracing',
      minutes: 120,
      rounds: [long(iracing[0], {category: iracing[1]})],
      details: {type: 'OPEN', ...STREAM}
    },
    {day: 1, name: 'OPEN AC EVO', sim: 'ace', minutes: 120, rounds: [long(evo[0], {category: evo[1]})], details: {type: 'OPEN', ...STREAM}},
    {
      day: 2,
      name: 'OPEN LMU',
      sim: 'lmu',
      minutes: 100,
      categories: ['LMP2 ELMS', 'GT3', 'Hypercar'],
      rounds: [short(first, {categories: ['LMP2 ELMS', 'GT3']}), short(second, {categories: ['Hypercar']})],
      details: {type: 'OPEN', ...STREAM}
    },
    {
      day: 3,
      name: "SAFE'S RACE",
      sim: 'lmu',
      access: 'safe',
      minutes: 120,
      rounds: [long('random', {randomCategory: true})],
      details: {type: 'SAFE', ...STREAM}
    },
    {
      day: 4,
      name: 'TRAINING LMU',
      sim: 'lmu',
      time: '20:00',
      minutes: 150,
      categories: ['GT3'],
      rounds: [{circuit: training, durationMinutes: 150, categories: ['GT3']}],
      details: {type: 'TONDEUZ TRAINING'}
    },
    {day: 5, ...pick([kart, rally], week)},
    ...pick<Row[]>(
      [
        [{day: 6, ...gridfest}],
        [
          {
            day: 6,
            name: '6h de Spa',
            format: 'endurance',
            time: '15:00',
            minutes: 360,
            circuit: 'spa',
            categories: ['Hypercar', 'GT3'],
            rounds: [],
            details: {}
          }
        ],
        [
          {
            day: 6,
            name: 'Discussion et setups',
            sim: 'stream',
            minutes: 120,
            rounds: [{circuit: 'Discussion', durationMinutes: 120}],
            details: {type: '', streamTime: '21:00', streamEnd: '23:00'}
          }
        ]
      ],
      week
    )
  ];
}

function clear(env: Env, community: string) {
  const events = 'SELECT id FROM events WHERE community_id=? AND created_by=?';
  return [
    ...[
      `DELETE FROM crew_members WHERE crew_id IN (SELECT id FROM crews WHERE event_id IN (${events}))`,
      `DELETE FROM crews WHERE event_id IN (${events})`,
      `DELETE FROM registrations WHERE event_id IN (${events})`,
      'DELETE FROM events WHERE community_id=? AND created_by=?'
    ].map(sql => env.DB.prepare(sql).bind(community, DEMO_USER)),
    // A fictional pilot an organiser entered in a race of theirs stays with it.
    env.DB.prepare(
      'DELETE FROM participants WHERE community_id=? AND created_by=? AND NOT EXISTS (SELECT 1 FROM registrations r WHERE r.participant_id=participants.id)'
    ).bind(community, DEMO_USER)
  ];
}

export async function removeTdzCopy(env: Env, community: Community) {
  await env.DB.batch(clear(env, community.id));
  return {events: 0};
}
export async function fillTdzCopy(env: Env, community: Community) {
  const modules = community.modules || {};
  // The development communities are linked to a real server: with a Discord module on, these races would be posted there.
  if (modules.discordWeekly === true || modules.raceReminders === true || modules.crewChannels === true)
    fail(409, 'Coupe d’abord les modules Discord de cette communauté.');
  const cid = community.id,
    time = now(),
    statements: Statement[] = clear(env, cid),
    rows: Record<string, string[]> = {participants: [], events: [], registrations: []};
  const add = (table: string, ...values: any[]) => rows[table].push(`(${values.map(literal).join(',')})`);
  const pilots = PILOTS.map(name => ({name, id: id()}));
  for (const pilot of pilots) add('participants', pilot.id, pilot.name, `demo-${pilot.id}`, DEMO_USER, time, cid);
  const monday = -((new Date(`${parisDay(0)}T12:00:00Z`).getUTCDay() + 6) % 7);
  let count = 0;
  for (const week of WEEKS)
    for (const event of weekOf(week)) {
      const eventId = id(),
        departure = {id: id(), ...start(monday + week * 7 + event.day, event.time || '21:00')};
      add(
        'events',
        eventId,
        event.name,
        Math.ceil(event.minutes / 60),
        event.minutes,
        'private',
        event.circuit || event.rounds[0].circuit,
        event.format || 'solo',
        event.access || 'open',
        event.capacity || null,
        JSON.stringify(event.rounds),
        JSON.stringify(event.categories || []),
        JSON.stringify([departure]),
        event.sim || null,
        JSON.stringify(event.details),
        DEMO_USER,
        time + count,
        cid
      );
      // From 6 to 17 entries, fewer the further away the race is; nobody enters a stream without a race.
      const entries = event.sim === 'stream' ? 0 : Math.max(6, 17 - ((count * 5) % 7) - Math.max(0, week) * 4);
      for (let place = 0; place < entries; place++) {
        const pilot = pilots[(count * 7 + place) % pilots.length],
          regId = id(),
          endurance = event.format === 'endurance',
          lmu = event.sim === 'lmu';
        const category = endurance
          ? event.categories[place % event.categories.length]
          : !lmu
            ? ''
            : event.categories?.length === 1
              ? event.categories[0]
              : '*';
        const choices = lmu
          ? event.rounds.map((round: Row) => ({
              category: round.categories.length === 1 ? round.categories[0] : '*',
              cars: [],
              carAny: true
            }))
          : [];
        const streamer = event.details.streamers?.[place % 2];
        add(
          'registrations',
          regId,
          eventId,
          departure.id,
          `demo-${regId}`,
          pilot.name,
          pilot.name.toLocaleLowerCase('fr-FR'),
          category,
          1,
          'whole',
          time + place,
          pilot.id,
          JSON.stringify(choices),
          streamer?.id || null,
          streamer ? Math.floor(place / 2) + 1 : null,
          cid
        );
      }
      count++;
    }
  const columns: Record<string, string> = {
    participants: 'id,name,guest_hash,created_by,created_at,community_id',
    events:
      'id,name,duration_hours,duration_minutes,event_type,circuit,format,access,capacity,rounds,categories,departures,sim,details,created_by,created_at,community_id',
    registrations:
      'id,event_id,departure_id,guest_hash,name,name_key,category,car_any,status,created_at,participant_id,round_choices,streamer_id,streamer_order,community_id'
  };
  statements.push(env.DB.prepare("INSERT OR IGNORE INTO users(id,name,role,created_at) VALUES(?, 'Démo', 'organizer', 0)").bind(DEMO_USER));
  // Parents before children; a statement stays well under what D1 accepts (100 KB).
  for (const table of ['participants', 'events', 'registrations'])
    for (let from = 0; from < rows[table].length; from += 100)
      statements.push(env.DB.prepare(`INSERT INTO ${table}(${columns[table]}) VALUES ${rows[table].slice(from, from + 100).join(',')}`));
  await env.DB.batch(statements);
  return {events: count};
}
