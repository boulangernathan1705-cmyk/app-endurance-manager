// « Annoncer ce que le bot va faire » (Administration → Discord): what saving these answers changes on the server, worked
// out before anything is sent. Read only: the setting, what the bot noted as made, and the server's channels as they are.
// server/recap-discord.ts and server/crew-discord.ts then do it, a few requests per pass.
import type {Community, Env, Form, Layout, Row} from './types.ts';
import {CATEGORY_NAMES, layoutPlan, parseCategories, parseLayout, wantedCategories} from './discord-layout.ts';
import {expectedCrews} from './discord-diagnostic.ts';
import {botRecapSettings, expectedRaceThreads, recapDestinations, validateDiscordLayout, weekPlan} from './recap-discord.ts';

type Act = 'create' | 'move' | 'remove';
type Thing = 'category' | 'channel' | 'thread' | 'voice';
interface Change {
  act: Act;
  thing: Thing;
  count: number;
}
export interface DiscordPlan {
  summary: string;
  details: string[];
  // What the pilots wrote and would lose: said apart, in colour.
  warning: string;
  changes: Change[];
}

const VERBS: Record<Act, string> = {create: 'créer', move: 'déplacer', remove: 'supprimer'};
const THINGS: Record<Thing, [string, string]> = {
  category: ['catégorie', 'catégories'],
  channel: ['salon', 'salons'],
  thread: ['fil de course', 'fils de course'],
  voice: ['vocal', 'vocaux']
};
const ACTS: Act[] = ['create', 'move', 'remove'],
  ORDER: Thing[] = ['category', 'channel', 'thread', 'voice'];
