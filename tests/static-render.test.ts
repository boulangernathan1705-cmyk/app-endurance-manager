import test from 'node:test';
import assert from 'node:assert/strict';
import {commitStaticHtml, invalidateStaticHtml} from '../front/app/static-render.ts';
function root() {
  return {
    childNodes: [],
    writes: 0,
    set innerHTML(value) {
      this.writes++;
      this.childNodes = [{value}];
    }
  };
}
test('identical static markup preserves nodes and UI mutations', () => {
  const el: any = root();
  assert.equal(commitStaticHtml(el, '<button>Calendar</button>', 'a'), true);
  const child = el.childNodes[0];
  child.focused = true;
  assert.equal(commitStaticHtml(el, '<button>Calendar</button>', 'a'), false);
  assert.equal(el.childNodes[0], child);
  assert.equal(child.focused, true);
  assert.equal(el.writes, 1);
});
test('changed markup, scope, external root replacement and explicit invalidation redraw', () => {
  const el: any = root();
  commitStaticHtml(el, 'one', 'a');
  assert.equal(commitStaticHtml(el, 'two', 'a'), true);
  assert.equal(commitStaticHtml(el, 'two', 'b'), true);
  el.innerHTML = 'another page';
  assert.equal(commitStaticHtml(el, 'two', 'b'), true);
  invalidateStaticHtml(el);
  assert.equal(commitStaticHtml(el, 'two', 'b'), true);
  assert.equal(commitStaticHtml(el, 'two', 'b'), false);
});
