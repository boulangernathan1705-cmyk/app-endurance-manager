// « À vérifier »: one line per point that asks for a decision, and what is fine underneath.
import type {Row} from '../types.ts';
import {api, closeSheet, copyText, download, esc, openSheet, plural, say, sheetError, sheetHead, stamp} from '../space-ui.ts';
import {state} from './state.ts';
import {conflictTitle, openCompare} from './compare.ts';
import {openCommunity, openRequest, GAMES} from './communities.ts';

const ERROR_KINDS: Record<string, string> = {network: 'Le site n’a pas répondu', 'http-error': 'Le site a refusé une demande'};
const PAGES: [RegExp, string][] = [
  [/^\/lmu/, 'pages LMU'],
  [/^\/iracing/, 'pages iRacing'],
  [/^\/members/, 'Administration'],
  [/^\/events/, 'pages des events'],
  [/^\/$/, 'accueil']
];
const pageName = (page: string) => PAGES.find(([pattern]) => pattern.test(page))?.[1] || page || 'page inconnue';
const REPORT_KINDS: Record<string, string> = {signal: 'signale un problème', journal: 'envoie son journal de séance'};

const line = (index: number, tag: string, title: string, sub: string, action: string) =>
  `<li><button type="button" class="sp-line" data-todo="${index}"><em>${esc(tag)}</em><span><strong>${esc(title)}</strong><small>${esc(sub)}</small></span><span class="sp-button" aria-hidden="true">${esc(action)}</span></button></li>`;
function todoLine(item: Row, index: number) {
  if (item.type === 'request')
    return line(
      index,
      'Demande',
      `${item.name} veut son espace`,
      `${item.members} membres, ${GAMES[item.games] || item.games}. Par ${item.requester}, ${stamp(item.at)}.`,
      'Préparer'
    );
  if (item.type === 'discord')
    return `<li class="sp-line"><em>Discord</em><span><strong>Discord ne répond pas</strong><small>L’état du bot revient dès que Discord répond.</small></span></li>`;
  if (item.type === 'bot')
    return line(
      index,
      'Bot',
      item.absent ? `Le bot n’est pas sur le serveur de ${item.name}` : `Le bot a un problème chez ${item.name}`,
      item.error || 'Un administrateur du serveur doit l’inviter.',
      'Voir'
    );
  if (item.type === 'conflict')
    return line(
      index,
      item.game === 'lmu' ? 'LMU' : 'iRacing',
      conflictTitle(item),
      item.registrations ? plural(item.registrations, 'inscrit') : 'Aucun inscrit',
      'Comparer'
    );
  if (item.type === 'error')
    return line(
      index,
      'Erreur',
      item.message || ERROR_KINDS[item.sample?.kind] || 'Erreur sans message',
      `${item.count} fois, ${pageName(item.page)}. Dernière ${stamp(item.last)}.`,
      'Voir'
    );
  return line(
    index,
    'Plugin',
    `${item.pilot} ${REPORT_KINDS[item.kind] || 'envoie un retour'}`,
    item.note || `${item.community}, ${stamp(item.at)}`,
    'Lire'
  );
}

export function verifyMarkup() {
  const {todo, platform, lmu, iracing} = state,
    none = (...types: string[]) => !todo.some(item => types.includes(item.type)),
    present = platform.communities.filter((item: Row) => item.botPresent).length,
    checks = [
      lmu?.history?.[0] && `LMU vérifié ${stamp(lmu.history[0].started_at)}.`,
      iracing?.history?.[0] && `iRacing vérifié ${stamp(iracing.history[0].started_at)}.`
    ].filter(Boolean);
  const fine = [
    none('bot', 'discord') && ['Bot Discord', `Présent sur ${plural(present, 'serveur')}.`],
    none('conflict') && ['Calendriers', checks.join(' ') || 'Rien à comparer.'],
    none('error') && ['Site', 'Aucune erreur ces 14 derniers jours.'],
    none('report') && ['Plugin SimHub', 'Aucun retour à lire.']
  ].filter(Boolean) as string[][];
  return `${todo.length ? `<ul class="sp-lines">${todo.map(todoLine).join('')}</ul>` : '<p class="sp-empty">Rien à vérifier.</p>'}
    ${fine.length ? `<h2 class="sp-title">Tout va bien ici</h2><ul class="sp-grid is-fine">${fine.map(([title, text]) => `<li class="sp-card"><strong class="sp-ok">✓ ${esc(title)}</strong><small>${esc(text)}</small></li>`).join('')}</ul>` : ''}
    ${platform.testSite ? '<div data-dev-tools></div>' : ''}`;
}