const joined = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} et ${list.at(-1)}` : list[0] || '');
const simOf = (row: Row) => (String(row.circuit || '').startsWith('iracing-') ? 'iracing' : 'lmu');
const NEW = 'new-';

function summaryOf(changes: Change[], notes: string[]) {
  const parts = ACTS.map(act => {
    const things = ORDER.map(thing => {
      const count = changes.filter(item => item.act === act && item.thing === thing).reduce((sum, item) => sum + item.count, 0);
      return count ? `${count} ${THINGS[thing][count > 1 ? 1 : 0]}` : '';
    }).filter(Boolean);
    return things.length ? `${VERBS[act]} ${joined(things)}` : '';
  }).filter(Boolean);
  if (!parts.length) return notes.length ? 'Aucun salon ne bouge.' : 'Rien ne bouge sur ton serveur.';
  return `Le bot va ${joined(parts)}.${changes.some(item => item.act === 'remove') ? '' : ' Rien n’est supprimé.'}`;
}

// input: the answers of the page (checked as when saving), or null for « Tout retirer ».
export async function discordPlan(env: Env, community: Community, input: Form | null, timestamp = Date.now()): Promise<DiscordPlan> {
  const destinations = await recapDestinations(env, community);
  const saved = await botRecapSettings(env, community),
    mine = saved?.guild_id === community.discordGuildId ? saved : null;
  const settings: Row | null = input ? {...(await validateDiscordLayout(env, community, input, destinations)), enabled: 1} : null;
  const before = mine && mine.enabled !== 0 ? parseLayout(mine.layout) : null,
    after: Layout | null = settings ? parseLayout(settings.layout) : null;
  const named = new Map(destinations.map((item): [string, Row] => [String(item.id), item]));
  const changes: Change[] = [],
    details: string[] = [],
    notes: string[] = [];
  const add = (act: Act, thing: Thing, count: number, detail = '') => {
    if (!count) return;
    changes.push({act, thing, count});
    if (detail) details.push(detail);
  };

  // The bot's categories still on the server; those to make stand in for themselves.
  const cats = Object.fromEntries(Object.entries(parseCategories(mine?.bot_categories)).filter(([, id]) => named.has(String(id))));
  const wanted = wantedCategories(after),
    next: Record<string, string> = Object.fromEntries(wanted.map(key => [key, String(cats[key] || NEW + key)]));
  const under = (id?: string) => (!id || id === 'top' ? 'en haut du serveur' : `sous « ${named.get(id)?.name || 'une catégorie'} »`);
  for (const key of wanted) {
    const [at, old, copy, copied] =
      key === 'pit'
        ? [after?.pitAt, before?.pitAt, after?.pitCopy, before?.pitCopy]
        : [after?.under, before?.under, after?.copy, before?.copy];
    const name = `« ${CATEGORY_NAMES[key]} »`;
    if (!cats[key]) add('create', 'category', 1, `${name} est créée ${under(at)}.`);
    else {
      if (before && at !== old) add('move', 'category', 1, `${name} passe ${under(at)}.`);
      if (before && Boolean(copy) !== Boolean(copied))
        notes.push(`${name} devient ${copy ? `privée comme « ${named.get(String(at))?.name || ''} »` : 'publique'}.`);
    }
  }
  for (const key of Object.keys(cats))
    if (!wanted.includes(key))
      add('remove', 'category', 1, `« ${CATEGORY_NAMES[key] || named.get(String(cats[key]))?.name} » est supprimée.`);

  // The week's channels: kept where their place is the same, made again elsewhere otherwise.
  const rows =
    (
      await env.DB.prepare(
        `SELECT p.*, e.circuit FROM discord_recap_publications p LEFT JOIN events e ON e.id=p.event_id
    WHERE p.community_id=? AND p.guild_id=? AND p.closed_at IS NULL AND (p.channel_id IS NOT NULL OR p.category_id IS NOT NULL)`
      )
        .bind(community.id, community.discordGuildId)
        .all()
    ).results || [];
  const week = new Map(rows.filter(row => String(row.event_id).startsWith('week:')).map(row => [String(row.event_id).slice(5), row])),
    races = rows.filter(row => !String(row.event_id).startsWith('week:'));
  const plan = settings ? weekPlan(env, community, settings, next) : [],
    keys = new Map(plan.map(entry => [entry.kind, entry.key]));
  const isOwn = (row: Row) => row.channel_id && row.category_id && !String(row.category_id).startsWith('in:') && named.has(row.channel_id);
  const kept = new Set([...week.values()].filter(isOwn).map(row => row.category_id));
  const gone = new Map<string, string[]>();
  for (const [kind, row] of week)
    if (isOwn(row) && !plan.some(entry => entry.key === row.category_id))
      gone.set(row.channel_id, [...(gone.get(row.channel_id) || []), kind]);
  const place = (destination: string) => {
    if (destination.startsWith(NEW)) return `dans « ${CATEGORY_NAMES[destination.slice(NEW.length)]} »`;
    const target = named.get(destination);
    return target?.type === 0 ? `juste sous # ${target.name}` : `dans « ${target?.name || ''} »`;
  };
  const made = new Set<string>();
  for (const entry of plan) {
    if (made.has(entry.key) || kept.has(entry.key)) continue;
    made.add(entry.key);
    if (entry.inside) {
      if (![...week.values()].some(row => row.category_id === entry.key))
        notes.push(`Le bot écrit dans # ${named.get(entry.destination)?.name || ''}.`);
      continue;
    }
    const kinds = plan.filter(item => item.key === entry.key).map(item => item.kind.split(':')[0]);
    const old = [...gone].find(([, was]) => was.some(kind => kinds.includes(kind.split(':')[0])));
    if (old) {
      gone.delete(old[0]);
      add('move', 'channel', 1, `# ${entry.channel} est refait ${place(entry.destination)}.`);
    } else add('create', 'channel', 1, `# ${entry.channel} est créé ${place(entry.destination)}.`);
  }
  for (const id of gone.keys()) add('remove', 'channel', 1, `# ${named.get(id)?.name} est supprimé.`);

  // The races' threads go with the channel they are in, and are opened again in the new one.
  const threads = races.filter(row => row.in_thread && row.channel_id);
  let again = 0,
    lost = 0;
  for (const row of threads) {
    const sim = simOf(row),
      key = keys.get(sim);
    if (!after || (after.sims !== 'all' && after.sims !== sim)) lost++;
    else if (key && key !== week.get(sim)?.category_id) again++;
    else if (!key && !String(week.get(sim)?.category_id || '').startsWith('in:')) lost++;
  }
  const expected = settings ? await expectedRaceThreads(env, community, settings, timestamp) : [];
  add('create', 'thread', expected.filter(race => keys.has(simOf(race)) && !threads.some(row => row.event_id === race.id)).length);
  add('move', 'thread', again);
  add('remove', 'thread', lost);
  // A setting made before: one category per race, its channel in it.
  const old = races.filter(row => !row.in_thread && row.category_id && named.has(row.category_id));
  add('remove', 'category', old.length, old.length ? 'Les catégories des courses laissent la place aux fils.' : '');

  // The crews' voices.
  const voices =
    (
      await env.DB.prepare(
        `SELECT d.voice_id,d.parent_id,e.circuit FROM crew_discord d LEFT JOIN crews c ON c.id=d.crew_id LEFT JOIN events e ON e.id=c.event_id
    WHERE d.community_id=? AND d.closed_at IS NULL AND d.voice_id IS NOT NULL`
      )
        .bind(community.id)
        .all()
    ).results || [];
  const category = after ? layoutPlan(after, next).voiceCategory : null;
  const shown = (sim: string) => Boolean(after?.voices) && (after?.sims === 'all' || after?.sims === sim);
  const parent = (sim: string) => (after?.mode === 'events' && after.split && next[sim]) || category || null;
  add('move', 'voice', voices.filter(row => shown(simOf(row)) && (row.parent_id || null) !== parent(simOf(row))).length);
  const closed = voices.filter(row => !shown(simOf(row))).length;
  add('remove', 'voice', closed, closed ? 'Un vocal occupé attend d’être vide.' : '');
  if (after?.voices)
    add('create', 'voice', (await expectedCrews(env, community, timestamp)).filter(crew => !crew.channelId && shown(crew.sim)).length);

  // What only writes in a channel already there.
  const writes = (what: string, now?: string, was?: string) => {
    if ((now || '') === (was || '')) return;
    notes.push(now ? `${what} dans # ${named.get(now)?.name || ''}.` : `${what} : le bot arrête.`);
  };
  writes('Affiche du jour', after?.announce, before?.announce);
  writes('Demandes d’équipage', after?.requests, before?.requests);
  const calls = (layout: Layout | null) => (layout ? String(layout.calls || 'thread') : 'off');
  if (before && calls(after) !== calls(before))
    notes.push(
      calls(after) === 'off'
        ? 'Recherche de pilotes : le bot arrête.'
        : `Recherche de pilotes dans ${calls(after) === 'thread' ? 'le fil de la course' : `# ${named.get(calls(after))?.name || ''}`}.`
    );
  if (after?.calendarPing && (after.calendarPing.day !== before?.calendarPing?.day || after.calendarPing.time !== before.calendarPing.time))
    notes.push('Un message préviendra @everyone du calendrier, une fois par semaine.');

  const pilots = again + lost;
  return {
    summary: summaryOf(changes, notes),
    details: [...details, ...notes],
    warning: !pilots
      ? ''
      : `Ce que les pilotes ont écrit dans ${pilots > 1 ? `les ${pilots} fils de course` : 'le fil de course'} sera perdu${again ? ' : le bot rouvre des fils vides' : ''}.`,
    changes
  };
}
