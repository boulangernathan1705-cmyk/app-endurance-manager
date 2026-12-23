// Static, delegated-event views only: compare generated source, never translated live HTML.
// A changed page, access scope or unexpected structure falls back to a normal full render.
const rendered = new WeakMap();
export function invalidateStaticHtml(root: HTMLElement) {
  rendered.delete(root);
}
const sameNodes = (saved: Node[], live: ArrayLike<Node>) => saved.length === live.length && saved.every((node, i) => node === live[i]);
const query = (root: HTMLElement | DocumentFragment, selector: string): any[] =>
  selector ? Array.from(root.querySelectorAll(selector)) : [];
const attrs = ['class', 'style'];
function partition(root: HTMLElement, html: string, regions: string, shell: string) {
  const template = root.ownerDocument.createElement('template');
  template.innerHTML = html;
  const nodes = query(template.content, regions),
    shells = query(template.content, shell);
  // Only disjoint regions; shell elements may contain regions but must not be inside one.
  if (
    nodes.some((node, i) => nodes.some((other, j) => i !== j && node.contains(other))) ||
    shells.some(node => nodes.some(region => region === node || region.contains(node)))
  )
    return null;
  const parts = nodes.map(node => node.outerHTML);
  const values = shells.map(node => attrs.map(name => node.getAttribute(name)));
  for (const node of shells) for (const name of attrs) node.removeAttribute(name);
  for (const [i, node] of nodes.entries()) node.replaceWith(root.ownerDocument.createComment('em-region-' + i));
  return {skeleton: template.innerHTML, nodes, parts, values};
}
function remember(root: HTMLElement, html: string, scope: string, regions: string, shell: string) {
  rendered.set(root, {
    html,
    scope,
    regions,
    shell,
    nodes: Array.from(root.childNodes),
    parts: query(root, regions),
    shells: query(root, shell)
  });
}
export function commitStaticHtml(
  root: HTMLElement,
  html: string,
  scope: string,
  {regions = '', shell = '', force = false, rebuildOnShellChange = false} = {}
) {
  const prior = rendered.get(root);
  const stable =
    prior &&
    !force &&
    prior.scope === scope &&
    prior.regions === regions &&
    prior.shell === shell &&
    sameNodes(prior.nodes, root.childNodes) &&
    sameNodes(prior.parts, query(root, regions)) &&
    sameNodes(prior.shells, query(root, shell));
  if (stable && prior.html === html) return false;
  if (stable && regions && prior.parts.length) {
    const before = partition(root, prior.html, regions, shell),
      after = partition(root, html, regions, shell);
    if (
      before &&
      after &&
      before.skeleton === after.skeleton &&
      before.parts.length === prior.parts.length &&
      (!rebuildOnShellChange || JSON.stringify(before.values) === JSON.stringify(after.values)) &&
      before.values.length === prior.shells.length &&
      after.values.length === prior.shells.length
    ) {
      for (const [i, node] of prior.shells.entries())
        for (const [j, name] of attrs.entries()) {
          const value = after.values[i][j];
          if (value !== before.values[i][j]) {
            if (value === null) node.removeAttribute(name);
            else node.setAttribute(name, value);
          }
        }
      for (const [i, node] of prior.parts.entries()) if (before.parts[i] !== after.parts[i]) node.replaceWith(after.nodes[i]);
      remember(root, html, scope, regions, shell);
      return true;
    }
  }
  root.innerHTML = html;
  remember(root, html, scope, regions, shell);
  return true;
}
