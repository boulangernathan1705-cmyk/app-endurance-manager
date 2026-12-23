// « Bienvenue »: a new community sets three things (the bot, who comes in, the channels), each with an answer to keep.
// The page goes away once they are done. « Inviter des membres »: a message ready to paste on Discord.
import type {Row} from '../types.ts';
import {api, copyText, esc, openSheet, say, sheetError, sheetHead} from '../space-ui.ts';
import {accesses, roles, state, type Refresh} from './state.ts';
import {BOT_NAMES} from './discord-answers.ts';
import {proposeDiscord, startFrom} from './discord-page.ts';

const botDone = () => state.setup.guild?.botPresent === true;
const rolesDone = () => state.setup.rolesConfigured === true;
const discordDone = () => state.setup.recapSetupRequired !== true;
export const welcomeLeft = () => !botDone() || !rolesDone() || !discordDone();
// Nobody comes in before the first two: the space opens on this page.
export const welcomeFirst = () => !botDone() || !rolesDone();

// The usual answer: the whole server enters as « Pilote », the staff administers.
function proposal() {
  const pilot = accesses().find(
      access => access.rights.includes('endurance') && !access.rights.includes('crews') && !access.rights.includes('solo_safe')
    ),
    admin = accesses().find(access => access.rights.includes('admin'));
  const everyone = roles().find(role => role.name === '@everyone'),
    staff = roles().filter(role => !role.administrator && /^(staff|admins?|administrateurs?|fondateurs?)$/i.test(role.name.trim()));
  return [...(everyone && pilot ? [{role: everyone, access: pilot}] : []), ...(admin ? staff.map(role => ({role, access: admin})) : [])];
}
const list = (lines: string[]) =>
  `<ul class="sp-rights">${lines.map(line => `<li>${CHECK}<span translate="no">${line}</span></li>`).join('')}</ul>`;
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
export function welcomeMarkup() {
  const {setup} = state;
  const step = (title: string, done: boolean, now: boolean, text: string, more = '') =>
    `<li class="sp-card sp-step${done ? ' is-done' : now ? ' is-now' : ''}"><div class="sp-card-title"><strong>${title}</strong>${done ? '<small class="sp-ok">✓ Fait</small>' : ''}</div><p class="sp-muted">${text}</p>${done ? '' : more}</li>`;
  const admins = roles().filter(role => role.administrator);
  return `<p class="sp-lead">Trois réglages et tes pilotes peuvent s’inscrire.</p><ul class="sp-grid">
    ${step(
      'Le bot',
      botDone(),
      true,
      botDone()
        ? `Il est sur ${esc(setup.guild?.name || 'ton serveur')}.`
        : 'Il lit les rôles de ton serveur : c’est lui qui ouvre le site à tes membres.',
      `<div class="sp-actions">${setup.botInviteUrl ? `<a class="sp-button is-primary" href="${esc(setup.botInviteUrl)}" target="_blank" rel="noopener">Inviter le bot</a>` : ''}<button type="button" class="sp-button" data-refresh>C’est fait</button></div>`
    )}
    ${step(
      'Qui peut entrer',
      rolesDone(),
      botDone(),
      rolesDone() ? 'Tes rôles sont rangés dans des accès.' : 'Le plus courant : tout ton serveur s’inscrit, ton staff administre.',
      botDone()
        ? `${list([...proposal().map(({role, access}) => `${esc(role.name)} : ${esc(access.name)}`), ...admins.map(role => `${esc(role.name)} : tout, comme sur Discord`)])}<div class="sp-actions"><a class="sp-button" href="#acces">Choisir</a><button type="button" class="sp-button is-primary" data-welcome-roles>Garder</button></div>`
        : ''
    )}
    ${step(
      'Tes salons',
      discordDone(),
      botDone() && rolesDone(),
      discordDone() ? 'Le bot sait où écrire.' : 'Où le bot annonce les courses et ouvre les fils.',
      botDone()
        ? `<div data-welcome-discord><p class="sp-muted">Lecture de tes salons…</p></div><div class="sp-actions"><button type="button" class="sp-button" data-welcome-edit>Modifier</button><button type="button" class="sp-button is-primary" data-welcome-channels disabled>Garder</button></div>`
        : ''
    )}</ul><p class="sp-muted">Cette page disparaît une fois les trois réglages faits.</p>`;
}
export async function keepProposal(button: HTMLButtonElement, refresh: Refresh) {
  button.disabled = true;
  try {
    for (const {role, access} of proposal()) await api(`/api/community/roles/${role.id}`, 'PUT', {rights: access.rights});
    await refresh();
    say('Tes membres peuvent entrer');
  } catch (error: any) {
    button.disabled = false;
    say(error.message);
  }
}

