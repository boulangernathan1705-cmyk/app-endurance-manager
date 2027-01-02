import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH, createDecipheriv, hkdfSync, randomBytes, verify, createPublicKey} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {alertsApi, hasAlertChannel, purgeAlerts, sendAlerts} from '../server/alerts.ts';
import {encryptPush, fromBase64Url, pushAddress, toBase64Url} from '../server/web-push.ts';
import {deviceAlerts} from '../front/alerts.ts';
import {noticeText} from '../shared/notification-text.ts';
import {NOTIFICATION_KINDS} from '../server/notifications.ts';
import {linkTestServer, setMember, DEV_COMMUNITY} from './fixtures/discord-server.ts';

const PILOT = '222222222222222222',
  MATE = '333333333333333333',
  NOW = Math.floor(Date.now() / 1000);

function setup() {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter(file => file.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  db.exec('PRAGMA foreign_keys=OFF;');
  linkTestServer(db);
  for (const [id, name] of [
    [PILOT, 'Alice'],
    [MATE, 'Bob']
  ]) {
    db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(id, name);
    setMember(db, id);
  }
  const DB = {
    prepare: (sql: string) => {
      let values: any[] = [];
      const statement = {
        bind: (...params: any[]) => ((values = params), statement),
        first: async () => db.prepare(sql).get(...values) || null,
        all: async () => ({results: db.prepare(sql).all(...values)}),
        run: async () => ({meta: {changes: Number(db.prepare(sql).run(...values).changes)}})
      };
      return statement;
    }
  };
  const env: any = {DB, APP_ORIGIN: 'https://site.example', COMMUNITY: 'commu-dev', DISCORD_BOT_TOKEN: 'bot'};
  const notice = (id: string, user: string, data: object, columns: {read?: number; community?: string; at?: number; kind?: string} = {}) =>
    db
      .prepare(
        'INSERT INTO notifications(id,user_id,community_id,official,kind,event_id,data,created_at,read_at) VALUES(?,?,?,0,?,?,?,?,?)'
      )
      .run(
        id,
        user,
        columns.community || DEV_COMMUNITY,
        columns.kind || 'crew_join',
        'spa',
        JSON.stringify(data),
        columns.at || NOW + 5,
        columns.read || null
      );
  const api = async (method: string, body?: object, user: string | undefined = PILOT): Promise<any> => {
    const request = new Request('https://site.example/api/me/alerts', {method, ...(body ? {body: JSON.stringify(body)} : {})});
    return (await alertsApi('/api/me/alerts', method, request, env, user))!.json();
  };
  return {db, env, notice, api};
}

// The browser of a pilot, and the services outside: what each request asked, answered as `answers` says.
function browser() {
  const keys = createECDH('prime256v1'),
    auth = randomBytes(16);
  keys.generateKeys();
  const p256dh = keys.getPublicKey().toString('base64url');
  const read = (body: Uint8Array) => {
    const bytes = Buffer.from(body),
      salt = bytes.subarray(0, 16),
      sender = bytes.subarray(21, 86),
      hidden = bytes.subarray(86);
    const secret = Buffer.from(
      hkdfSync('sha256', keys.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), keys.getPublicKey(), sender]), 32)
    );
    const part = (name: string, size: number) =>
      Buffer.from(hkdfSync('sha256', secret, salt, Buffer.from(`Content-Encoding: ${name}\0`), size));
    const opened = createDecipheriv('aes-128-gcm', part('aes128gcm', 16), part('nonce', 12));
    opened.setAuthTag(hidden.subarray(-16));
    const text = Buffer.concat([opened.update(hidden.subarray(0, -16)), opened.final()]);
    return JSON.parse(text.subarray(0, -1).toString());
  };
  return {p256dh, auth: auth.toString('base64url'), read};
}
function outside(t: any, answer: (url: string) => Response) {
  const sent: {url: string; init: any}[] = [];
  t.mock.method(globalThis, 'fetch', async (url: any, init: any) => {
    sent.push({url: String(url), init});
    return answer(String(url));
  });
  return sent;
}
const DEVICE = 'https://web.push.apple.com/abc';
const discordAnswer = (url: string) => Response.json(url.endsWith('/users/@me/channels') ? {id: '999999999999999999'} : {id: '1'});

