// Turns CHANGELOG.md into the content of the "Nouveautés" page (changelog.html).
// CHANGELOG.md stays the single source: its sections paste as-is into Discord, which reads Markdown.
// Only what the changelog uses is supported: # / ## / ### titles, "- " lists, paragraphs, **bold**,
// `code` and [links](https://…). Every other character is escaped.
// Who sees a line: under a "### … Pour les admins" title, admins only; a line starting with "**FMT** · ", only the
// pilots of that community. The page hides the others (front/changelog.ts).

const escape = (value: string) =>
  String(value).replace(
    /[&<>"']/g,
    char => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Record<string, string>)[char]
  );

function inline(text: string) {
  return escape(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\(((?:https:\/\/|\/)[^)\s]+)\)/g, '<a href="$2">$1</a>');
}

// Releases keep their version history in Markdown; the page combines their notes by day. The lines « Pour les admins »
// of all the versions of a day come last, under one title.
const ADMIN_TITLE = /^### .*pour les admins/i;
function dailyNotes(markdown: string) {
  const intro = [],
    groups = [],
    days = new Map();
  let current,
    admin = false;
  for (const line of String(markdown).split('\n')) {
    if (line.startsWith('## ')) {
      admin = false;
      const heading = line.slice(3).trim();
      const date = heading.match(/ — (\d{1,2} [^\d]+ \d{4})$/)?.[1];
      const key = date
        ?.normalize('NFC')
        .toLocaleLowerCase('fr-FR')
        .replace(/^0(?=\d)/, '');
      current = key ? days.get(key) : null;
      if (!current) {
        current = {title: date || heading, lines: [], admin: []};
        groups.push(current);
        if (key) days.set(key, current);
      }
    } else if (current) {
      if (line.startsWith('### ')) admin = ADMIN_TITLE.test(line);
      // The first admin title is kept for the whole day.
      if (admin && line.startsWith('### ') && current.admin.length) continue;
      (admin ? current.admin : current.lines).push(line);
    } else intro.push(line);
  }
  return [...intro, ...groups.flatMap(group => [`## ${group.title}`, ...group.lines, ...group.admin])].join('\n');
}

export function changelogHtml(markdown: string) {
  const out = [];
  let list = false,
    section = false,
    admin = false,
    heading = '';
  const closeList = () => {
    if (list) {
      out.push('</ul>');
      list = false;
    }
  };
  const closeSection = () => {
    closeList();
    if (section) {
      out.push('</section>');
      section = false;
    }
  };
  for (const raw of dailyNotes(markdown).split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      closeList();
      continue;
    }
    if (line.startsWith('#')) admin = false;
    if (line.startsWith('# ')) {
      closeSection();
      out.push(`<h1>${inline(line.slice(2))}</h1>`);
      continue;
    }
    if (line.startsWith('## ')) {
      closeSection();
      heading = '';
      out.push(`<section class="changelog-version"><h2>${inline(line.slice(3))}</h2>`);
      section = true;
      continue;
    }
    if (line.startsWith('### ')) {
      closeList();
      admin = /pour les admins/i.test(line);
      // Releases of the same day: one title for each kind of change.
      if (line !== heading) out.push(`<h3${admin ? ' data-admin' : ''}>${inline(line.slice(4))}</h3>`);
      heading = line;
      continue;
    }
    if (line.startsWith('- ')) {
      if (!list) {
        out.push('<ul>');
        list = true;
      }
      const community = line.match(/^- \*\*([^*]+)\*\* · /)?.[1];
      out.push(
        `<li${admin ? ' data-admin' : ''}${community ? ` data-community="${escape(community)}"` : ''}>${inline(line.slice(2))}</li>`
      );
      continue;
    }
    closeList();
    out.push(`<p${section ? '' : ' class="updated"'}>${inline(line)}</p>`);
  }
  closeSection();
  return out.join('\n');
}
