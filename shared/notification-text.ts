// What a notification says and where it leads: the bell (front/notifications.ts), the private message on Discord and the
// notification of a phone or computer (server/alerts.ts) all say the same thing.
export interface Notice {
  kind: string;
  eventId?: string | null;
  createdAt?: number;
  read?: boolean;
  eventName?: string;
  game?: string;
  startsAt?: number;
  tbd?: boolean;
  departureId?: string;
  pilot?: string;
  // The sign-ups of a race, on one line: the two latest pilots, and how many more.
  pilots?: string[];
  others?: number;
  // It still waits for an answer from the reader.
  todo?: boolean;
  by?: string;
  crewName?: string;
  category?: string;
  car?: string;
  official?: string;
  officialStatus?: string;
  officialReview?: boolean;
  previousName?: string;
  changes?: string[];
  manage?: boolean;
  rights?: boolean;
  message?: string;
  reason?: string;
  channelUrl?: string;
  // Another community than the one of the address: its site.
  site?: {url: string; shortName: string};
}
// How a name and a plain word are written: HTML in the bell, as they are elsewhere.
interface Mark {
  name: (value: unknown) => string;
  text: (value: unknown) => string;
}
const plain: Mark = {name: value => String(value ?? ''), text: value => String(value ?? '')};
const CHANGES: Record<string, string> = {
  starts: 'horaires',
  circuit: 'circuit',
  duration: 'durée',
  name: 'nom',
  categories: 'catégories',
  rounds: 'format',
  driverChangeRequired: 'règles d’équipage'
};

export function noticeText(item: Notice, mark: Mark = plain): string {
  const esc = mark.text,
    b = mark.name;
  const crew = b(item.crewName || 'sans nom');
  switch (item.kind) {
    case 'entry': {
      const [first, second] = item.pilots || [],
        others = item.others || 0;
      if (second)
        return `${b(first)}${others ? ', ' : ' et '}${b(second)}${others ? ` et ${others} autre${others > 1 ? 's' : ''}` : ''} se sont inscrits sur ta course`;
      return `${b(item.pilot)} s’est inscrit sur ton départ${item.category && item.category !== '*' ? ` en ${esc(item.category)}` : ''}`;
    }
    case 'entered_by':
      return `${b(item.by)} t’a inscrit${item.category && item.category !== '*' ? ` en ${esc(item.category)}` : ''}`;
    case 'crew_join':
      return `${b(item.pilot)} a rejoint ton équipage ${crew}`;
    case 'crew_added':
      return `${b(item.by)} t’a ajouté à l’équipage ${crew}`;
    case 'crew_leave':
      return `${b(item.pilot)} a quitté ton équipage ${crew}`;
    case 'crew_removed':
      return `${b(item.by)} t’a retiré de l’équipage ${crew}`;
    case 'crew_deleted':
      return `L’équipage ${crew} a été supprimé${item.by ? ` par ${b(item.by)}` : ''}`;
    case 'crew_start':
      return `Ton équipage ${crew} a choisi son départ`;
    case 'crew_car':
      return item.car ? `Ton équipage ${crew} roulera en ${b(item.car)}` : `Ton équipage ${crew} n’a plus de voiture choisie`;
    case 'withdrawn':
      return `${b(item.pilot)} s’est désinscrit : une place se libère dans ton équipage ${crew}`;
    case 'removed_by':
      return `${item.by ? b(item.by) : 'Un admin'} a retiré ton inscription`;
    case 'race_changed': {
      if (item.officialStatus === 'cancelled') return 'iRacing a annulé cette course';
      if (item.officialStatus === 'postponed') return 'iRacing a reporté cette course';
      if (item.officialStatus === 'confirmed') return 'iRacing a confirmé la reprise de cette course';
      const what = (item.changes || []).map(key => CHANGES[key]).filter(Boolean);
      if (item.officialReview) return `iRacing a publié un changement à vérifier${what.length ? ` : ${esc(what.join(', '))}` : ''}`;
      return `La course a été modifiée${what.length ? ` : ${esc(what.join(', '))}` : ''}${item.previousName ? ` (ancien nom : ${esc(item.previousName)})` : ''}`;
    }
    case 'choose_departure':
      return item.manage
        ? `Choisis l’horaire de ton équipage ${crew}`
        : item.crewName
          ? `Ton équipage ${crew} doit choisir son horaire`
          : 'Choisis ton horaire';
    case 'race_deleted':
      return 'La course a été supprimée';
    case 'crew_request':
      return `${b(item.pilot)} demande un équipage : ${crew}`;
    case 'crew_request_accepted':
      return `Ta demande est acceptée : tu roules avec l’équipage ${crew}`;
    case 'crew_request_refused':
      return `Ta demande d’équipage ${crew} n’a pas été retenue`;
    case 'discord_error':
      return item.rights
        ? `Il manque un droit au bot Discord : ${esc(item.message || '')}`
        : `Le bot Discord ne peut plus publier${item.message ? ` : ${esc(item.message)}` : ''}`;
    case 'roles_changed':
      return `Des rôles ont changé sur Discord : ${esc(item.message || '')}`;
    case 'event_review_reply':
      return `${b(item.by)} a répondu dans ta discussion.`;
    case 'event_review':
      return 'C’est fini : donne ton avis';
    case 'race_official':
      return 'La course est devenue officielle';
    case 'official_lookalike':
      return `${b(item.by)} a créé une course qui ressemble à l’officielle ${b(item.official)} : vérifie-la et rends-la officielle si besoin`;
    case 'community_ready':
      return `Ton espace ${b(item.eventName)} est prêt : ouvre-le pour l’installer`;
    case 'planning_unpublished':
      return item.reason ? `Pas publié à l’heure prévue : ${esc(item.reason)}` : 'Pas encore publié : les pilotes ne le voient pas';
    case 'race_reminder':
      return `Départ dans moins de 24 h${item.crewName ? ` avec ${crew}` : ''}`;
    case 'sync_failed':
      return `La synchro ${b(item.eventName || 'automatique')} a échoué deux fois de suite${item.message ? ` : ${esc(item.message)}` : ''}`;
    default:
      return 'Du nouveau sur une de tes courses';
  }
}

