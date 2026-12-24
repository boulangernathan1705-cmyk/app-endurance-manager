// « Discord »: what is set for each thing the bot does, with the message the pilots see.
import type {Row} from '../types.ts';
import {esc} from '../space-ui.ts';
import {
  BOT_NAMES,
  PING_DAYS,
  SIM_NAMES,
  TASKS,
  apart,
  botCategories,
  eventChannel,
  eventsPlace,
  showsEvents,
  simsOf,
  type Task
} from './discord-answers.ts';

const quoted = (keys: string[]) => keys.map(key => `« ${BOT_NAMES[key]} »`).join(' et ');
const field = (label: string, control: string, help = '') =>
  `<label class="sp-field"><span>${label}</span>${control}${help ? `<small>${help}</small>` : ''}</label>`;
const pills = (name: string, legend: string, value: unknown, options: [string, string][], help = '') =>
  `<fieldset class="sp-pills"><legend>${legend}</legend>${options.map(([key, label]) => `<label class="sp-pill"><input type="radio" name="${name}" value="${key}" ${String(value) === key ? 'checked' : ''}>${label}</label>`).join('')}${help ? `<small>${help}</small>` : ''}</fieldset>`;
const toggle = (name: string, title: string, text: string, on: unknown) =>
  `<label class="sp-switch-row"><span><strong>${title}</strong><small>${text}</small></span><span class="admin-switch"><input type="checkbox" role="switch" name="${name}" ${on ? 'checked' : ''}><i aria-hidden="true"></i></span></label>`;
const warning = (text: string) => `<p class="sp-status">${text}</p>`;

// Where to click on Discord when a right is missing (the invitation only gives server-wide rights).
const rightsIn = (what: string, missing: unknown) =>
  warning(
    `Le bot n’a pas ses droits ici. Sur Discord : clic droit sur ${what} › Modifier › Permissions › « + » › Endurance Manager, puis coche ${esc(((missing as string[]) || []).join(', '))}. Ensuite, « Relire mes salons ».`
  );
const canWrite = (item: Row) =>
  (item.announceMissing || []).filter((right: string) => !['Mentionner @everyone', 'Voir les anciens messages'].includes(right));

// The server as on Discord: the channels without category, then each category followed by its channels.
function ordered(places: Row[], types: number[]) {
  const byPosition = (a: Row, b: Row) => (a.position || 0) - (b.position || 0),
    texts = places.filter(item => types.includes(item.type)).sort(byPosition);
  return [
    ...texts.filter(item => !item.parentId),
    ...places
      .filter(item => item.type === 4)
      .sort(byPosition)
      .flatMap(category => [category, ...texts.filter(item => item.parentId === category.id)])
  ];
}

