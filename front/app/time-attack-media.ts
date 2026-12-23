// Time Attack image preparation and local form feedback.
function fileData(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error('Impossible de lire ce fichier.'));
    reader.readAsDataURL(file);
  });
}
async function compressTimeAttackImage(file: File, isLogo = false) {
  if (!file?.size) throw Error('Le fichier est vide.');
  if (
    file.size > 8 * 1024 * 1024 ||
    (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && !(!file.type && /\.(?:png|jpe?g|webp)$/i.test(file.name)))
  )
    throw Error('Choisis une image PNG, JPG ou WebP de moins de 8 Mo.');
  let image: any;
  // Decode directly from the file when possible; avoid blob: URLs blocked by browser policy.
  if (typeof createImageBitmap === 'function') {
    try {
      image = await createImageBitmap(file);
    } catch {
      /* fallback below */
    }
  }
  if (!image) {
    try {
      const source = await fileData(file);
      image = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = source;
      });
    } catch {
      throw Error('Impossible de lire cette image. Ouvre-la puis réenregistre-la en PNG ou JPG.');
    }
  }
  try {
    const w = image.width || image.naturalWidth,
      h = image.height || image.naturalHeight;
    if (!w || !h) throw Error('Les dimensions de cette image sont invalides.');
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Le navigateur ne permet pas de compresser cette image.');
    for (const size of isLogo ? [500, 350, 240] : [1400, 1100, 800, 600]) {
      const scale = Math.min(1, size / Math.max(w, h));
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const type of ['image/webp', 'image/jpeg'])
        for (const q of [0.85, 0.7, 0.5, 0.35]) {
          const value = canvas.toDataURL(type, q);
          if (value.startsWith('data:' + type + ';base64,') && value.length <= (isLogo ? 100000 : 400000)) return value;
        }
    }
    throw Error('Image trop volumineuse après compression.');
  } finally {
    image.close?.();
  }
}
export const previews = new WeakMap();
export function note(form: HTMLFormElement, msg: string) {
  const el = form.querySelector('[data-ta-live-note]') || form.querySelector('.ta-live-error') || document.createElement('p');
  el.className = 'ta-message ta-live-error';
  el.setAttribute('role', 'status');
  el.textContent = msg;
  el.hidden = !msg;
  if (!el.parentNode) form.append(el);
}
export async function prepareFiles(input: HTMLInputElement) {
  const files: File[] = Array.from(input.files || []),
    isLogo = input.name === 'logo',
    form = input.form as HTMLFormElement,
    container = form.querySelector('[data-ta-preview="' + input.name + '"]');
  const task = (async () => {
    if (files.length > (isLogo ? 1 : 4)) throw Error('Quatre images maximum.');
    const result: string[] = [];
    for (const f of files) {
      try {
        result.push(await compressTimeAttackImage(f, isLogo));
      } catch (e) {
        throw Error(f.name + ' : ' + e.message);
      }
    }
    return result;
  })();
  previews.set(input, task);
  container.replaceChildren();
  note(form, '');
  try {
    const values = await task;
    if (previews.get(input) !== task) return;
    for (const value of values) {
      const img = document.createElement('img');
      img.src = value;
      img.alt = 'Aperçu de la nouvelle image';
      container.append(img);
    }
  } catch (e) {
    if (previews.get(input) === task) note(form, e.message);
  }
  return task;
}
