import test from 'node:test';
import assert from 'node:assert/strict';
import {accentLook, contrast} from '../shared/accent.ts';
import {readLinks} from '../shared/community-links.ts';

test('any colour gives readable texts and readable buttons, and stays exact on the buttons', () => {
  for (const colour of ['#8a15ff', '#ff7b00', '#50d779', '#000000', '#ffffff', '#0000ff', '#e5484d', '#777777']) {
    const look = accentLook(colour);
    assert.equal(look.fill, colour);
    assert.ok(contrast(look.text, '#1c2427') >= 4.5, `${colour} text`);
    assert.ok(contrast(look.fill, look.onFill) >= 4.3, `${colour} button`);
  }
  // Already readable: not changed.
  assert.equal(accentLook('#FF7B00').text, '#ff7b00');
});

test('the links of a community are whole https addresses, three at most', () => {
  const link = (url: string) => ({label: 'Site', url});
  assert.deepEqual(readLinks([link('javascript:alert(1)'), link('ftp://example.com'), link('exemple'), {url: 'https://example.com'}]), []);
  assert.equal(readLinks(Array(5).fill(link('https://example.com/'))).length, 3);
  assert.deepEqual(readLinks('x'), []);
});
