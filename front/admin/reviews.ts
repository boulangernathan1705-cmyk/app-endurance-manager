// « Avis reçus » (the card of the module « Avis des pilotes »): the races with an opinion, then the opinions of one race.
import type {Row} from '../types.ts';
import {api, esc, openSheet, plural, say, sheetHead} from '../space-ui.ts';

const PAGE = 20,
  REVIEWS = 50;
const stars = (value: unknown) => `${Number(value).toLocaleString('fr-FR', {maximumFractionDigits: 1})}/5 ★`;

export async function openReviews(offset = 0, event: {id: string; name: string} | null = null) {
  let data: Row;
  try {
    data = await api(`/api/event-reviews/admin?offset=${offset}${event ? `&event=${encodeURIComponent(event.id)}` : ''}`);
  } catch (error: any) {
    say(error.message);
    return;
  }
  const size = event ? REVIEWS : PAGE;
  const lines = event
    ? data.reviews.map(
        (review: Row) =>
          `<li><span><strong translate="no">${esc(review.author)}</strong><small>${review.rating == null ? '' : stars(review.rating)}</small>${esc(review.comment || 'Aucun commentaire')}</span>${review.comment ? `<button type="button" class="sp-button is-quiet" data-review-remove="${esc(review.key)}">Supprimer</button>` : ''}</li>`
      )
    : data.events.map(
        (item: Row) =>
          `<li><span><strong>${esc(item.name)}</strong><small>${item.average == null ? 'Aucune note' : stars(item.average)} · ${item.count} avis</small></span><button type="button" class="sp-button" data-review-event="${esc(item.id)}" data-review-name="${esc(item.name)}">Lire</button></li>`
      );
  const sheet = openSheet(`${sheetHead(event ? event.name : 'Avis reçus')}
    ${lines.length ? `<ul class="sp-rows">${lines.join('')}</ul>` : '<p class="sp-empty">Aucun avis pour le moment.</p>'}
    <div class="sp-actions is-left">${event ? '<button type="button" class="sp-button" data-review-back>Toutes les courses</button>' : ''}${offset ? '<button type="button" class="sp-button" data-review-page="-1">Précédent</button>' : ''}${data.more ? '<button type="button" class="sp-button" data-review-page="1">Suivant</button>' : ''}${data.devRun && !event ? '<button type="button" class="sp-button is-quiet" data-review-run>Lancer le passage des avis (dev)</button>' : ''}</div>`);
  sheet.querySelector('.sp-sheet-body')!.addEventListener('click', async (click: any) => {
    const button = click.target!.closest('button') as HTMLButtonElement | null;
    if (!button) return;
    const {dataset} = button;
    if (dataset.reviewEvent) await openReviews(0, {id: dataset.reviewEvent, name: dataset.reviewName || ''});
    else if ('reviewBack' in dataset) await openReviews();
    else if (dataset.reviewPage) await openReviews(Math.max(0, offset + Number(dataset.reviewPage) * size), event);
    else if (dataset.reviewRemove && event) {
      if (!dataset.sure) {
        dataset.sure = '1';
        button.textContent = 'Confirmer';
        return;
      }
      try {
        await api(`/api/events/${encodeURIComponent(event.id)}/review/messages/${encodeURIComponent(dataset.reviewRemove)}`, 'DELETE');
        await openReviews(offset, event);
        say('Commentaire supprimé, la note reste');
      } catch (error: any) {
        say(error.message);
      }
    } else if ('reviewRun' in dataset) {
      button.disabled = true;
      try {
        const {opened, archived} = await api('/api/event-reviews/dev-run', 'POST', {});
        say(`${plural(opened, 'course ouverte', 'courses ouvertes')}, ${plural(archived, 'discussion archivée', 'discussions archivées')}`);
      } catch (error: any) {
        say(error.message);
      }
      button.disabled = false;
    }
  });
}
