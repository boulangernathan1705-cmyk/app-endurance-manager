// The logo of a streamer, imported from his device: on a stream and on « Ma chaîne ».
import {esc} from './core.ts';
import {streamPanel} from './solo.ts';
import {isStreamLogo, STREAM_LOGO_MAX_LENGTH, STREAM_LOGO_MAX_FILE_SIZE} from '../../shared/stream.ts';

export const logoField = (
  logoUrl: string
) => `<div class="stream-logo-upload"><div class="stream-logo-preview" data-stream-logo-preview></div><div><strong>Ton logo, ton identité</strong><p class="creation-help">Importe le visuel de ton choix. Il conserve ses proportions.</p><label class="secondary-button stream-logo-pick">Importer un logo<input type="file" name="streamLogoFile" accept="image/png,image/jpeg,image/webp" data-stream-logo-file></label><button type="button" class="link-button" data-stream-logo-remove>Retirer</button><small>PNG, JPG ou WebP · 5 Mo max</small></div></div>
    <input type="hidden" name="logoUrl" value="${esc(logoUrl)}"><p class="stream-logo-status" data-stream-logo-status role="status"></p>`;
// The logo, else the initials, as on the card.
export function showLogo(form: HTMLFormElement) {
  const logoUrl = form.elements.logoUrl.value;
  form.querySelector('[data-stream-logo-preview]').innerHTML = streamPanel({
    details: {logoUrl, streamerName: form.elements.streamerName.value}
  });
  form.querySelector('[data-stream-logo-remove]').hidden = !logoUrl;
}
// Compress locally to a bounded raster data URL; the existing event JSON stores it without a new upload endpoint.
async function importLogo(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > STREAM_LOGO_MAX_FILE_SIZE)
    throw Error('Choisis une image PNG, JPG ou WebP de 5 Mo maximum.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw Error('Cette image ne peut pas être lue. Choisis un autre fichier.');
  }
  try {
    if (bitmap.width * bitmap.height > 40000000) throw Error('Cette image est trop grande. Choisis une version plus petite.');
    const canvas = document.createElement('canvas');
    for (const size of [256, 192, 128]) {
      const scale = Math.min(1, size / bitmap.width, size / bitmap.height);
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.65, 0.45]) {
        const logo = canvas.toDataURL('image/webp', quality);
        if (logo.length <= STREAM_LOGO_MAX_LENGTH && isStreamLogo(logo)) return logo;
      }
    }
    throw Error('Cette image reste trop lourde. Choisis une version plus simple.');
  } finally {
    bitmap.close();
  }
}
const formOf = (target: any) => target?.closest('form');
// The form hears an « input » each time its logo changes, as for its other fields.
const changed = (form: HTMLFormElement) => {
  showLogo(form);
  form.elements.logoUrl.dispatchEvent(new Event('input', {bubbles: true}));
};
if (typeof document !== 'undefined') {
  document.addEventListener('input', event => {
    if (event.target!.name === 'streamerName' && event.target!.form?.elements.logoUrl) showLogo(event.target!.form);
  });
  document.addEventListener('click', event => {
    const form = formOf(event.target!.closest?.('[data-stream-logo-remove]'));
    if (!form) return;
    form.elements.logoUrl.value = '';
    form.elements.streamLogoFile.value = '';
    form.querySelector('[data-stream-logo-status]').textContent = 'Logo retiré.';
    changed(form);
  });
  document.addEventListener('change', async event => {
    const field = event.target!,
      form = field.matches?.('[data-stream-logo-file]') && field.files?.[0] ? formOf(field) : null;
    if (!form) return;
    const status = form.querySelector('[data-stream-logo-status]'),
      submit = form.querySelector('[type="submit"]'),
      remove = form.querySelector('[data-stream-logo-remove]');
    field.disabled = true;
    submit.disabled = true;
    remove.disabled = true;
    form.dataset.logoBusy = 'true';
    status.textContent = 'Préparation du logo…';
    try {
      form.elements.logoUrl.value = await importLogo(field.files[0]);
      status.textContent = 'Logo prêt.';
      changed(form);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      field.value = '';
      field.disabled = false;
      submit.disabled = false;
      remove.disabled = false;
      delete form.dataset.logoBusy;
    }
  });
}
