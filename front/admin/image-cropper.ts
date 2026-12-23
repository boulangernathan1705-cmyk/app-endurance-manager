// Banner: cropped to 2048 × 512 in the browser (centre) and compressed, WebP (JPEG where WebP is not available).
// Framing of a new banner by the admin: the image is dragged in a 2048 × 512 frame and zoomed with a slider
// (or the mouse wheel); it always covers the whole frame.
// Le cadrage en cours : {canvas, bitmap, zoom, x, y} ; x et y restent vides jusqu'au premier dessin.
let cropper: any = null;

export const cropCanvas = () => cropper?.canvas;
export function resetCropper() {
  cropper = null;
}
function drawCropper() {
  const {canvas, bitmap, zoom, whole} = cropper,
    W = canvas.width,
    H = canvas.height;
  // A logo of any shape is shown whole; the other pictures cover their frame.
  const scale = Math[whole ? 'min' : 'max'](W / bitmap.width, H / bitmap.height) * zoom,
    w = bitmap.width * scale,
    h = bitmap.height * scale;
  const kept = (at: number | null, room: number) => (room >= 0 ? room / 2 : Math.min(0, Math.max(room, at ?? room / 2)));
  cropper.x = kept(cropper.x, W - w);
  cropper.y = kept(cropper.y, H - h);
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, W, H);
  context.drawImage(bitmap, cropper.x, cropper.y, w, h);
}
export function setZoom(zoom: number) {
  const W = cropper.canvas.width,
    H = cropper.canvas.height;
  // Zoom around the centre of the frame.
  const ratio = zoom / cropper.zoom;
  cropper.x = W / 2 - (W / 2 - cropper.x) * ratio;
  cropper.y = H / 2 - (H / 2 - cropper.y) * ratio;
  cropper.zoom = zoom;
  drawCropper();
}
export async function openCropper(file: File, container: HTMLElement) {
  const bitmap = await createImageBitmap(file);
  const kind = container.dataset.imageKind!,
    square = kind !== 'banner';
  container.querySelector('.banner-cropper')?.remove();
  const box = document.createElement('div');
  box.className = `banner-cropper${square ? ` ${kind}-cropper` : ''}`;
  box.innerHTML = `<div class="banner-crop-frame"><canvas width="${square ? 512 : 2048}" height="512" aria-label="${square ? 'Cadrage du logo' : 'Cadrage de la bannière'}"></canvas></div>
    <label class="banner-crop-zoom">Zoom<input type="range" min="1" max="4" step="0.01" value="1" data-banner-zoom></label>
    <p class="members-help">Fais glisser l’image pour choisir la partie visible, et zoome si besoin.</p>
    <div class="settings-actions"><button type="button" class="primary-button" data-banner-save>${square ? 'Enregistrer le logo' : 'Enregistrer la bannière'}</button><button type="button" class="secondary-button" data-banner-cancel>Annuler</button></div>`;
  const shown = container.querySelector('.settings-banner-preview');
  shown.after(box);
  shown.hidden = true;
  const canvas = box.querySelector('canvas');
  cropper = {canvas, bitmap, zoom: 1, x: null, y: null, whole: kind === 'event'};
  drawCropper();
  let drag: {x: number; y: number} | null = null;
  canvas.addEventListener('pointerdown', (event: any) => {
    drag = {x: event.clientX, y: event.clientY};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event: any) => {
    if (!drag) return;
    const ratio = canvas.width / canvas.getBoundingClientRect().width;
    cropper.x += (event.clientX - drag.x) * ratio;
    cropper.y += (event.clientY - drag.y) * ratio;
    drag = {x: event.clientX, y: event.clientY};
    drawCropper();
  });
  canvas.addEventListener('pointerup', () => {
    drag = null;
  });
  canvas.addEventListener(
    'wheel',
    (event: any) => {
      event.preventDefault();
      const slider = box.querySelector('[data-banner-zoom]');
      slider.value = Math.min(4, Math.max(1, cropper.zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08)));
      setZoom(Number(slider.value));
    },
    {passive: false}
  );
}
export function closeCropper(container: HTMLElement) {
  container.querySelector('.banner-cropper')?.remove();
  const preview = container.querySelector('.settings-banner-preview');
  if (preview) preview.hidden = false;
  cropper = null;
}
export async function bannerImage(canvas: HTMLCanvasElement) {
  for (const quality of [0.85, 0.75, 0.62, 0.5]) {
    let blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
    if (blob?.type !== 'image/webp') blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= 600000) return blob;
  }
  throw new Error('Cette image reste trop lourde : essaie une image plus simple.');
}
// Logo of the events: its transparency is kept.
export async function eventLogoImage(canvas: HTMLCanvasElement) {
  for (const [type, quality] of [['image/webp', 0.9], ['image/webp', 0.7], ['image/png']] as [string, number?][]) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
    if (blob?.type === type && blob.size <= 600000) return blob;
  }
  throw new Error('Cette image reste trop lourde : essaie une image plus simple.');
}
// Logo of the bot: Discord takes PNG or JPEG only (PNG keeps the transparency).
export async function botImage(canvas: HTMLCanvasElement) {
  for (const [type, quality] of [['image/png'], ['image/jpeg', 0.9], ['image/jpeg', 0.75]] as [string, number?][]) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
    if (blob && blob.size <= 1000000) return blob;
  }
  throw new Error('Cette image reste trop lourde : essaie une image plus simple.');
}
