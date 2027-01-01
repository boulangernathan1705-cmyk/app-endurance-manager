// Les données des pages : ce que le serveur envoie (shared/types.ts), plus ce que le navigateur y ajoute.
// Fichier de description seulement : rien n'en reste dans le code publié.

import type * as Shared from '../shared/types.ts';
import type {Crew} from '../shared/types.ts';
import type {RaceLink} from '../shared/race-link.ts';
import type {PilotProfilePrefs} from '../shared/pilot-profile.ts';

export type {Registration, Round, Crew, Sim, EventDetails, Streamer, CommunityBadge} from '../shared/types.ts';

// Une réponse du serveur ou un brouillon dont les champs restent libres.
export type Row = Record<string, any>;
// Appel au serveur : chemin, méthode (GET sans rien) et contenu envoyé.
export type Api = (path: string, method?: string, body?: unknown) => Promise<any>;

// Une communauté du pilote, ou celle de l'adresse ouverte.
export interface Community {
  id: string;
  name: string;
  shortName?: string;
  accent?: string;
  logoUrl?: string;
  url?: string;
  soloRaces?: boolean;
  eventTdz?: boolean;
  [field: string]: any;
}

// Annonce de stream, montrée sur le départ qu'elle diffuse.
export type CalendarStream = Row;

export interface Departure extends Omit<Shared.Departure, 'startsAt'> {
  startsAt: number;
  // Heure enregistrée d'un départ affiché « à définir ».
  clock?: string;
  hideClock?: boolean;
  calendarStreams?: CalendarStream[];
}

export interface RaceEvent extends Omit<Shared.RaceEvent, 'departures'> {
  departures: Departure[];
  // Exemple de l'atelier d'équipages, jamais enregistré.
  demo?: boolean;
  archived?: boolean;
  // Préparée dans le planning, pas encore publiée (server/planning.ts).
  draft?: any;
  // Course lue pour l'autre simulateur (calendrier commun).
  otherGame?: string;
  // Équipage que diffuse une annonce de stream.
  streamCrew?: Row | null;
  // Inscription du streamer qui diffuse cette course (accueil).
  streamedBy?: Shared.Registration;
  // Communauté de la course, dans le calendrier d'un pilote qui en a plusieurs.
  site?: Community | null;
  // Course officielle affichée avec les inscrits de plusieurs communautés : leur logo les distingue.
  mixedCommunities?: boolean;
}

// Un départ avec sa course, tel que le calendrier les range par jour.
export interface EventStart {
  event: RaceEvent;
  departure: Departure;
}

// Un départ dans l'espace Équipages : ses équipages à préparer, ses pilotes seuls et ses demandes.
export interface CrewStart extends EventStart {
  game: string;
  startsAt: number;
  crews: Crew[];
  alone: Row[];
  requests: Row[];
}
export interface CrewGroup {
  event: RaceEvent;
  game: string;
  starts: CrewStart[];
}

// Ce qu'un lien ouvre dans la page d'une course.
export interface EventFocus {
  departureId?: string;
  crewId?: string;
  registrationId?: string;
  view?: string;
}
// Une page du site et ce que son adresse demande d'y ouvrir (front/app/router).
export interface Route extends EventFocus {
  page: string;
  eventId?: string;
  // Adresse courte d'une course (/c/spa-9f1c3b), avant que les courses soient lues.
  link?: RaceLink;
  list?: string;
  target?: string;
  tab?: string;
  pilotId?: string;
  forceWeek?: boolean;
  // Réglages de l'accueil quitté, retrouvés avec le bouton Retour.
  restore?: Row | null;
}

// Réponse de /api/session (server/worker.ts).
export type Session = Row;

// L'état des pages endurance et events (front/app/core) : la session, les courses lues et ce que le pilote a ouvert.
export interface AppState {
  // Session
  user: Row | null;
  askLmuName?: boolean;
  pilotProfile?: PilotProfilePrefs | null;
  currentPilotId?: string;
  access: string;
  permissions: string[];
  manager?: boolean;
  community: Community | null;
  communities: Community[];
  // Course officielle : la communauté choisie dans cette visite, par course (vide : la lui demander).
  entryChoice: Record<string, string>;
  // Ses autres communautés, quand il n'est pas membre de celle de l'adresse.
  elsewhere: Community[];
  openSite?: boolean;
  platformDiscordUrl: string | null;
  discordReady: boolean;
  communityStreamUrl?: string;
  safeGuideUrl?: string;
  // Modules allumés et réglages de la communauté
  combos: boolean;
  categoryEntry?: boolean;
  eventReviews?: boolean;
  eventTdz: boolean;
  eventTypes: string[];
  grindfest: boolean;
  iracingImport?: boolean;
  lmuSoloAvailable?: boolean;
  lmuWeeklySolo?: boolean;
  mayStream?: boolean;
  soloLabel: string;
  soloRaces: boolean;
  soloVisible?: boolean;
  tdzSeason?: Row | null;
  timeAttackLive?: boolean;
  timeAttackPreview?: boolean;
  // Données lues
  events: RaceEvent[];
  archiveLoaded: boolean;
  archiveLoading?: any;
  crewRequests: Row[];
  participants: Row[];
  participantsLoaded: boolean;
  loaded?: boolean;
  planning?: any;
  timeAttackData?: any;
  // Page ouverte
  page: string;
  busy: boolean;
  flash: string;
  currentEventId: string | null;
  editingEvent: any;
  eventFilter: string;
  eventLinkFocus?: EventFocus | null;
  eventSection: string;
  listFormat: string;
  lmuSoloTab?: string;
  lmuSoloTarget?: string;
  reviewFocusRequested?: any;
  selectedDepartureId: string | null;
  topicDiscussion?: string;
  // Inscriptions et équipages en cours de saisie
  drafts: Record<string, any>;
  pilotName: string;
  registrationOpen: Set<string>;
  pendingCrewJoin: any;
  categoryEntryBoard?: any;
  categoryEntryPeek?: any;
  closedRounds?: any;
  planEntry?: any;
  roundFocus?: any;
  soloRoundTab?: Record<string, number>;
  // Espace Équipages
  crewsFocus: string;
  crewsDeparture: string;
  // Calendrier et ses filtres
  calendarDay?: any;
  calendarKind?: any;
  calendarMine?: any;
  calendarMonth?: any;
  calendarMonthPreview?: any;
  calendarSeasonOpen?: any;
  calendarShift?: number;
  calendarStep?: any;
  calendarViews?: any;
  homeAdvancedOpen?: any;
  homeAdvancedPrefs?: any;
  homeAdvancedScope?: any;
  planningCommunitiesBy?: any;
  // Starts opened by the viewer on a race page: each stays open until it is closed.
  openDepartures: Set<string>;
  planningDay?: any;
  planningShow?: string | null;
  planningChosen?: string | null;
  planningSpan?: any;
  planningWindow?: any;
  raceFilterOpen?: any;
  raceFiltersBy?: any;
  tdzHomePrefs?: any;
  tdzHomeScope?: any;
  weekFilters?: any;
  myRacesOpen?: boolean;
  weekOffset?: number;
}
