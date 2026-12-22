// Les données des pages : ce que le serveur envoie (shared/types.ts), plus ce que le navigateur y ajoute.
// Fichier de description seulement : rien n'en reste dans le code publié.

import type * as Shared from '../shared/types.ts';
import type {Crew} from '../shared/types.ts';

export type {Registration, Crew, Sim, EventDetails, Streamer, CommunityBadge} from '../shared/types.ts';

// Une réponse du serveur ou un brouillon dont les champs restent libres.
export type Row = Record<string, any>;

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
  archived?: boolean;
  // Course lue pour l'autre simulateur (calendrier commun).
  otherGame?: string;
  // Équipage que diffuse une annonce de stream.
  streamCrew?: Row | null;
  // Inscription du streamer qui diffuse cette course (accueil).
  streamedBy?: Shared.Registration;
  // Communauté de la course, dans le calendrier d'un pilote qui en a plusieurs.
  site?: Community | null;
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
export interface CrewStats {
  pilots: number;
  requests: number;
  incomplete: number;
  ready: number;
}
export interface CrewGroup {
  event: RaceEvent;
  game: string;
  starts: CrewStart[];
  stats: CrewStats;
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
  list?: string;
  target?: string;
  tab?: string;
  forceWeek?: boolean;
  // Réglages de l'accueil quitté, retrouvés avec le bouton Retour.
  restore?: Row | null;
}

// Réponse de /api/session (server/worker.ts).
export type Session = Row;