export function noticeStart(item: Notice): string {
  if (item.tbd) return 'horaire à définir';
  if (!item.startsAt) return '';
  const at = new Date(item.startsAt),
    timeZone = 'Europe/Paris';
  const day = new Intl.DateTimeFormat('fr-FR', {timeZone, weekday: 'short', day: 'numeric', month: 'short'}).format(at);
  const [hour, minute] = new Intl.DateTimeFormat('fr-FR', {timeZone, hour: '2-digit', minute: '2-digit'}).format(at).split(':');
  // As on the calendar: « 21h », « 9h30 ».
  return `${day} ${Number(hour)}h${minute === '00' ? '' : minute}`;
}

// The reminder of a crew with its channel on Discord opens the channel (server/crew-discord.ts).
const discordChannel = (item: Notice) =>
  item.kind === 'race_reminder' && /^https:\/\/discord\.com\/channels\/\d+\/\d+$/.test(item.channelUrl || '') ? item.channelUrl! : '';

export function noticeLink(item: Notice) {
  // The bot in trouble: its setting, in the administration.
  if (item.kind === 'discord_error') return '/members#discord';
  if (item.kind === 'roles_changed') return '/members#acces';
  if (item.kind === 'sync_failed') return '/gestionnaire.html';
  // The space just made: its address, or the page that says how to install it.
  if (item.kind === 'community_ready') return '/demande-communaute.html';
  if (!item.eventId || item.kind === 'race_deleted') return '';
  if (discordChannel(item)) return discordChannel(item);
  // A crew request opens the organisers' « Équipages » page on its start.
  if (item.kind === 'crew_request')
    return `/${item.game === 'iracing' ? 'iracing' : 'lmu'}/#equipages${item.departureId ? `=${item.departureId}` : ''}`;
  // A race of another community opens on its address.
  const site = /^https:\/\/[a-z0-9.-]+$/i.test(String(item.site?.url || '').replace(/\/$/, ''))
    ? String(item.site!.url).replace(/\/$/, '')
    : '';
  if (item.kind === 'planning_unpublished') return `${site}/${item.game === 'iracing' ? 'iracing' : 'lmu'}/#planning`;
  return `${site}/${item.game === 'iracing' ? 'iracing' : 'lmu'}/#event=${item.eventId}${['event_review', 'event_review_reply'].includes(item.kind) ? '&view=reviews' : ''}`;
}
