import {GAME_CATALOGS, gameForEvent, lmp2Car} from './catalog.ts';
import type {Sim} from './types.ts';

export type PilotSimulator = Sim;
export type PilotSlotId = 'weekday_evening' | 'weekend_afternoon' | 'weekend_evening' | 'night';

export interface PilotProfileData {
  simulators: PilotSimulator[];
  preferredCategories: string[];
  preferredCars: Record<string, string>;
  usualSlots: PilotSlotId[];
  bio: string;
  channelUrl: string;
}

export type PilotProfilePrefs = Pick<PilotProfileData, 'simulators' | 'preferredCategories' | 'preferredCars'>;

export interface PilotSimulatorOption {
  id: PilotSimulator;
  label: string;
  shortLabel: string;
}

export interface PilotSlotOption {
  id: PilotSlotId;
  label: string;
}

export const PILOT_SIMULATORS: readonly PilotSimulatorOption[] = Object.freeze([
  {id: 'lmu', label: 'Le Mans Ultimate', shortLabel: 'LMU'},
  {id: 'iracing', label: 'iRacing', shortLabel: 'iRacing'}
]);

export const PILOT_SLOTS: readonly PilotSlotOption[] = Object.freeze([
  {id: 'weekday_evening', label: 'Soirs de semaine'},
  {id: 'weekend_afternoon', label: 'Week-end journée'},
  {id: 'weekend_evening', label: 'Week-end soir'},
  {id: 'night', label: 'Nuit / endurance'}
]);

export const PILOT_BIO_MAX = 160;
export const PILOT_CHANNEL_MAX = 200;

const VALID_SIMS = new Set<string>(PILOT_SIMULATORS.map(item => item.id));
const VALID_SLOTS = new Set<string>(PILOT_SLOTS.map(item => item.id));
const ALL_CATEGORIES = new Set<string>(Object.values(GAME_CATALOGS).flatMap(catalog => Object.keys(catalog.categories)));
const ALLOWED_CHANNEL_HOSTS = new Set<string>([
  'twitch.tv',
  'www.twitch.tv',
  'm.twitch.tv',
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'kick.com',
  'www.kick.com'
]);

const isSimulator = (value: unknown): value is PilotSimulator => typeof value === 'string' && VALID_SIMS.has(value);
const isSlot = (value: unknown): value is PilotSlotId => typeof value === 'string' && VALID_SLOTS.has(value);

export const emptyPilotProfile = (): PilotProfileData => ({
  simulators: [],
  preferredCategories: [],
  preferredCars: {},
  usualSlots: [],
  bio: '',
  channelUrl: ''
});

export function carPrefKey(sim: PilotSimulator, category: string): string {
  return `${sim}:${category}`;
}

export function categoriesForSim(sim: PilotSimulator): string[] {
  return Object.keys(GAME_CATALOGS[sim].categories);
}

export function selectableCarsFor(sim: PilotSimulator, category: string): string[] {
  const cars = GAME_CATALOGS[sim].cars[category] || [];
  if (cars.length <= 1 || lmp2Car(category)) return [];
  return [...cars];
}

export function channelPlatformLabel(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes('twitch.tv')) return 'Twitch';
    if (host.includes('youtube.com') || host === 'youtu.be') return 'YouTube';
    if (host.includes('kick.com')) return 'Kick';
  } catch {
    // Fallback below when URL is invalid.
  }
  return 'Chaîne';
}

export function validateChannelUrl(raw: unknown): string {
  if (raw == null || raw === '') return '';
  if (typeof raw !== 'string') throw new Error('Le lien de chaîne est invalide.');
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > PILOT_CHANNEL_MAX) throw new Error(`Le lien de chaîne ne peut pas dépasser ${PILOT_CHANNEL_MAX} caractères.`);
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Le lien de chaîne doit être une URL https:// valide (Twitch, YouTube ou Kick).');
  }
  if (parsed.protocol !== 'https:') throw new Error('Le lien de chaîne doit commencer par https://.');
  if (parsed.username || parsed.password) throw new Error('Le lien de chaîne ne doit pas contenir d’identifiants.');
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_CHANNEL_HOSTS.has(host)) throw new Error('Lien de chaîne limité à Twitch, YouTube ou Kick.');
  return parsed.toString();
}

