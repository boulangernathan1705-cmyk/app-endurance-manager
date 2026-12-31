// Alerts platform managers on Discord (SYNC_ALERT_CHANNEL_ID) when an automatic sync fails twice in a row.
// Bell/DM notifications were removed on 2026-12-31 at Nathan's request. Never posts on dev.
import type {Env} from './types.ts';
import {origin} from './core.ts';
import {isDevelopment} from './dev-environment.ts';
import {botToken, discordFetch} from './discord-api.ts';

export interface SyncFailureAlertInput {
  key: string;
  label: string;
  runsTable: 'iracing_sync_runs' | 'lmu_sync_runs';
  mode: string;
  detail?: string;
  atMs?: number;
}

export async function alertSyncFailure(env: Env, input: SyncFailureAlertInput): Promise<{alerted: boolean; channelSent: boolean}> {
  try {
    const channelId = String(env.SYNC_ALERT_CHANNEL_ID || '').trim();
    if (isDevelopment(env) || !botToken(env) || !/^\d{17,21}$/.test(channelId)) {
      return {alerted: false, channelSent: false};
    }

    const runs =
      (await env.DB.prepare(`SELECT status FROM ${input.runsTable} WHERE mode=? ORDER BY started_at DESC LIMIT 3`).bind(input.mode).all())
        .results || [];
    // Alert only on the transition to 2 consecutive failures (not on failure #3, #4…).
    if (runs.length < 2 || runs[0]?.status !== 'failed' || runs[1]?.status !== 'failed' || runs[2]?.status === 'failed') {
      return {alerted: false, channelSent: false};
    }

    const cleanDetail = String(input.detail || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);

    const answer = await discordFetch(env, 'POST', `/channels/${channelId}/messages`, {
      embeds: [
        {
          title: `Échec de synchro · ${input.label}`.slice(0, 256),
          description:
            `La synchronisation automatique **${input.label}** a échoué deux fois de suite.${cleanDetail ? `\n${cleanDetail}` : ''}`.slice(
              0,
              2000
            ),
          url: `${origin(env)}/gestionnaire.html`
        }
      ],
      allowed_mentions: {parse: []}
    });
    return {alerted: answer.ok, channelSent: answer.ok};
  } catch (error) {
    console.error('Sync failure alert failed', error instanceof Error ? error.message.slice(0, 80) : 'unknown');
    return {alerted: false, channelSent: false};
  }
}
