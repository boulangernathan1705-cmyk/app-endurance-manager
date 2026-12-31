// Alerts platform managers when an automatic sync fails twice in a row (Option A, audit 2026-12-31).
// Uses the existing manager bell (forwarded by server/alerts.ts to Discord DM / Web Push) and, when
// SYNC_ALERT_CHANNEL_ID is configured outside dev, posts an embed via the existing Discord bot.
import type {Env} from './types.ts';
import {administrators, origin} from './core.ts';
import {isDevelopment} from './dev-environment.ts';
import {botToken, discordFetch} from './discord-api.ts';
import {notify} from './notifications.ts';

export const SYNC_ALERT_WINDOW_SECONDS = 86400;

export interface SyncFailureAlertInput {
  key: string;
  label: string;
  runsTable: 'iracing_sync_runs' | 'lmu_sync_runs';
  mode: string;
  detail?: string;
  atMs?: number;
}

export async function alertSyncFailure(
  env: Env,
  input: SyncFailureAlertInput
): Promise<{alerted: boolean; notified: number; channelSent: boolean}> {
  try {
    const runs =
      (
        await env.DB.prepare(`SELECT status, started_at FROM ${input.runsTable} WHERE mode=? ORDER BY started_at DESC LIMIT 3`)
          .bind(input.mode)
          .all()
      ).results || [];
    if (runs.length < 2 || runs[0]?.status !== 'failed' || runs[1]?.status !== 'failed') {
      return {alerted: false, notified: 0, channelSent: false};
    }

    const atSec = Math.floor((input.atMs ?? Date.now()) / 1000);
    const recentAlert = await env.DB.prepare("SELECT 1 FROM notifications WHERE kind='sync_failed' AND event_id=? AND created_at>? LIMIT 1")
      .bind(input.key, atSec - SYNC_ALERT_WINDOW_SECONDS)
      .first();
    if (recentAlert) return {alerted: false, notified: 0, channelSent: false};

    const adminIds = administrators(env);
    const existingAdmins = adminIds.length
      ? (
          (await env.DB.prepare('SELECT id FROM users WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(adminIds)).all())
            .results || []
        ).map(row => String(row.id))
      : [];

    // Channel-only mode (no manager rows in DB): only alert on the transition to 2 consecutive failures.
    if (!existingAdmins.length && runs.length >= 3 && runs[2]?.status === 'failed') {
      return {alerted: false, notified: 0, channelSent: false};
    }

    const cleanDetail = String(input.detail || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);

    const notified = existingAdmins.length
      ? await notify(
          env,
          existingAdmins.map(user_id => ({user_id, community_id: 'official'})),
          'sync_failed',
          {id: input.key, name: input.label, community_id: 'official'},
          {message: cleanDetail}
        )
      : 0;

    let channelSent = false;
    const channelId = String(env.SYNC_ALERT_CHANNEL_ID || '').trim();
    if (!isDevelopment(env) && botToken(env) && /^\d{17,21}$/.test(channelId)) {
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
      channelSent = answer.ok;
    }

    return {alerted: notified > 0 || channelSent, notified, channelSent};
  } catch (error) {
    console.error('Sync failure alert failed', error instanceof Error ? error.message.slice(0, 80) : 'unknown');
    return {alerted: false, notified: 0, channelSent: false};
  }
}