test('the encryption gives the very bytes of the example of the standard (RFC 8291)', async () => {
  const body = await encryptPush(
    'When I grow up, I want to be a watermelon',
    {
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg'
    },
    {
      publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
      privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'
    },
    fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw')
  );
  assert.equal(
    toBase64Url(body),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
  );
});

test('only the services of the browsers are ever contacted', () => {
  assert.ok(pushAddress(DEVICE));
  assert.ok(pushAddress('https://fcm.googleapis.com/fcm/send/x'));
  for (const bad of [
    DEVICE.replace('https:', 'http:'),
    'https://push.apple.com.evil.example/a',
    'https://evil.example/a',
    'https://127.0.0.1/',
    'https://web.push.apple.com:8443/a',
    'https://u@web.push.apple.com/a',
    '',
    null
  ])
    assert.equal(pushAddress(bad), false, String(bad));
});

test('a device switched on receives, once and signed, what the bell received and nobody read', async t => {
  const {db, env, notice, api} = setup(),
    phone = browser(),
    sent = outside(t, () => new Response(null, {status: 201}));
  assert.deepEqual((await api('GET')).devices, []);
  notice('old', PILOT, {pilot: 'Zoé', crewName: 'A'}, {at: NOW - 60});
  await api('POST', {kind: 'push', address: DEVICE, p256dh: phone.p256dh, auth: phone.auth});
  assert.match(phone.read(sent[0].init.body).body, /C’est allumé/);
  const {devices, key, discord} = await api('GET');
  assert.deepEqual([devices, discord], [[DEVICE], false]);
  const [, token] = /t=([^,]+)/.exec(sent[0].init.headers.Authorization)!,
    [head, claims, signature] = token.split('.');
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url').toString()).aud, 'https://web.push.apple.com');
  const point = Buffer.from(key, 'base64url');
  const jwk = {kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url')};
  assert.ok(
    verify(
      'sha256',
      Buffer.from(`${head}.${claims}`),
      {key: createPublicKey({key: jwk, format: 'jwk'}), dsaEncoding: 'ieee-p1363'},
      Buffer.from(signature, 'base64url')
    )
  );

  notice('new', PILOT, {eventName: '6h de Spa', pilot: 'Bob', crewName: 'Les Bleus'});
  notice('read', PILOT, {pilot: 'Bob', crewName: 'Lu'}, {read: NOW});
  notice('other', MATE, {pilot: 'Alice', crewName: 'Autre'});
  notice('left', PILOT, {pilot: 'Bob', crewName: 'Partie'}, {community: 'ailleurs'});
  assert.equal(await sendAlerts(env, NOW + 6), 1);
  assert.deepEqual(phone.read(sent[1].init.body), {
    title: '6h de Spa',
    body: 'Bob a rejoint ton équipage Les Bleus',
    url: 'https://site.example/lmu/#event=spa',
    tag: 'new',
    site: 'commu-dev'
  });
  assert.equal(await sendAlerts(env, NOW + 7), 0, 'never twice');
  // The same database copied on another site writes to nobody.
  notice('later', PILOT, {pilot: 'Bob', crewName: 'B'});
  assert.equal(await sendAlerts({...env, APP_ORIGIN: 'https://dev.example'}, NOW + 8), 0);
  await api('DELETE', {kind: 'push', address: DEVICE});
  assert.equal(await sendAlerts(env, NOW + 9), 0);
  assert.equal(db.prepare('SELECT count(*) n FROM alert_channels').get()!.n, 0);
  await purgeAlerts(env);
});

test('every message of the bell leaves, except the sign-ups of the other pilots (Nathan 2026-12-24)', async t => {
  const {db, env, notice, api} = setup(),
    phone = browser(),
    sent = outside(t, () => new Response(null, {status: 201}));
  await api('POST', {kind: 'push', address: DEVICE, p256dh: phone.p256dh, auth: phone.auth});
  for (const kind of NOTIFICATION_KINDS) {
    notice(kind, PILOT, {pilot: 'Bob', crewName: 'A'});
    db.prepare('UPDATE notifications SET kind=? WHERE id=?').run(kind, kind);
  }
  while (await sendAlerts(env, NOW + 6));
  const tags = sent.slice(1).map(({init}) => phone.read(init.body).tag);
  assert.deepEqual(tags.sort(), NOTIFICATION_KINDS.filter(kind => kind !== 'entry').sort());
});

test('a passing failure is tried again; a device that forgot the site is switched off', async t => {
  const {env, notice, api} = setup(),
    phone = browser();
  let status = 201;
  outside(t, () => new Response(null, {status}));
  await api('POST', {kind: 'push', address: DEVICE, p256dh: phone.p256dh, auth: phone.auth});
  notice('n1', PILOT, {pilot: 'Bob', crewName: 'A'});
  status = 503;
  assert.equal(await sendAlerts(env, NOW + 6), 0);
  status = 201;
  assert.equal(await sendAlerts(env, NOW + 66), 1);
  notice('n2', PILOT, {pilot: 'Bob', crewName: 'A'});
  status = 410;
  assert.equal(await sendAlerts(env, NOW + 67), 0);
  assert.deepEqual((await api('GET')).devices, []);
});

test('a device follows the last pilot who switched it on', async t => {
  const {api} = setup(),
    phone = browser();
  outside(t, () => new Response(null, {status: 201}));
  const body = {kind: 'push', address: DEVICE, p256dh: phone.p256dh, auth: phone.auth};
  await api('POST', body);
  await api('POST', body, MATE);
  assert.deepEqual([(await api('GET')).devices, (await api('GET', undefined, MATE)).devices], [[], [DEVICE]]);
  await assert.rejects(api('POST', {...body, address: 'https://evil.example/x'}), /ne peut pas être prévenu/);
});

test('Discord: a first private message at once, no ping, and a refusal said right then', async t => {
  const {db, env, notice, api} = setup();
  let closed = true;
  const sent = outside(t, url => (closed && url.endsWith('/messages') ? Response.json({code: 50007}, {status: 403}) : discordAnswer(url)));
  await assert.rejects(api('POST', {kind: 'discord'}), /autorise les messages privés/);
  assert.equal((await api('GET')).discord, false);
  closed = false;
  await api('POST', {kind: 'discord'});
  assert.equal((await api('GET')).discord, true);
  notice('n1', PILOT, {eventName: '6h de Spa', pilot: '**Bob**', crewName: 'A'});
  assert.equal(await sendAlerts(env, NOW + 6), 1);
  const message = JSON.parse(sent.at(-1)!.init.body);
  assert.deepEqual(message.allowed_mentions, {parse: []});
  assert.equal(message.embeds[0].description, '\\*\\*Bob\\*\\* a rejoint ton équipage A');
  // Private messages closed later: the switch goes back off.
  notice('n2', PILOT, {pilot: 'Bob', crewName: 'A'});
  closed = true;
  assert.equal(await sendAlerts(env, NOW + 7), 0);
  assert.equal((await api('GET')).discord, false);
  // The test site never writes on Discord, even with a copied switch.
  const dev = {...env, SITE_ENV: 'development'};
  db.prepare(
    "INSERT INTO alert_channels(id,user_id,kind,address,site,created_at) VALUES('x',?,'discord','1','https://site.example',0)"
  ).run(PILOT);
  const before = sent.length;
  assert.equal(await sendAlerts(dev, NOW + 8), 0);
  assert.equal(sent.length, before);
});

test('each device is told what it can do, and the sentence is the same everywhere', () => {
  assert.equal(deviceAlerts('android', true)?.label, 'Sur ce téléphone');
  assert.equal(deviceAlerts('computer', true)?.label, 'Sur cet ordinateur');
  assert.match(deviceAlerts('iphone', false)!.note, /écran d’accueil/);
  assert.equal(deviceAlerts('computer', false), null);
  assert.equal(noticeText({kind: 'crew_start', crewName: 'A'}), 'Ton équipage A a choisi son départ');
});

test('a touched notification opens its page at the app’s own address, named with its community', async () => {
  const on: Record<string, (event: any) => void> = {},
    opened: string[] = [],
    before = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', {
    configurable: true,
    value: {
      addEventListener: (name: string, run: any) => (on[name] = run),
      location: {origin: 'https://fmt.site.example'},
      clients: {openWindow: async (url: string) => void opened.push(url)}
    }
  });
  try {
    const file = '../sw.ts';
    await import(file);
    const touch = (data?: object) => on.notificationclick({notification: {close() {}, data}, waitUntil() {}});
    touch({url: 'https://tdz.site.example/lmu/#event=spa', site: 'tdz'});
    // Its own community too: the app may be showing another one.
    touch({url: 'https://fmt.site.example/lmu/?x=1#event=spa', site: 'fmt'});
    touch({url: 'https://discord.com/channels/1/2', site: ''});
    touch();
  } finally {
    if (before) Object.defineProperty(globalThis, 'self', before);
    else delete (globalThis as any).self;
  }
  assert.deepEqual(opened, ['/lmu/?dans=tdz#event=spa', '/lmu/?x=1&dans=fmt#event=spa', 'https://discord.com/channels/1/2', '/']);
});

