import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {changelogHtml} from '../scripts/changelog.ts';
import {hasCode} from './source.ts';

test('the changelog page is generated from CHANGELOG.md', () => {
  const html = changelogHtml(
    '# Titre\n\nIntro.\n\n## v1.1 — 1 octobre 2026\n\n### Courses\n- **Nouveau** : `code` et [aide](/help.html)\n- <script>x</script>\n\n## v1.0\nTexte.'
  );
  assert.match(html, /<h1>Titre<\/h1>/);
  assert.match(html, /<section class="changelog-version"><h2>1 octobre 2026<\/h2>/);
  assert.match(html, /<li><strong>Nouveau<\/strong> : <code>code<\/code> et <a href="\/help\.html">aide<\/a><\/li>/);
  assert.match(html, /&lt;script&gt;/, 'markup in the changelog is escaped');
  assert.equal((html.match(/<section/g) || []).length, (html.match(/<\/section>/g) || []).length);
});

test('CHANGELOG.md starts with the upcoming version and every page links to it', () => {
  const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  hasCode(changelog, /^# Nouveautés d'Endurance Manager/);
  hasCode(changelog, /\r?\n## Septembre 2026\r?\n/);
  for (const page of ['index.html', 'game.html', 'members.html', 'help.html', 'privacy.html', 'changelog.html'])
    assert.match(readFileSync(new URL(`../${page}`, import.meta.url), 'utf8'), /href="\/changelog\.html"/, page);
});

test('all releases from the same day share one entry without losing changes', () => {
  const html = changelogHtml(`# Nouveautés
## v1.3 — 14 octobre 2026
- Correction A
## v1.2 — 13 octobre 2026
- Correction B
## v1.1 — 14 octobre 2026
### Inscriptions
- Correction C
## v1.0
- Sans date`);
  assert.equal((html.match(/<section /g) || []).length, 3);
  assert.equal((html.match(/<h2>14 octobre 2026<\/h2>/g) || []).length, 1);
  assert.match(html, /Correction A[\s\S]*Inscriptions[\s\S]*Correction C[\s\S]*<\/section>[\s\S]*13 octobre 2026/);
  assert.match(html, /<h2>v1\.0<\/h2>/);
  assert.match(html, /Sans date/);
  assert.doesNotMatch(html, /v1\.[123]/);
});

test('the published history has exactly one entry per date', () => {
  const markdown = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  // A version of the current month by its date, a past month by its name.
  const dates = [...markdown.matchAll(/^## (?:.* — )?(.+)$/gm)].map(match => match[1]);
  const html = changelogHtml(markdown);
  assert.equal((html.match(/<section /g) || []).length, new Set(dates).size);
  assert.equal((html.match(/<li[ >]/g) || []).length, (markdown.match(/^- /gm) || []).length);
});

test('admin and community lines are marked for the page to filter', () => {
  const html = changelogHtml(`# Nouveautés
## v1.2 — 14 octobre 2026
### 🔧 Corrections
- **Liens** : pour tous
- **FMT** · **Planning** : pour la FMT
### 🛠️ Pour les admins
- **Discord** : réglage
## v1.1 — 14 octobre 2026
### 🛠️ Pour les admins
- **TDZ** · **Discord** : réglage TDZ`);
  assert.match(html, /<li><strong>Liens<\/strong>/);
  assert.match(html, /<li data-community="FMT"><strong>FMT<\/strong> · /);
  assert.match(html, /<h3 data-admin>🛠️ Pour les admins<\/h3>/);
  assert.match(html, /<li data-admin><strong>Discord<\/strong> : réglage<\/li>/);
  assert.match(html, /<li data-admin data-community="TDZ">/);
  assert.equal((html.match(/Pour les admins/g) || []).length, 1, 'one admin title per day');
});

test('only what is seen is announced: three lines a version, one short summary per past month', () => {
  const markdown = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  for (const section of markdown.split(/^## /m).slice(1)) {
    const [title] = section.split('\n'),
      [notes] = section.split(/^### .*Pour les admins/m);
    if (/^v\d/.test(title)) assert.ok((notes.match(/^- /gm) || []).length <= 3, title);
    assert.match(section, /^- /m, `${title} : une version sans changement visible ne s'annonce pas`);
  }
});

test('a pilot line stays a pilot line when an earlier version of the day ends with the admin lines', () => {
  const html = changelogHtml(`# Nouveautés
## v1.2 — 14 octobre 2026
- **Course** : pour tous
### 🛠️ Pour les admins
- **Planning** : réglage
## v1.1 — 14 octobre 2026
- **Absent** : pour tous`);
  assert.match(html, /<li><strong>Absent<\/strong>/);
  assert.match(html, /Absent[\s\S]*Pour les admins[\s\S]*Planning/);
});

test('the page asks who is viewing and the server answers with the communities of the pilot', () => {
  assert.match(readFileSync(new URL('../changelog.html', import.meta.url), 'utf8'), /src="\/front\/changelog\.mjs/);
  hasCode(readFileSync(new URL('../front/changelog.ts', import.meta.url), 'utf8'), /\/api\/changelog-audience/);
  hasCode(readFileSync(new URL('../server/worker.ts', import.meta.url), 'utf8'), /path === '\/api\/changelog-audience'/);
});
