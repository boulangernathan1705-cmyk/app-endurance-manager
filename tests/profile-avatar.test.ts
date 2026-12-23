import {test} from 'node:test';
import assert from 'node:assert/strict';
import {avatarUrl} from '../front/profile-avatar.ts';

test('real avatars reuse profile fields or the matching Discord session, without a generic fallback', () => {
  const previous = globalThis.document;
  (globalThis as any).document = {cookie: 'em_discord_avatar=111111111111111111%3Aavatar_hash'};
  try {
    assert.equal(avatarUrl({avatarUrl: 'https://cdn.discordapp.com/photo.png'}, false), 'https://cdn.discordapp.com/photo.png');
    assert.equal(
      avatarUrl({id: '111111111111111111'}, false),
      'https://cdn.discordapp.com/avatars/111111111111111111/avatar_hash.png?size=128'
    );
    assert.equal(avatarUrl({id: '222222222222222222'}, false), '');
    assert.match(avatarUrl({id: '222222222222222222'}), /\/embed\/avatars\//);
    assert.equal(avatarUrl({id: 'anonymous'}, false), '');
    assert.equal(
      avatarUrl({id: '222222222222222222', discordAvatar: 'hash'}, false),
      'https://cdn.discordapp.com/avatars/222222222222222222/hash.png?size=128'
    );
    globalThis.document.cookie = 'em_discord_avatar=%broken';
    assert.equal(avatarUrl({}, false), '');
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});
