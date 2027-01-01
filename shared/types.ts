// Les données du site, décrites une seule fois : ce que le serveur envoie aux pages (server/event-list.ts) et ce que
// les deux lisent. Fichier de description seulement : rien n'est envoyé au navigateur.
// Une donnée ajoutée ou renommée se change ici d'abord ; le contrôle montre ensuite les fichiers à suivre.

export type Sim = 'lmu' | 'iracing';

// Ce que les règles du site lisent d'une communauté : son adresse, l'accès EVENT TDZ et ses modules allumés.
export interface Community {
  slug?: string;
  eventTdz?: boolean;
  modules?: Record<string, unknown>;
}

// Communauté affichée à côté d'un équipage ou d'une inscription, sur une course officielle.
export interface CommunityBadge {
  id: string;
  name: string;
  shortName: string;
  accent: string;
  logoUrl: string;
}

export type RegistrationStatus = 'available' | 'maybe' | 'unavailable' | (string & {});

export interface RoundChoice {
  skip?: boolean;
  category?: string;
  car?: string;
  cars?: string[];
  carAny?: boolean;
}

// Inscription d'un pilote à un départ.
export interface Registration {
  id: string;
  participantId: string;
  name: string;
  otherNames?: {communityId: string; communityName: string; name: string}[];
  // Photo Discord et couleur du rôle, dans la communauté de l’inscription.
  avatarUrl?: string;
  roleColor?: string;
  category: string;
  car: string;
  cars: string[];
  carAny: boolean;
  roundChoices: RoundChoice[];
  streamerId: string | null;
  gameName?: string;
  // Nom dans LMU, renvoyé uniquement aux gestionnaires d'équipages sur les courses LMU.
  lmuName?: string;
  status: RegistrationStatus;
  preferredPilot: string;
  comment: string;
  streamTime?: string;
  streamEnd?: string;
  streamUrl?: string;
  soloDriver: boolean;
  version: number;
  discordLinked: boolean;
  mine: boolean;
  managed: boolean;
  canEdit: boolean;
  foreign?: true;
  community?: CommunityBadge | null;
  addedByName: string;
  // Place dans la file d'attente (null : une place est réservée), pour la course ou manche par manche.
  waitlistPosition?: number | null;
  roundWaitlist?: (number | null)[];
  firstRace?: boolean;
}

export interface Crew {
  id: string;
  name: string;
  category: string;
  car: string;
  // « Inscrit dans LMU » : validé par le responsable, plus personne ne rejoint l’équipage tout seul.
  gameEntered: boolean;
  gameReview?: boolean;
  canConfirmEntry?: boolean;
  selfJoinAllowed: boolean;
  version: number;
  registrationIds: string[];
  canManage: boolean;
  ownedByMe: boolean;
  hasOwner: boolean;
  foreign?: true;
  community?: CommunityBadge | null;
}

// Un départ, tel qu'enregistré. startsAt et endsAt : millisecondes. tbd : horaire à définir, date seule connue.
export interface DepartureTime {
  id?: string;
  startsAt?: number | string | null;
  date?: string;
  time?: string;
  tbd?: boolean;
}

// Le même départ, envoyé aux pages avec ses inscrits et ses équipages.
export interface Departure extends DepartureTime {
  id: string;
  endsAt: number;
  availability: Registration[];
  crews: Crew[];
}

export interface Streamer {
  id: string;
  name: string;
  capacity: number;
  twitchUrl: string;
  logoUrl: string;
}

export interface StreamJoin {
  kind: 'daily' | 'weekly' | 'championship';
  [key: string]: unknown;
}

// Réglages propres à un type d'event (Gridfest, stream, event TDZ).
export interface EventDetails {
  type?: string;
  password?: string;
  streamers?: Streamer[];
  isRace?: boolean;
  activity?: string;
  description?: string;
  raceSim?: string;
  raceTime?: string;
  streamTime?: string;
  streamEnd?: string;
  streamUrl?: string;
  streamerName?: string;
  logoUrl?: string;
  join?: StreamJoin;
  note?: string;
  // Soirée rallye (Assetto Corsa Rally).
  rallyHost?: string;
  rallyCarMode?: 'all' | 'category' | 'car';
  rallyStages?: string[];
  rallyEstimatedMinutes?: number;
  // Informations d'une endurance, montrées en pictogrammes.
  trackLimits?: string;
  tyres?: number;
  grid?: number;
  fairShare?: boolean;
  weather?: string;
  weatherSlots?: string[];
  weatherNote?: string;
}

export interface Round {
  circuit?: string;
  category?: string;
  categories?: string[];
  randomCategory?: boolean;
  car?: string;
  durationMinutes?: number;
  capacity?: number | null;
  [key: string]: unknown;
}

// Une course : endurance (« endurance ») ou event (« solo »).
export interface RaceEvent {
  id: string;
  name: string;
  official: boolean;
  format: 'endurance' | 'solo';
  sim?: string;
  details: EventDetails;
  access: string;
  capacity: number | null;
  rounds: Round[];
  circuit: string;
  durationHours: number;
  durationMinutes: number;
  driverChangeRequired: boolean | null;
  eventType: string;
  schedulePending: boolean;
  officialScheduleStatus?: string;
  createdByMe: boolean;
  categories: string[];
  version: number;
  absences: {name: string; mine: boolean; avatarUrl?: string; roleColor?: string}[];
  departures: Departure[];
}

// Une course encore incomplète (formulaire, programme importé) ou lue en base, où details est un texte JSON.
export type EventDraft = Partial<Omit<RaceEvent, 'details' | 'departures'>> & {
  details?: EventDetails | string | null;
  departures?: DepartureTime[];
};
