// What the manager's space shows, read once when it opens and again after each action.
import type {Row} from '../types.ts';
import {api} from '../space-ui.ts';

export interface ManagerState {
  todo: Row[];
  requests: Row[];
  platform: Row;
  discord: Row | null;
  lmu: Row | null;
  iracing: Row | null;
}
export const state: ManagerState = {
  todo: [],
  requests: [],
  platform: {communities: []},
  discord: null,
  lmu: null,
  iracing: null
};

// A calendar or the bot's record that does not answer never closes the whole page.
const optional = (path: string) => api(path).catch(() => null);
export async function readState() {
  const [todo, requests, platform, discord, lmu, iracing] = await Promise.all([
    api('/api/platform/todo'),
    api('/api/platform/community-requests'),
    api('/api/platform/communities'),
    optional('/api/platform/discord/supervision'),
    optional('/api/platform/lmu'),
    optional('/api/platform/iracing')
  ]);
  Object.assign(state, {
    todo: todo.items || [],
    requests: requests.requests || [],
    platform,
    discord,
    lmu,
    iracing
  });
}
