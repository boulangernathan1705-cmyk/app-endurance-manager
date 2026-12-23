import {test, expect} from '@playwright/test';

test('static regions update only changed blocks, including grid sizing, and fall back safely', async ({page}) => {
  await page.goto('/lmu/');
  const result = await page.evaluate(async () => {
    const {commitStaticHtml} = await import('/front/app/static-render.mjs');
    const root: any = document.createElement('div');
    document.body.append(root);
    const markup = (label, style = '--cols:1fr 1fr', extra = '') =>
      '<section class="grid" style="' +
      style +
      '"><article class="day"><button>Unchanged</button></article><article class="day">' +
      label +
      '</article>' +
      extra +
      '</section>';
    const config = {regions: '.day', shell: '.grid'};
    commitStaticHtml(root, markup('Before'), 'community-a', config);
    const first = root.querySelector('.day'),
      button = first.firstElementChild,
      second = first.nextElementSibling;
    button.focus();
    button.textContent = 'Translated';
    commitStaticHtml(root, markup('After', '--cols:2fr 1fr'), 'community-a', config);
    const partial = {
      first: first === root.querySelector('.day'),
      second: second !== root.querySelectorAll('.day')[1],
      text: button.textContent,
      focus: document.activeElement === button,
      style: root.querySelector('.grid').style.getPropertyValue('--cols'),
      changed: root.querySelectorAll('.day')[1].textContent
    };
    commitStaticHtml(root, markup('After', '--cols:2fr 1fr', '<aside>New layout</aside>'), 'community-a', config);
    const structuralFallback = first !== root.querySelector('.day');
    const previous = root.querySelector('.day');
    commitStaticHtml(root, markup('After', '--cols:2fr 1fr', '<aside>New layout</aside>'), 'community-b', config);
    const scopeFallback = previous !== root.querySelector('.day');
    const replacement = root.querySelector('.day').cloneNode(true);
    root.querySelector('.day').replaceWith(replacement);
    commitStaticHtml(root, markup('After', '--cols:2fr 1fr', '<aside>New layout</aside>'), 'community-b', config);
    const externalFallback = replacement !== root.querySelector('.day');
    root.remove();
    return {partial, structuralFallback, scopeFallback, externalFallback};
  });
  expect(result).toEqual({
    partial: {first: true, second: true, text: 'Translated', focus: true, style: '2fr 1fr', changed: 'After'},
    structuralFallback: true,
    scopeFallback: true,
    externalFallback: true
  });
});

test('calendar grid geometry changes rebuild the layout, stable geometry preserves days', async ({page}) => {
  await page.goto('/lmu/');
  const result = await page.evaluate(async () => {
    const {commitStaticHtml} = await import('/front/app/static-render.mjs');
    const root: any = document.createElement('div');
    document.body.append(root);
    const html = (width, label) =>
      '<section class="grid" style="--cols:' +
      width +
      '"><article class="day">A</article><article class="day">' +
      label +
      '</article></section>';
    const config = {regions: '.day', shell: '.grid', rebuildOnShellChange: true};
    commitStaticHtml(root, html('1fr 1fr', 'B'), 'same', config);
    const first = root.querySelector('.day');
    commitStaticHtml(root, html('1fr 1fr', 'C'), 'same', config);
    const stable = first === root.querySelector('.day');
    commitStaticHtml(root, html('1fr 2fr', 'C'), 'same', config);
    const rebuilt = first !== root.querySelector('.day');
    root.remove();
    return {stable, rebuilt};
  });
  expect(result).toEqual({stable: true, rebuilt: true});
});
