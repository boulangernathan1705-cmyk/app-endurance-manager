import {test, expect} from '@playwright/test';

// The ratings and comments of an event: one click on a star saves, a failed action keeps the former rating
// and a failed refresh never leaves stale content on screen.
const session = {
  user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
  permissions: ['access', 'endurance'],
  access: 'member',
  discordReady: true,
  eventReviews: true,
  community: {id: 'alpha', slug: 'alpha', name: 'Alpha'},
  communities: []
};
const open = {
  available: true,
  canVote: true,
  own: null,
  canDelete: false,
  canReadThreads: false,
  canReply: false,
  average: null,
  count: null
};
const voted = {...open, canReact: true, own: {rating: 4.5, comment: 'Top 🏁', public: true}, canDelete: true, canReadThreads: true};
const closed = {
  available: true,
  canVote: false,
  own: {rating: 4, comment: 'Bien', public: true},
  canDelete: true,
  canReadThreads: false,
  canReply: false,
  average: null,
  count: null
};

async function setup(page, handler) {
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    if (path === '/api/events/ev/review/messages/a/heart')
      return route.fulfill({
        json:
          route.request().method() === 'GET'
            ? {authors: ['Nathan'], more: false}
            : {heartCount: route.request().method() === 'PUT' ? 1 : 0, hearted: route.request().method() === 'PUT'}
      });
    if (path === '/api/events/ev/review') return handler(route, route.request().method());
    if (path === '/api/events/ev/review/threads')
      return route.fulfill({
        json: {
          reviews: [{key: 'a', author: 'Alice', rating: 4, comment: 'Une discussion visible', createdAt: Date.now(), replyCount: 0}],
          more: false
        }
      });
    if (path === '/api/event-reviews/feed') return route.fulfill({json: {items: [], more: false, nextOffset: 0}});
    let data: any = {ok: true};
    if (path === '/api/session') data = session;
    else if (['/api/events', '/api/races'].includes(path)) data = {events: []};
    else if (path.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
  await page.goto('/lmu/');
  await page.waitForLoadState('networkidle');
}
const mount = page =>
  page.evaluate(async () => {
    const {mountReviewPage} = await import('/front/app/event-review.mjs');
    document.querySelector('#review-test')?.remove();
    const panel: any = document.createElement('section');
    panel.id = 'review-test';
    panel.className = 'event-review-panel';
    panel.dataset.topicReview = '';
    document.querySelector('#app')!.prepend(panel);
    await mountReviewPage(panel, 'ev');
  });
const rate = (panel, value) => panel.getByRole('button', {name: value + ' sur 5', exact: true});

test('one click on a star saves the rating, without another button', async ({page}) => {
  let state = open;
  const sent: any[] = [];
  let threadReads = 0;
  page.on('request', req => {
    if (new URL(req.url()).pathname === '/api/events/ev/review/threads') threadReads++;
  });
  await setup(page, (route, method) => {
    if (method === 'PUT') {
      sent.push(route.request().postDataJSON());
      state = voted;
      return route.fulfill({json: {ok: true}});
    }
    return route.fulfill({json: state});
  });
  await mount(page);
  const panel = page.locator('#review-test');
  await expect(panel).toContainText('Donne ta note');
  await expect(panel).toContainText('Pas encore de note');
  await expect(panel.getByRole('button', {name: /Donner une note|Publier ma note|Modifier ma note/})).toHaveCount(0);
  await rate(panel, '4,5').click();
  await expect(panel.locator('[data-own-label]')).toHaveText('Ta note : 4,5');
  await expect(panel.getByRole('status').first()).toHaveText('Ta note a été enregistrée.');
  await expect(rate(panel, '4,5')).toHaveAttribute('aria-pressed', 'true');
  // The keyboard stays on the star just chosen, and the same rating is not sent twice.
  await expect(rate(panel, '4,5')).toBeFocused();
  await rate(panel, '4,5').click();
  expect(sent).toEqual([{rating: 4.5, public: true}]);
  await mount(page);
  await expect(panel.getByText('Une discussion visible')).toBeVisible();
  await panel.getByRole('button', {name: 'Ajouter un cœur'}).click();
  await expect(panel.getByRole('button', {name: 'Retirer mon cœur'})).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', {name: 'Voir qui a réagi'}).click();
  await expect(panel.locator('.review-heart-names')).toContainText('Nathan');
  await panel.getByRole('button', {name: 'Retirer mon cœur'}).click();
  await expect(panel.getByRole('button', {name: 'Ajouter un cœur'})).toHaveAttribute('aria-pressed', 'false');
  expect(threadReads).toBe(1);
});

test('a failed action keeps the former rating, removing it says so', async ({page}) => {
  let state: any = voted,
    fail = true;
  await setup(page, (route, method) => {
    if (method !== 'GET') {
      if (fail) return route.fulfill({status: 500, json: {error: 'Serveur indisponible.'}});
      state = open;
      return route.fulfill({json: {ok: true}});
    }
    return route.fulfill({json: state});
  });
  await mount(page);
  const panel = page.locator('#review-test'),
    status = panel.locator('.review-rating-status');
  await rate(panel, '2').click();
  await expect(status).toHaveText('Serveur indisponible.');
  await expect(status).toBeVisible();
  await expect(rate(panel, '4,5')).toHaveAttribute('aria-pressed', 'true');
  fail = false;
  await panel.getByRole('button', {name: 'Retirer ma note'}).click();
  await expect(status).toHaveText('Ta note a été retirée.');
  await expect(panel.locator('[data-own-label]')).toHaveText('Donne ta note');
  await expect(panel.getByRole('button', {name: 'Retirer ma note'})).toHaveCount(0);
});

test('after the votes close, removing the last rating clears it even when the refresh fails', async ({page}) => {
  let deleted = false;
  await setup(page, (route, method) => {
    if (method === 'DELETE') {
      deleted = true;
      return route.fulfill({json: {ok: true}});
    }
    return deleted ? route.fulfill({status: 503, json: {error: 'Indisponible.'}}) : route.fulfill({json: closed});
  });
  await mount(page);
  const panel = page.locator('#review-test');
  await expect(panel).toContainText('Ta note : 4');
  await expect(panel.locator('[data-rate]')).toHaveCount(0);
  await panel.getByRole('button', {name: 'Retirer ma note'}).click();
  await expect(panel.locator('.review-rating-status')).toHaveText('Ta note a été retirée. Actualise la page pour voir la mise à jour.');
  await expect(panel).not.toContainText('Ta note : 4');
  await expect(panel.getByRole('button', {name: 'Retirer ma note'})).toHaveCount(0);
});

for (const width of [390, 1440])
  test('direct review links hide the race banner at ' + width + 'px', async ({page}) => {
    const id = '12345678-1234-4234-8234-123456789abc',
      start = Date.now() - 86400000;
    const event = {
      id,
      name: '2H de Spa',
      format: 'endurance',
      eventType: 'private',
      sim: 'lmu',
      circuit: 'spa',
      access: 'open',
      durationHours: 2,
      durationMinutes: 120,
      categories: ['GT3'],
      communityId: 'alpha',
      details: {},
      departures: [
        {
          id: '12345678-1234-4234-8234-123456789abd',
          date: new Date(start).toISOString().slice(0, 10),
          time: '19:00',
          startsAt: start,
          availability: [],
          crews: []
        }
      ]
    };
    let comments = 1;
    await page.setViewportSize({width, height: 844});
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url()),
        path = url.pathname;
      let data: any = {ok: true};
      if (path === '/api/session') data = session;
      else if (['/api/events', '/api/races'].includes(path)) data = {events: [event]};
      else if (path === '/api/events/' + id + '/review') data = {...voted, canReply: true, average: 4.5, count: 4, comments};
      else if (path === '/api/events/' + id + '/review/threads')
        data = {
          reviews: [
            {key: 'a', author: 'Alice', rating: 4, comment: 'Une discussion visible', createdAt: Date.now(), replyCount: 0},
            ...(comments > 1 ? [{key: 'b', author: 'Bob', comment: 'Un nouveau message', createdAt: Date.now(), replyCount: 0}] : [])
          ],
          more: false
        };
      else if (path.includes('notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({json: data});
    });
    await page.goto('/lmu/#event=' + id + '&view=reviews');
    await expect(page.locator('.review-page-head h1')).toHaveText('2H de Spa');
    await expect(page.locator('.review-page-head')).toHaveClass(/review-sim-lmu/);
    await expect(page.locator('.review-page-head h1')).toHaveCSS('color', 'rgb(229, 72, 77)');
    await expect(page.locator('#event-reviews')).toContainText('Une discussion visible');
    await expect(page.locator('#app .event-header,#app .endurance-detail-hero,#app .race-controls')).toHaveCount(0);
    await expect(page.locator('header.site-hero')).toBeVisible();
    await expect(page.locator('.site-nav-shell')).toBeVisible();
    await page.getByRole('button', {name: 'Voir la course', exact: true}).click();
    await expect(page.locator('#app .event-header')).toBeVisible();
    await expect(page.locator('header.site-hero')).toBeVisible();
    await expect(page.locator('#app .review-page-head')).toHaveCount(0);
    expect(new URL(page.url()).hash).not.toContain('view=reviews');
    await expect(page.locator('#app > [data-review-bar]:last-child')).toBeVisible();
    // The discussion is open from the start at the bottom of the race's page, without scrolling to it, and stays when
    // the page is drawn again.
    const inline = page.locator('#app > [data-review-bar] .event-review-panel');
    await expect(inline).toContainText('Une discussion visible');
    // No frame around the two others, nor a button to close them.
    await expect(page.getByRole('button', {name: 'Fermer', exact: true})).toHaveCount(0);
    await expect(page.locator('[data-review-bar]')).toHaveCSS('border-top-width', '0px');
    await expect(inline.locator('.review-rating-score strong')).toHaveText('4,5');
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(page.locator('#app .event-header')).toBeVisible();
    expect(new URL(page.url()).hash).not.toContain('view=reviews');
    await inline.locator('.review-composer-form textarea').fill('Un brouillon');
    await page.evaluate(async () => {
      const {renderEvent} = await import('/front/app/event-view.mjs');
      renderEvent('Relu');
    });
    await expect(inline.locator('.review-composer-form textarea')).toHaveValue('Un brouillon');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await inline.locator('.review-composer-form textarea').fill('');
    // Someone else writes: the open discussion is read again with the page.
    comments = 2;
    await page.evaluate(async () => {
      (document.activeElement as any)?.blur();
      const {renderEvent} = await import('/front/app/event-view.mjs');
      renderEvent('Relu encore');
    });
    await expect(inline).toContainText('Un nouveau message');
  });