/* ---------- « Tes salons »: the channels with the right name, else the bot's own category ---------- */
let channels: Awaited<ReturnType<typeof proposeDiscord>> | null = null;
export async function proposeChannels(app: HTMLElement) {
  const box = app.querySelector('[data-welcome-discord]');
  if (!box) return;
  try {
    channels ||= await proposeDiscord();
    const {answers, places, plan} = channels,
      name = (id: string) => `# ${esc(places.find(item => item.id === id.replace('in:', ''))?.name || '')}`;
    box.innerHTML = `${list([
      ...(answers.mode === 'general'
        ? [`${name(answers.week.lmu)} : courses LMU`, `${name(answers.week.iracing)} : courses iRacing`]
        : [`« ${BOT_NAMES.main} » : une catégorie du bot, avec toutes les courses`]),
      ...(answers.announce ? [`${name(answers.announce)} : affiche du jour`] : [])
    ])}<p class="sp-muted">${esc(plan.summary)}</p>`;
    (app.querySelector('[data-welcome-channels]') as HTMLButtonElement).disabled = false;
  } catch (error: any) {
    box.innerHTML = `<p class="sp-status">${esc(error.message)}</p>`;
  }
}
export function useChannels() {
  if (channels) startFrom(channels.answers);
  location.hash = 'discord';
}
export async function keepChannels(button: HTMLButtonElement, refresh: Refresh) {
  button.disabled = true;
  try {
    const result = await api('/api/community/discord', 'PUT', {layout: channels!.layout});
    channels = null;
    await refresh();
    say(result.published ? 'Le bot prépare tes salons' : result.error || 'Enregistré, le bot réessaiera');
  } catch (error: any) {
    button.disabled = false;
    say(error.message);
  }
}

export function openInvite(refresh: Refresh) {
  const {setup} = state,
    site = `${setup.siteUrl || location.origin}/`;
  const message = `🏁 Nos courses s’organisent maintenant sur Endurance Manager !\n👉 ${site}\n\nConnecte-toi avec ton compte Discord : tu retrouves nos courses et tu t’inscris en deux clics.`;
  const open = accesses()
    .filter(access => access.roles.length && !access.rights.includes('admin'))
    .map((access: Row) => access.name);
  const sheet = openSheet(`${sheetHead('Inviter des membres', 'Un message prêt à coller sur ton Discord')}
    <blockquote translate="no">${esc(message)}</blockquote>
    <div class="sp-actions is-left"><button type="button" class="sp-button is-primary" data-copy-message>Copier le message</button><button type="button" class="sp-button" data-copy-link>Copier le lien</button></div>
    ${open.length ? `<small>Entrent : ceux qui ont l’accès ${esc(open.join(', '))}.</small>` : '<small class="sp-warn">Aucun rôle n’ouvre encore le site.</small>'}
    <form class="sp-form"><label><span>Invitation de ton Discord</span><input name="invite" type="url" placeholder="https://discord.gg/…" value="${esc(setup.discordInviteUrl || '')}"><small>Montrée à ceux qui ne sont pas encore sur ton serveur.</small></label>
      <p class="sp-status" data-sheet-status role="alert"></p><div class="sp-actions"><button class="sp-button">Enregistrer</button></div></form>`);
  sheet.querySelector('[data-copy-message]')!.addEventListener('click', () => void copyText(message, 'Message copié'));
  sheet.querySelector('[data-copy-link]')!.addEventListener('click', () => void copyText(site, 'Lien copié'));
  sheet.querySelector('form')!.addEventListener('submit', async (event: any) => {
    event.preventDefault();
    try {
      await api('/api/community/invite', 'PATCH', {url: event.target!.elements.invite.value.trim() || null});
      sheet.close();
      await refresh();
      say('Invitation enregistrée');
    } catch (error: any) {
      sheetError(error.message);
    }
  });
}
