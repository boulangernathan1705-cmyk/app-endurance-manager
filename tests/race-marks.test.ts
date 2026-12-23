import test from 'node:test';
import assert from 'node:assert/strict';
import {streamMark} from '../front/app/stream-mark.ts';
import {officialBadge} from '../front/app/official-badge.ts';

test('a stream without a link keeps the Twitch mark; each platform has its own', () => {
  const twitch = streamMark('https://www.twitch.tv/exemple');
  assert.equal(streamMark(''), twitch);
  assert.equal(streamMark(), twitch);
  assert.notEqual(streamMark('https://www.youtube.com/@exemple'), twitch);
  assert.notEqual(streamMark('https://kick.com/exemple'), twitch);
});

test('an official race is named as the game names it: Special Event in red, Championnat in orange', () => {
  const special: any = {official: true, eventType: 'special'},
    round: any = {official: true, eventType: 'lmu'},
    series: any = {official: true, eventType: 'private', format: 'solo'};
  assert.match(officialBadge(special), /class="official-badge is-official is-special".*>Special Event</);
  for (const event of [round, series]) assert.match(officialBadge(event), /class="official-badge is-official is-series".*>Championnat</);
  assert.match(officialBadge(special, 'community-tag'), /class="community-tag is-official is-special"/);
  assert.equal(officialBadge({eventType: 'special'} as any), '', 'a race of a community has no such badge');
});
