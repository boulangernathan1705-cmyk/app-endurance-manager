import type {Community, Env, Row} from './types.ts';
import {tdzOnly} from '../shared/catalog.ts';
import {isDevelopment} from './dev-environment.ts';

export const iracingSoloEnabled = (env: Env, community: Community) =>
  community?.modules?.iracingImport === true && community?.modules?.soloRaces === true && !tdzOnly(community, isDevelopment(env));
export const importedIracingSolo = (event?: Row | null): boolean =>
  event?.format === 'solo' && event?.community_id === 'official' && event?.created_by === 'system:iracing';
// Shared by the calendar and Discord recaps. Prefixes are internal SQL aliases only.
export function iracingSoloSql(env: Env, community: Community, prefix = '') {
  return iracingSoloEnabled(env, community)
    ? '1'
    : `NOT (${prefix}community_id='official' AND ${prefix}format='solo' AND ${prefix}created_by='system:iracing')`;
}
