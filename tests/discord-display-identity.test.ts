import test from 'node:test';
import assert from 'node:assert/strict';
import {discordRoleColor, publicIdentity} from '../server/discord-display-identity.ts';
import {roleTextStyle, initials, reviewAvatarUrl} from '../front/discord-display-identity.ts';
test('highest colored role wins, including Discord snowflake tie-break', () => {
  const roles = [
    {id: '10', position: 5, color: 0},
    {id: '12', position: 4, color: 0x123456},
    {id: '11', position: 4, color: 0xff8800},
    {id: '9', position: 3, color: 0xabcdef}
  ];
  assert.equal(discordRoleColor(roles, ['10', '12', '11', '9']), '#ff8800');
  assert.equal(discordRoleColor(roles, ['10']), '');
  assert.equal(discordRoleColor(roles, ['9']), '#abcdef');
});
test('public fields omit unavailable values and validate markup', () => {
  const hash = 'a'.repeat(32),
    id = '123456789012345678';
  assert.deepEqual(publicIdentity({user_id: id, discord_avatar: hash, discord_role_color: '#123456'}), {
    avatarUrl: 'https://cdn.discordapp.com/avatars/' + id + '/' + hash + '.png?size=128',
    roleColor: '#123456'
  });
  assert.deepEqual(publicIdentity({user_id: id, discord_avatar: 'https://bad.example', discord_role_color: 'red;display:none'}), {});
  assert.equal(roleTextStyle({roleColor: 'red;display:none'}), '');
  assert.equal(roleTextStyle({roleColor: '#ffffff'}), ' style="color:#ffffff"');
  assert.notEqual(roleTextStyle({roleColor: '#000001'}), ' style="color:#000001"');
  assert.equal(initials('Befa Rivet'), 'BR');
});

test('own comments reuse the matching session avatar, never another author', () => {
  const prev = globalThis.document,
    id = '123456789012345678',
    hash = 'b'.repeat(32);
  (globalThis as any).document = {cookie: 'em_discord_avatar=' + id + '%3A' + hash};
  try {
    const viewer = {id, name: 'Nathan'},
      expected = 'https://cdn.discordapp.com/avatars/' + id + '/' + hash + '.png?size=128';
    assert.equal(reviewAvatarUrl({mine: true}, viewer), expected);
    assert.equal(reviewAvatarUrl({mine: false, author: 'Nathan'}, viewer), '');
    assert.equal(reviewAvatarUrl({mine: true}, {id: '222222222222222222'}), '');
    assert.equal(reviewAvatarUrl({mine: false, avatarUrl: expected}, viewer), expected);
    assert.equal(reviewAvatarUrl({mine: false, avatarUrl: 'https://example.com/image'}, viewer), '');
    assert.equal(initials('[FMT] Nathan'), 'N');
    assert.equal(initials('Léa (démo)'), 'LD');
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});
