// Alerts platform managers on Discord (SYNC_ALERT_CHANNEL_ID) when an automatic sync fails twice in a row.
// Bell/DM notifications were removed on 2026-12-31 at Nathan's request. Never posts on dev.
// Deduplicates against a delivered alert (summary.alertSent === true) within the current failure streak so a
// temporary Discord outage (e.g. 503) retries on the next failed sync instead of silencing the streak.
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

function alertWasSent(summary: unknown): boolean {
  try {
    const parsed = JSON.parse(String(summary || '{}')) as {alertSent?: unknown};
    return parsed?.alertSent === true;
  } catch {
    return false;
  }
}

export async function alertSyncFailure(env: Env, input: SyncFailureAlertInput): Promise<{alerted: boolean; channelSent: boolean}> {
  try {
    const channelId = String(env.SYNC_ALERT_CHANNEL_ID || '').trim();
    if (isDevelopment(env) || !botToken(env) || !/^\d{17,21}$/.test(channelId)) {
      return {alerted: false, channelSent: false};
    }

    const runs =
      (
        await env.DB.prepare(`SELECT id, status, summary FROM ${input.runsTable} WHERE mode=? ORDER BY started_at DESC LIMIT 12`)
          .bind(input.mode)
          .all()
      ).results || [];

    let streak = 0;
    let alreadyAlerted = false;
    for (const run of runs) {
      if (run?.status !== 'failed') break;
      streak++;
      if (alertWasSent(run?.summary)) alreadyAlerted = true;
    }
    if (streak < 2 || alreadyAlerted) {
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
    if (answer.ok && runs[0]?.id) {
      await env.DB.prepare(
        `UPDATE ${input.runsTable} SET summary=json_set(CASE WHEN json_valid(summary) THEN summary ELSE '{}' END,'$.alertSent',json('true')) WHERE id=?`
      )
        .bind(runs[0].id)
        .run();
    }
    return {alerted: answer.ok, channelSent: answer.ok};
  } catch (error) {
    console.error('Sync failure alert failed', error instanceof Error ? error.message.slice(0, 80) : 'unknown');
    return {alerted: false, channelSent: false};
  }
}