export function panelMarkup(task: Task, answers: Row, all: Row[] | null, message: string, notes = '') {
  const places = ordered(all || [], [0]),
    channels = ordered(all || [], [0, 5]).filter(item => item.type !== 4);
  const option = (value: string, label: string, current: unknown) =>
    `<option value="${esc(value)}" ${value === String(current || '') ? 'selected' : ''}>${label}</option>`;
  // A channel no longer read on Discord stays chosen.
  const known = (value: unknown, html: string) =>
    value && !html.includes(' selected>') ? `<option value="${esc(value)}" selected>Choix enregistré</option>${html}` : html;
  const noRights = (ready: unknown) => (ready === false ? ' · le bot n’a pas ses droits' : '');
  const channel = (name: string, value: string, none: string, list = channels, ready: (item: Row) => boolean = () => true) =>
    `<select name="${name}">${known(value, `${option('', none, value)}${list.map(item => option(item.id, `# ${esc(item.name)}${noRights(ready(item))}`, value)).join('')}`)}</select>`;
  // A place for the week's messages: a channel, just below one, or the bot's own category.
  const place = (name: string, value: string, bots: [string, string][], extra = '') =>
    `<select name="${name}">${known(
      value,
      `${option('', 'Ne pas afficher', value)}${extra}${bots.map(([key, label]) => option(key, `Dans « ${label} », créée par le bot`, value)).join('')}<optgroup label="Dans ce salon">${places
        .filter(item => item.type === 0)
        .map(item => option(`in:${item.id}`, `# ${esc(item.name)}${noRights(item.insideReady)}`, value))
        .join(
          ''
        )}</optgroup><optgroup label="Dans un nouveau salon, juste sous">${places.map(item => option(item.id, `${item.type === 0 ? '#' : '📁'} ${esc(item.name)}${noRights(item.ready)}`, value)).join('')}</optgroup>`
    )}</select>`;
  const placeHelp = (value: string) => {
    const inside = value?.startsWith('in:'),
      chosen = places.find(item => item.id === (inside ? value.slice(3) : value));
    if (!chosen || (inside ? chosen.insideReady : chosen.ready) !== false) return '';
    if (inside) return rightsIn(`# ${esc(chosen.name)}`, chosen.insideMissing);
    const category = chosen.type === 4 ? chosen.name : chosen.parentName;
    return rightsIn(category ? `la catégorie « ${esc(category)} »` : 'ton serveur', chosen.missing);
  };
  const category = (name: string, value: string, rights = false) =>
    `<select name="${name}">${known(
      value,
      `${option('top', 'Le haut du serveur', value || 'top')}${places
        .filter(item => item.type === 4)
        .map(item => option(item.id, `${esc(item.name)}${item.private ? ' · privée' : ''}${rights ? noRights(item.ready) : ''}`, value))
        .join('')}`
    )}</select>`;
  // Below a private category, the bot's own one is private like it or open to all: the admins choose.
  const privacy = (name: string, at: string, what: string, copied: unknown) => {
    const chosen = places.find(item => item.id === at && item.type === 4);
    if (!chosen?.private) return '';
    return pills(
      name,
      'Qui la voit',
      copied ? 'private' : 'public',
      [
        ['private', `Comme « ${esc(chosen.name)} »`],
        ['public', 'Tout le serveur']
      ],
      copied ? `Seuls ceux qui voient « ${esc(chosen.name)} » verront ${what}.` : `Tout le serveur verra ${what}.`
    );
  };
  const own = answers.mode === 'events',
    sims = simsOf(answers),
    head = (text: string) => `<div class="sp-panel-head"><h2>${TASKS[task].name}</h2><p class="sp-muted">${text}</p></div>`;

  const panels: Record<Task, () => string> = {
    fils() {
      const cats = botCategories(answers),
        weeks: [string, string][] = apart(answers) ? sims.map(sim => [sim, `Courses ${SIM_NAMES[sim]}`]) : [['all', 'Salon']];
      return `${head('Un message chaque lundi à 7h30, puis un fil par course avec ses équipages.')}
        ${pills('mode', 'Où le bot écrit', answers.mode, [
          ['general', 'Dans tes salons'],
          ['events', 'Dans sa propre catégorie']
        ])}
        ${pills('sims', 'Courses', answers.sims, [
          ['all', 'LMU et iRacing'],
          ['lmu', 'LMU'],
          ['iracing', 'iRacing']
        ])}
        ${
          answers.sims === 'all'
            ? pills('split', own ? 'Catégories' : 'Salons', answers.split ? 'apart' : 'together', [
                ['together', 'Ensemble'],
                ['apart', 'Séparés par simu']
              ])
            : ''
        }
        ${own ? '' : `<div class="sp-fields">${weeks.map(([key, label]) => field(label, place(`week-${key}`, answers.week?.[key] || '', [['bot', BOT_NAMES[key === 'all' ? 'main' : key]]]))).join('')}</div>${weeks.map(([key]) => placeHelp(answers.week?.[key] || '')).join('')}`}
        ${cats.length ? `${field(`Placer ${quoted(cats)} sous`, category('under', answers.under || 'top'))}${privacy('copy', answers.under, quoted(cats), answers.copy)}` : ''}`;
    },
    cal() {
      const value = eventsPlace(answers),
        bots: [string, string][] = apart(answers) ? sims.map(sim => [`bot-${sim}`, BOT_NAMES[sim]]) : [['bot', BOT_NAMES.main]];
      return `${head('Tes events de la semaine, à jour tout seuls. La semaine tourne le lundi à 7h30.')}
        ${own ? toggle('showEvents', `# ${eventChannel()}`, 'Dans la catégorie du bot.', answers.showEvents) : `${field('Salon', place('events', value, bots, option('same', 'Avec les courses de la semaine', value)))}${placeHelp(value)}`}
        ${
          showsEvents(answers)
            ? `<div class="sp-fields">${field('Prévenir @everyone', `<select name="calendarPingDay">${option('', 'Non', answers.calendarPingDay)}${PING_DAYS.map((day, index) => option(String(index + 1), `Le ${day.toLowerCase()}`, answers.calendarPingDay)).join('')}</select>`)}${answers.calendarPingDay ? field('À', `<input type="time" name="calendarPingTime" required value="${esc(answers.calendarPingTime || '08:00')}">`) : ''}</div>`
            : ''
        }`;
    },
    voc() {
      const existing = answers.pit === 'existing',
        chosen = places.find(item => item.id === answers.pitAt);
      return `${head('Un vocal par équipage, ouvert le lundi de la course, retiré 2 h après.')}
        ${toggle('voices', 'Ouvrir les vocaux', own ? 'Juste sous les fils de course.' : 'Rangés par simu, puis par date.', answers.voices)}
        ${
          answers.voices && !own
            ? `${pills('pit', 'Où', existing ? 'existing' : 'bot', [
                ['bot', `« ${BOT_NAMES.pit} », créée par le bot`],
                ['existing', 'Une catégorie à toi']
              ])}
              ${field(existing ? 'Catégorie' : `Placer « ${BOT_NAMES.pit} » sous`, category('pitAt', answers.pitAt || 'top', existing))}
              ${existing ? (chosen?.ready === false ? rightsIn(`la catégorie « ${esc(chosen.name)} »`, chosen.missing) : '') : privacy('pitCopy', answers.pitAt, `« ${BOT_NAMES.pit} »`, answers.pitCopy)}`
            : ''
        }
        ${toggle('reminders', 'Rappels avant le départ', answers.voices ? 'La veille et 1 h avant, dans le vocal et la cloche du site.' : 'La veille, dans la cloche du site.', answers.reminders)}`;
    },
    aff() {
      const value = answers.announce || '',
        chosen = channels.find(item => item.id === value);
      return `${head('Chaque matin de course à 7h30. @everyone seulement les jours de stream.')}
        ${field(
          'Salon',
          channel('announce', value, 'Ne pas publier', channels, item => item.announceReady !== false)
        )}
        ${chosen?.announceReady === false ? rightsIn(`# ${esc(chosen.name)}`, chosen.announceMissing) : ''}
        ${
          value
            ? `<div class="sp-fields">${field('Lien du stream', `<input type="url" name="stream" inputmode="url" maxlength="300" placeholder="https://twitch.tv/…" value="${esc(answers.stream || '')}">`, 'Facultatif.')}${field('Nom du streamer', `<input name="streamName" maxlength="80" value="${esc(answers.streamName || '')}">`, 'Affiché dans « En direct avec… ».')}</div>`
            : ''
        }
        <div class="sp-try">${field(
          'Voir une affiche d’essai',
          channel(
            'announcementTestChannel',
            '',
            'Choisir un salon',
            channels.filter(item => item.type === 0)
          ),
          'Un jour de stream inventé, sans prévenir personne.'
        )}<button type="button" class="sp-button" data-discord-try>Envoyer</button></div><p class="sp-status" data-try-status role="status"></p>`;
    },
    dem() {
      const value = answers.requests || '',
        chosen = channels.find(item => item.id === value),
        missing = chosen ? canWrite(chosen) : [];
      return `${head('Chaque demande faite sur le site, pour tes responsables. Sans ping.')}
        ${field(
          'Salon',
          channel(
            'requests',
            value,
            'Seulement dans la cloche du site',
            channels.filter(item => item.type === 0),
            item => !canWrite(item).length
          )
        )}
        ${missing.length ? rightsIn(`# ${esc(chosen!.name)}`, missing) : ''}`;
    },
    cher() {
      const value = answers.calls || 'thread',
        chosen = channels.find(item => item.id === value),
        missing = chosen ? canWrite(chosen) : [],
        texts = channels.filter(item => item.type === 0);
      return `${head('Quand un équipage a un trou, tes responsables l’envoient depuis Équipages. Sans ping.')}
        ${field(
          'Où',
          `<select name="calls">${known(value, `${option('thread', 'Dans le fil de la course', value)}${option('off', 'Ne pas publier', value)}<optgroup label="Dans un salon">${texts.map(item => option(item.id, `# ${esc(item.name)}${noRights(!canWrite(item).length)}`, value)).join('')}</optgroup>`)}</select>`,
          value === 'thread'
            ? 'Le bot ouvre le fil s’il n’existe pas encore.'
            : value === 'off'
              ? ''
              : 'Un message par recherche, avec son fil.'
        )}
        ${missing.length ? rightsIn(`# ${esc(chosen!.name)}`, missing) : ''}`;
    }
  };
  return `<button type="button" class="sp-button is-quiet sp-panel-close" data-discord-close>Fermer</button>${panels[task]()}${notes}${message ? `<div class="sp-message"><h3>Ce que tes pilotes voient</h3>${message}</div>` : ''}`;
}

/* ---------- The message ---------- */
const ICON = '/images/app-icon-192.png';
const card = (body: string, avatar: string) =>
  `<div class="sp-discord" translate="no"><img src="${esc(avatar)}" alt=""><div><p><b>Endurance Manager</b> <i>APP</i></p>${body}</div></div>`;
const embedText = (value: unknown) =>
  esc(
    String(value || '')
      .replace(/<t:(\d+):[A-Za-z]>/g, (_, unix) =>
        new Date(Number(unix) * 1000).toLocaleString('fr-FR', {timeZone: 'Europe/Paris', dateStyle: 'medium', timeStyle: 'short'})
      )
      .replace(/<#(?:\d+|new-\w+)>/g, '# fil de la course')
      .replace(/\*\*/g, '')
  ).replace(/&lt;:em_([a-z0-9_]+):\d+&gt;/g, '<img src="/images/discord-emojis/$1.png" width="18" height="18" alt="">');
const EXAMPLES: Record<Task, string> = {
  fils: '<strong>🏎️ 6h de Spa</strong><span>📅 samedi 26 décembre · 15h et 21h</span><b>Équipages</b><span>🟩 Équipage A · Alex, Léa, Tom\n🟩 Équipage B · Sara, Nico</span><u>S’inscrire</u>',
  cal: '<strong>🗓️ Cette semaine</strong><span>mercredi 20h30 · Monza\ndimanche 19h · Fuji</span><u>S’inscrire</u>',
  voc: '<strong>Départ dans 1 heure</strong><span>6h de Spa · Équipage A\nAlex, Léa, Tom</span><u>Voir sur le site</u>',
  aff: '<strong>Aujourd’hui</strong><span>15h · 6h de Spa · 2 équipages\n20h30 · Event GT3 à Monza</span><u>S’inscrire</u>',
  dem: '<strong>🙋 Jules cherche un équipage</strong><span>6h de Spa · 15h · GT3</span><u>Voir la demande</u>',
  cher: '<strong>🙋 Équipage B cherche un pilote</strong><span>6h de Spa · 🏎️ LMU\n🟢 Sam. 26 déc. · 15h00\n🕔 À couvrir : 19h00–21h30\n🚗 BMW M4 LMGT3 · LMGT3\n👥 Sara, Nico</span><u>Je peux rouler</u>'
};
// The real message of the week when the server gave it (previews: /api/community/recap/preview), else an example.
export function messageMarkup(task: Task, previews: Row[], avatar = '') {
  const real =
    task === 'fils'
      ? previews.find(item => !String(item.eventId || '').startsWith('week:')) ||
        previews.find(item => !String(item.eventId).includes('calendar'))
      : task === 'cal'
        ? previews.find(item => String(item.eventId).startsWith('week:calendar'))
        : null;
  const embeds: Row[] = real?.payload?.embeds || [];
  if (!embeds.length) return card(`<div class="sp-embed">${EXAMPLES[task]}</div>`, avatar || ICON);
  return card(
    embeds
      .map(
        embed =>
          `<div class="sp-embed"><strong>${embedText(embed.title)}</strong><span>${embedText(embed.description)}</span>${(embed.fields || []).map((item: Row) => `<b>${embedText(item.name)}</b><span>${embedText(item.value)}</span>`).join('')}</div>`
      )
      .join(''),
    avatar || ICON
  );
}