test('the Avis box links each race to its page and « Tout voir » opens the list page', async ({page}) => {
  await page.route('https://cdn.discordapp.com/avatars/**', route =>
    route.fulfill({
      headers: {'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin'},
      contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    })
  );
  const item = {
    id: '12345678-1234-4234-8234-123456789abc',
    name: '2H de Spa',
    game: 'lmu',
    sim: 'lmu',
    pending: false,
    canRead: true,
    average: 4.5,
    count: 4,
    comments: 2,
    activity: Date.now(),
    opensAt: Date.now(),
    preview: {
      author: 'Alice',
      text: 'Une discussion visible',
      avatarUrl: 'https://cdn.discordapp.com/avatars/123456789012345678/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png?size=128',
      roleColor: '#ffffff',
      mine: false
    }
  };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let data: any = {ok: true};
    if (path === '/api/session') data = session;
    else if (['/api/events', '/api/races'].includes(path)) data = {events: []};
    else if (path === '/api/event-reviews/feed') data = {items: [item], more: false, nextOffset: 0};
    else if (path.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
  await page.goto('/lmu/#avis');
  await expect(page.locator('.reviews-page-head h1')).toHaveText('COMMENTAIRES ET AVIS');
  await expect(page.getByRole('button', {name: 'Récentes'})).toHaveAttribute('aria-pressed', 'true');
  const row = page.locator('.after-race-row');
  await expect(row.locator('.review-social-score')).toContainText('4,5');
  await expect(row.locator('.review-social-comments')).toContainText('2');
  await expect(row.locator('.review-preview-author')).toHaveText('Alice :');
  await expect(row.locator('.review-preview-author')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(row.locator('.after-race-preview-avatar')).not.toHaveAttribute('style', /./);
  await expect(row.locator('.after-race-preview-avatar img')).toHaveAttribute('src', item.preview.avatarUrl);
  await expect(row.locator('.after-race-preview-avatar')).toHaveCSS('width', '26px');
  await expect(row.locator('.after-race-preview-avatar img')).toHaveCSS('width', '22px');
  await expect(row.locator('.after-race-preview-avatar img')).toHaveCSS('top', '2px');
  await expect(row.locator('.after-race-preview-avatar img')).toHaveCSS('object-fit', 'contain');
  await expect(row).toHaveAttribute('href', '/lmu/#event=' + item.id + '&view=reviews');
  await expect(page.getByRole('button', {name: /Actualiser/})).toHaveCount(0);
});

for (const width of [390, 1440])
  test('one mark and independent discussion for a streamed race at ' + width + 'px', async ({page}) => {
    const id = '12345678-1234-4234-8234-123456789abc',
      start = Date.now() - 60000;
    const event = {
      id,
      name: '2H de Spa',
      format: 'endurance',
      eventType: 'private',
      sim: 'lmu',
      circuit: 'spa',
      access: 'open',
      durationHours: 2,
      durationMinutes: 120,
      categories: ['GT3'],
      communityId: 'alpha',
      details: {},
      departures: [
        {
          id: '12345678-1234-4234-8234-123456789abd',
          date: new Date(start).toISOString().slice(0, 10),
          time: '19:00',
          startsAt: start,
          availability: [{id: 'r1', name: 'Bob', status: 'whole', streamTime: '18:45'}],
          crews: []
        }
      ]
    };
    let rating = null,
      streamReads = 0;
    const comments = [
      {key: 'a', author: 'Alice', pilot: true, comment: 'Course propre', createdAt: Date.now() - 1000, replyCount: 0},
      {key: 'b', author: 'Tom', pilot: false, comment: 'Je regarde le stream', createdAt: Date.now(), replyCount: 0}
    ];
    await page.setViewportSize({width, height: 844});
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname,
        method = route.request().method();
      let data: any = {ok: true};
      if (path === '/api/session') data = session;
      else if (['/api/events', '/api/races'].includes(path)) data = {events: [event]};
      else if (path === '/api/events/' + id + '/review' && method === 'PUT') {
        rating = route.request().postDataJSON().rating;
      } else if (path === '/api/events/' + id + '/review')
        data = {
          available: true,
          canVote: true,
          own: rating ? {rating, public: true} : null,
          canDelete: !!rating,
          canReadThreads: true,
          canReply: true,
          canReact: true,
          average: 4.2,
          count: 5
        };
      else if (path === '/api/events/' + id + '/review/threads') data = {reviews: comments, more: false};
      else if (path === '/api/events/' + id + '/review/messages' && method === 'POST') {
        comments.push({
          key: 'c' + comments.length,
          author: 'Nathan',
          mine: true,
          comment: route.request().postDataJSON().comment,
          createdAt: Date.now(),
          replyCount: 0
        } as any);
      } else if (path.includes('stream-review')) streamReads++;
      else if (path.includes('notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({json: data});
    });
    await page.goto('/lmu/#event=' + id + '&view=reviews');
    const panel = page.locator('#event-reviews');
    await expect(panel.locator('.review-mark')).toHaveCount(1);
    await expect(panel.locator('.review-rating-score strong')).toHaveText('4,2');
    await expect(panel.locator('.review-mark')).toContainText('5 notes');
    await expect(panel.locator('.review-own [data-rate]')).toHaveCount(10);
    // The mark beside the discussion on a computer, above it on a phone.
    const mark = await panel.locator('.review-rating-card').boundingBox(),
      talk = await panel.locator('.event-review-threads').boundingBox();
    if (width > 1000) {
      expect(talk.x).toBeGreaterThan(mark.x + mark.width);
      expect(talk.y).toBe(mark.y);
    } else expect(talk.y).toBeGreaterThan(mark.y + mark.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await expect(panel.locator('[data-discussion-count]')).toHaveText('2 commentaires');
    await expect(panel.locator('.review-composer-form textarea')).toBeVisible();
    await expect(panel.getByRole('button', {name: 'Publier', exact: true})).toBeDisabled();
    await expect(panel.getByRole('button', {name: 'Écrire un commentaire'})).toHaveCount(0);
    await expect(panel.locator('.event-review-thread')).toHaveCount(2);
    await expect(panel.locator('.event-review-thread').first().locator('.review-kind-tag')).toHaveText('Pilote');
    await expect(panel.locator('.event-review-thread').last().locator('.review-kind-tag')).toHaveCount(0);
    await expect(panel.locator('[data-review-filter]')).toHaveCount(0);
    for (const comment of ['Premier commentaire', 'Deuxième commentaire']) {
      await panel.locator('.review-composer-form textarea').fill(comment);
      await panel.getByRole('button', {name: 'Publier', exact: true}).click();
      await expect(panel.getByText(comment, {exact: true})).toBeVisible();
    }
    expect(rating).toBeNull();
    await expect(panel.locator('[data-discussion-count]')).toHaveText('4 commentaires');
    await panel.locator('.review-composer-form textarea').fill('Brouillon à conserver');
    await rate(panel, '5').click();
    await expect(panel.locator('[data-own-label]')).toHaveText('Ta note : 5');
    await expect.poll(() => rating).toBe(5);
    await expect(panel.getByText('Deuxième commentaire', {exact: true})).toBeVisible();
    await expect(panel.locator('.review-composer-form textarea')).toHaveValue('Brouillon à conserver');
    expect(streamReads).toBe(0);
  });

for (const width of [390, 1440])
  test('review summary follows all event content at ' + width + 'px', async ({page}) => {
    const id = '12345678-1234-4234-8234-123456789abc',
      start = Date.now() - 60000;
    const departure = {
      id: '12345678-1234-4234-8234-123456789abd',
      date: new Date(start).toISOString().slice(0, 10),
      time: '19:00',
      startsAt: start,
      availability: [],
      crews: []
    };
    const base = {
      id,
      name: 'Événement test',
      format: 'endurance',
      eventType: 'private',
      sim: 'lmu',
      circuit: 'spa',
      access: 'open',
      durationHours: 2,
      durationMinutes: 120,
      categories: ['GT3'],
      communityId: 'alpha',
      details: {},
      departures: [departure]
    };
    const round = {circuit: 'spa', durationMinutes: 40, practice: 5, qualifying: 10, categories: ['GT3']};
    const variants = [
      base,
      {...base, sim: 'iracing', circuit: 'iracing-sebring'},
      {...base, format: 'solo', rounds: [round], details: {type: 'OPEN'}},
      {
        ...base,
        format: 'solo',
        rounds: [round],
        details: {
          type: 'Gridfest',
          streamers: [
            {id: 'one', name: 'Alpha', capacity: 15},
            {id: 'two', name: 'Bravo', capacity: 15}
          ]
        }
      },
      {...base, format: 'solo', sim: 'stream', details: {streamTime: '19:00', streamerName: 'Nathan', activity: 'Discussion'}}
    ];
    await page.setViewportSize({width, height: 844});
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      let data: any = {ok: true};
      if (path === '/api/session') data = {...session, soloRaces: true, eventTdz: true, grindfest: true};
      else if (['/api/events', '/api/races'].includes(path)) data = {events: []};
      else if (path === '/api/events/' + id + '/review') data = {...voted, average: 4.5, count: 4};
      else if (path.includes('notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({json: data});
    });
    await page.goto('/lmu/');
    await page.waitForFunction(async () => {
      const {state} = await import('/front/app/core.mjs');
      return Boolean(state.user) && state.participantsLoaded;
    });
    await page.waitForLoadState('networkidle');
    for (const event of variants) {
      await page.evaluate(async event => {
        const {state} = await import('/front/app/core.mjs');
        state.events = [event];
        state.currentEventId = event.id;
        state.eventLinkFocus = null;
        const {renderEvent} = await import('/front/app/event-view.mjs');
        renderEvent();
      }, event);
      const bar = page.locator('#app > [data-review-bar]');
      await expect(bar).toHaveCount(1);
      await expect(bar).toBeVisible();
      await expect(bar.locator('.event-review-panel')).toBeVisible();
      expect(
        await bar.evaluate((el: any) => {
          const siblings = [...el.parentElement.children];
          return (
            siblings.at(-1) === el &&
            siblings
              .slice(0, -1)
              .filter(node => node.getClientRects().length)
              .every(node => node.getBoundingClientRect().bottom <= el.getBoundingClientRect().top + 1)
          );
        })
      ).toBe(true);
    }
  });