test('alerts API refuses oversized chunked bodies with 413', async () => {
  const {env} = setup();
  const payload = JSON.stringify({kind: 'push', address: 'x'.repeat(9000)});
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(payload));
      controller.close();
    }
  });
  const request = new Request('https://site.example/api/me/alerts', {
    method: 'POST',
    body: stream,
    duplex: 'half'
  } as RequestInit);
  await assert.rejects(
    () => alertsApi('/api/me/alerts', 'POST', request, env, PILOT),
    (error: any) => error?.status === 413
  );
});

test('alerts prompt dismiss sets flag on user and hasAlertChannel reflects saved channels (D4)', async () => {
  const {db, env} = setup();
  assert.equal(await hasAlertChannel(env, PILOT), false);
  const req = new Request('https://site.example/api/me/alerts/dismiss', {method: 'POST', body: '{}'});
  await assert.rejects(
    () => alertsApi('/api/me/alerts/dismiss', 'POST', req, env),
    (error: any) => error?.status === 401
  );
  const res = await alertsApi('/api/me/alerts/dismiss', 'POST', req, env, PILOT);
  assert.equal(res?.status, 200);
  assert.equal(db.prepare('SELECT alerts_prompt_dismissed FROM users WHERE id=?').get(PILOT).alerts_prompt_dismissed, 1);
  db.prepare("INSERT INTO alert_channels(id,user_id,kind,address,site,created_at) VALUES('c1',?,'discord','123456789012345678',?,?)").run(
    PILOT,
    'https://site.example',
    NOW
  );
  assert.equal(await hasAlertChannel(env, PILOT), true);
});

test('askAlerts uses a native dialog with focus trap, close button, nbsp and neutral Plus tard (D3)', () => {
  const source = readFileSync(new URL('../front/alerts.ts', import.meta.url), 'utf8');
  assert.match(source, /document\.createElement\('dialog'\)/);
  assert.match(source, /trapFocus\(dialog\)/);
  assert.match(source, /clickedOutsideDialog\(dialog, event\)/);
  assert.match(source, /dialog\.showModal\(\)/);
  assert.match(source, /dialog\.focus\(\{preventScroll: true\}\)/);
  assert.match(source, /Être prévenu de tes équipages&nbsp;\?/);
  assert.match(source, /class="secondary-button" data-alerts-later data-alerts-done>Plus tard</);
  assert.match(source, /doneBtn\.className = active \? 'primary-button' : 'secondary-button'/);
  assert.match(source, /\[role="dialog"\]\[aria-modal="true"\],\[data-crew-builder-panel\]/);
});
