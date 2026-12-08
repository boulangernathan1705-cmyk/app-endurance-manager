// Only for static, delegated-event views. Do not use for forms or mounted widgets.
// Compare the generated source rather than translated/mutated DOM serialization.
// A different page replacing the root children invalidates the remembered source.
const rendered = new WeakMap();
export function invalidateStaticHtml(root) { rendered.delete(root); }
export function commitStaticHtml(root, html, scope) {
  const prior = rendered.get(root);
  const children = root.childNodes;
  if (prior && prior.html === html && prior.scope === scope &&
      prior.nodes.length === children.length &&
      prior.nodes.every((node, i) => node === children[i])) return false;
  root.innerHTML = html;
  rendered.set(root, {html, scope, nodes: Array.from(root.childNodes)});
  return true;
}
