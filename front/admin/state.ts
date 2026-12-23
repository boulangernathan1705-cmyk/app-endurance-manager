// What the administrator's space knows: read once, then again after each change.
import type {Row} from '../types.ts';
import {api} from '../space-ui.ts';

export interface AccessGroup {
  id: string;
  name: string;
  rights: string[];
  roles: string[];
  custom: boolean;
}
export const state: {session: Row; settings: Row; setup: Row; members: Row[]} = {session: {}, settings: {}, setup: {}, members: []};
export async function readState() {
  const [members, settings, setup] = await Promise.all([api('/api/members'), api('/api/community/settings'), api('/api/community/setup')]);
  Object.assign(state, {members: Array.isArray(members.members) ? members.members : [], settings, setup});
}
export type Refresh = () => Promise<void>;
export const accesses = (): AccessGroup[] => state.settings.accesses || [];
export const roles = (): Row[] => state.settings.roles || [];
export const roleById = (id: string) => roles().find(role => role.id === id);

// What each right allows, in the words of a pilot (server/access.ts, PERMISSIONS).
export const RIGHTS: Record<string, string> = {
  access: 'Voir le site',
  endurance: 'S’inscrire aux endurances',
  solo_open: 'S’inscrire aux events',
  solo_safe: 'S’inscrire aux events SAFE',
  crews: 'Gérer les équipages',
  combos: 'Utiliser le plugin SimHub',
  time_attack: 'Gérer le Time Attack',
  admin: 'Administrer'
};
export const shownRights = (): string[] => state.settings.permissions || [];