const device = (agent: string) =>
  /iPhone/.test(agent)
    ? 'iPhone'
    : /iPad/.test(agent)
      ? 'iPad'
      : /Android/.test(agent)
        ? 'Android'
        : /Mac OS/.test(agent)
          ? 'Mac'
          : /Windows/.test(agent)
            ? 'Windows'
            : 'inconnu';
function openError(item: Row, done: () => Promise<void>) {
  const {sample} = item;
  const rows = [
    ['Quand', item.times.map(stamp).join('\n') + (item.count > item.times.length ? `\net ${item.count - item.times.length} autres` : '')],
    ['Où', `${pageName(item.page)}${item.communities.length ? `, chez ${item.communities.join(', ')}` : ''}`],
    ['Appareil', `${device(sample.user_agent || '')}${sample.online ? '' : ', hors ligne'}`],
    ['Demande', [sample.method, sample.api_path].filter(Boolean).join(' ')],
    ['Détail', sample.detail]
  ].filter(([, value]) => value);
  const sheet = openSheet(`${sheetHead(item.message || ERROR_KINDS[sample.kind] || 'Erreur sans message', `${item.count} fois en 14 jours`)}
    <table class="sp-table"><tbody>${rows.map(([name, value]) => `<tr><th scope="row">${esc(name)}</th><td>${esc(value)}</td></tr>`).join('')}</tbody></table>
    <p class="sp-muted">Si l’erreur revient, elle réapparaît ici.</p><p class="sp-status" role="status" data-sheet-status></p>
    <div class="sp-actions"><button type="button" class="sp-button" data-copy-error>Copier le détail</button><button type="button" class="sp-button is-primary" data-close-error>C’est réglé</button></div>`);
  sheet.querySelector('[data-copy-error]').addEventListener('click', () => {
    const {created_at, community, ...detail} = sample;
    void copyText(
      JSON.stringify({page: item.page, count: item.count, last: new Date(item.last * 1000).toISOString(), ...detail}, null, 2),
      'Détail copié.'
    );
  });
  sheet.querySelector('[data-close-error]').addEventListener('click', async () => {
    try {
      await api('/api/platform/errors', 'DELETE', {message: item.message, page: item.page, last: item.last});
      closeSheet();
      say('Erreur réglée.');
      await done();
    } catch (error: any) {
      sheetError(error.message);
    }
  });
}

function openReport(item: Row, done: () => Promise<void>) {
  const path = `/api/platform/reports/${encodeURIComponent(item.id)}`;
  const sheet =
    openSheet(`${sheetHead(`${item.pilot} ${REPORT_KINDS[item.kind] || 'envoie un retour'}`, [item.community, stamp(item.at), item.version && `plugin ${item.version}`].filter(Boolean).join(' · '))}
    ${item.note ? `<blockquote>${esc(item.note)}</blockquote>` : '<p class="sp-muted">Sans message.</p>'}<p class="sp-status" role="status" data-sheet-status></p>
    <div class="sp-actions"><button type="button" class="sp-button" data-report-file>Télécharger le journal</button><button type="button" class="sp-button is-primary" data-report-read>C’est lu</button></div>`);
  sheet.querySelector('[data-report-file]').addEventListener('click', async () => {
    try {
      const {data} = await api(path);
      const {type, ...about} = item;
      download(`retour-${item.pilot}-${new Date(item.at * 1000).toISOString().slice(0, 16)}.json`, {...about, data});
    } catch (error: any) {
      sheetError(error.message);
    }
  });
  sheet.querySelector('[data-report-read]').addEventListener('click', async () => {
    try {
      await api(path, 'PATCH');
      closeSheet();
      await done();
    } catch (error: any) {
      sheetError(error.message);
    }
  });
}

export function openTodo(index: number, done: () => Promise<void>) {
  const item = state.todo[index];
  if (!item) return;
  if (item.type === 'request') openRequest(item.id, done);
  else if (item.type === 'bot') openCommunity(item.slug, done);
  else if (item.type === 'conflict') openCompare(item.game, item.key, done);
  else if (item.type === 'error') openError(item, done);
  else if (item.type === 'report') openReport(item, done);
}