export function cleanBioText(raw: unknown): string {
  if (raw == null) return '';
  if (typeof raw !== 'string') throw new Error('La bio est invalide.');
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

export function normalizePilotProfileInput(input: unknown): PilotProfileData {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Données du profil invalides.');
  const data = input as Record<string, unknown>;

  if (!Array.isArray(data.simulators)) throw new Error('Liste des simulateurs invalide.');
  const simulators: PilotSimulator[] = [];
  for (const item of data.simulators) {
    if (!isSimulator(item)) throw new Error('Simulateur non reconnu.');
    if (!simulators.includes(item)) simulators.push(item);
  }

  if (!Array.isArray(data.preferredCategories)) throw new Error('Liste des catégories invalide.');
  const rawCategories: string[] = [];
  for (const item of data.preferredCategories) {
    if (typeof item !== 'string' || !ALL_CATEGORIES.has(item)) throw new Error('Catégorie non reconnue.');
    rawCategories.push(item);
  }
  const preferredCategories = uniqueStrings(rawCategories);
  const categorySet = new Set(preferredCategories);

  const preferredCars: Record<string, string> = {};
  if (data.preferredCars != null) {
    if (typeof data.preferredCars !== 'object' || Array.isArray(data.preferredCars)) throw new Error('Voitures préférées invalides.');
    for (const [key, value] of Object.entries(data.preferredCars as Record<string, unknown>)) {
      if (value == null || value === '') continue;
      if (typeof value !== 'string') throw new Error('Voiture préférée invalide.');
      const sep = key.indexOf(':');
      if (sep <= 0) throw new Error('Clé de voiture préférée invalide.');
      const sim = key.slice(0, sep);
      const category = key.slice(sep + 1);
      if (!isSimulator(sim)) throw new Error('Simulateur de voiture préférée non reconnu.');
      if (!categorySet.has(category)) continue;
      if (simulators.length && !simulators.includes(sim)) continue;
      const allowedCars = selectableCarsFor(sim, category);
      if (!allowedCars.includes(value)) throw new Error(`Voiture non reconnue pour ${category} (${sim.toUpperCase()}).`);
      preferredCars[carPrefKey(sim, category)] = value;
    }
  }

  if (!Array.isArray(data.usualSlots)) throw new Error('Liste des créneaux invalide.');
  const usualSlots: PilotSlotId[] = [];
  for (const item of data.usualSlots) {
    if (!isSlot(item)) throw new Error('Créneau habituel non reconnu.');
    if (!usualSlots.includes(item)) usualSlots.push(item);
  }

  const bio = cleanBioText(data.bio);
  if (bio.length > PILOT_BIO_MAX) throw new Error(`La bio ne peut pas dépasser ${PILOT_BIO_MAX} caractères.`);

  const channelUrl = validateChannelUrl(data.channelUrl);

  return {simulators, preferredCategories, preferredCars, usualSlots, bio, channelUrl};
}

function parseJsonArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function safeParsePilotProfileRow(row: Record<string, unknown> | null | undefined): PilotProfileData {
  if (!row) return emptyPilotProfile();
  const simulators = [...new Set(parseJsonArray(row.simulators).filter(isSimulator))];
  const preferredCategories = uniqueStrings(
    parseJsonArray(row.preferred_categories ?? row.preferredCategories).filter(
      (item): item is string => typeof item === 'string' && ALL_CATEGORIES.has(item)
    )
  );
  const categorySet = new Set(preferredCategories);
  const preferredCars: Record<string, string> = {};
  for (const [key, value] of Object.entries(parseJsonObject(row.preferred_cars ?? row.preferredCars))) {
    if (typeof value !== 'string' || !value) continue;
    const sep = key.indexOf(':');
    if (sep <= 0) continue;
    const sim = key.slice(0, sep);
    const category = key.slice(sep + 1);
    if (!isSimulator(sim) || !categorySet.has(category)) continue;
    if (selectableCarsFor(sim, category).includes(value)) preferredCars[carPrefKey(sim, category)] = value;
  }
  const usualSlots = [...new Set(parseJsonArray(row.usual_slots ?? row.usualSlots).filter(isSlot))];
  const rawBio = typeof row.bio === 'string' ? row.bio.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '';
  const bio = rawBio.slice(0, PILOT_BIO_MAX);
  let channelUrl = '';
  try {
    channelUrl = validateChannelUrl(row.channel_url ?? row.channelUrl ?? '');
  } catch {
    channelUrl = '';
  }
  return {simulators, preferredCategories, preferredCars, usualSlots, bio, channelUrl};
}

export function preferredRegistrationDefaults(
  profile: PilotProfilePrefs | null | undefined,
  event: {sim?: string | null; circuit?: string | null; categories?: string[] | null}
): {categories: string[]; carsBy: Record<string, string[]>} {
  if (!profile || !Array.isArray(profile.preferredCategories) || !profile.preferredCategories.length) return {categories: [], carsBy: {}};
  const sim = gameForEvent(event);
  if (Array.isArray(profile.simulators) && profile.simulators.length && !profile.simulators.includes(sim))
    return {categories: [], carsBy: {}};
  const preferred = new Set(profile.preferredCategories);
  const matched = (event.categories || []).filter(category => preferred.has(category));
  const carsBy: Record<string, string[]> = {};
  for (const category of matched) {
    const car = profile.preferredCars?.[carPrefKey(sim, category)];
    if (car && selectableCarsFor(sim, category).includes(car)) carsBy[category] = [car];
  }
  return {categories: matched, carsBy};
}
