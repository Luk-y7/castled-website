// Run with:  node --test --no-warnings tests/redirect.test.mjs
//
// Drives the real middleware (functions/_middleware.js) with fake request contexts, so no
// network is used. Cloudflare has never run it: this only proves the logic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onRequest } from '../functions/_middleware.js';
import { onRequestPost } from '../functions/api/early-access.js';

const SOURCE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'functions', '_middleware.js'), 'utf8');

/** A fake Pages context. next() hands back a marker so tests can tell "passed through" apart. */
function fakeContext(url, init) {
  const passed = new Response('served normally', { status: 200 });
  const context = {
    request: new Request(url, init),
    nextCalls: 0,
    passed,
    next() {
      context.nextCalls += 1;
      return passed;
    },
  };
  return context;
}

/** Runs the middleware; returns { response, context }. */
async function run(url, init) {
  const context = fakeContext(url, init);
  const response = await onRequest(context);
  return { response, context };
}

function assertRedirect({ response, context }, status, location) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('location'), location);
  assert.equal(context.nextCalls, 0, 'a redirect does not also serve the page');
  assert.notEqual(response, context.passed);
}

function assertPassesThrough({ response, context }) {
  assert.equal(context.nextCalls, 1, 'next() is called exactly once');
  assert.equal(response, context.passed, 'the page response is returned untouched');
}

test('castled.pages.dev redirects to https://castled.live, same path', async () => {
  assertRedirect(await run('https://castled.pages.dev/'), 301, 'https://castled.live/');
  assertRedirect(await run('https://castled.pages.dev/privacy'), 301, 'https://castled.live/privacy');
  assertRedirect(await run('https://castled.pages.dev/how-it-works'), 301, 'https://castled.live/how-it-works');
  assertRedirect(await run('https://castled.pages.dev/privacy.html'), 301, 'https://castled.live/privacy.html');
  assertRedirect(await run('https://castled.pages.dev/assets/board.png'), 301, 'https://castled.live/assets/board.png');
});

test('www.castled.live redirects to https://castled.live, same path', async () => {
  assertRedirect(await run('https://www.castled.live/'), 301, 'https://castled.live/');
  assertRedirect(await run('https://www.castled.live/terms'), 301, 'https://castled.live/terms');
});

test('http requests to a redirected host also land on https://castled.live', async () => {
  assertRedirect(await run('http://castled.pages.dev/faq'), 301, 'https://castled.live/faq');
  assertRedirect(await run('http://www.castled.live/faq'), 301, 'https://castled.live/faq');
});

test('the host match ignores letter case and a port number', async () => {
  assertRedirect(await run('https://CASTLED.PAGES.DEV/faq'), 301, 'https://castled.live/faq');
  assertRedirect(await run('https://Www.Castled.Live/faq'), 301, 'https://castled.live/faq');
  assertRedirect(await run('https://castled.pages.dev:8443/faq'), 301, 'https://castled.live/faq');
});

test('a deep path and the query string are kept exactly', async () => {
  assertRedirect(
    await run('https://castled.pages.dev/a/b/c.html?x=1&y=%20two&z=#ignored'),
    301,
    'https://castled.live/a/b/c.html?x=1&y=%20two&z='
  );
  assertRedirect(await run('https://www.castled.live/release-notes?utm_source=app'), 301, 'https://castled.live/release-notes?utm_source=app');
  // An empty query string ("?" with nothing after it) means the same as none, and URL drops it.
  assertRedirect(await run('https://castled.pages.dev/privacy?'), 301, 'https://castled.live/privacy');
  assertRedirect(await run('https://castled.pages.dev/caf%C3%A9/%E2%99%9E'), 301, 'https://castled.live/caf%C3%A9/%E2%99%9E');
});

test('a crafted path cannot change the target host', async () => {
  const paths = [
    '//evil.example',
    '/\\evil.example',
    '/\\/evil.example',
    '\\\\evil.example',
    '/%5Cevil.example',
    '///evil.example/x',
    '//evil.example@castled.live/',
    '/@evil.example',
    '/.evil.example',
    '/..//evil.example',
    '/%2e%2e//evil.example',
    '/%2F%2Fevil.example',
    '/https://evil.example',
    '/?next=//evil.example',
    '/%0d%0aLocation:%20https://evil.example',
    '/;@evil.example',
  ];
  for (const host of ['castled.pages.dev', 'www.castled.live']) {
    for (const path of paths) {
      const { response, context } = await run('https://' + host + path);
      assert.equal(context.nextCalls, 0, path);
      assert.equal(response.status, 301, path);
      const location = response.headers.get('location');
      assert.ok(!/[\r\n]/.test(location), 'no header injection: ' + path);
      const target = new URL(location);
      assert.equal(target.protocol, 'https:', path);
      assert.equal(target.hostname, 'castled.live', path);
      assert.equal(target.port, '', path);
      assert.equal(target.username + target.password, '', path);
      assert.ok(location.startsWith('https://castled.live/'), path + ' -> ' + location);
    }
  }
  // The two the brief names, with the exact result: the extra slash stays in the path.
  assertRedirect(await run('https://castled.pages.dev//evil.example'), 301, 'https://castled.live//evil.example');
  assertRedirect(await run('https://castled.pages.dev/\\evil.example'), 301, 'https://castled.live//evil.example');
});

test('the Host and forwarded-host headers are never used to build the target', async () => {
  const spoof = { headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'http', origin: 'https://evil.example' } };
  assertRedirect(await run('https://castled.pages.dev/faq', spoof), 301, 'https://castled.live/faq');
  // And a spoofed header cannot make the real site redirect either.
  assertPassesThrough(await run('https://castled.live/faq', { headers: { host: 'castled.pages.dev', 'x-forwarded-host': 'castled.pages.dev' } }));
  assert.ok(!/request\.headers|\.headers\.get/.test(SOURCE), 'the middleware reads no request headers');
});

test('GET and HEAD get 301', async () => {
  assertRedirect(await run('https://castled.pages.dev/faq?a=1', { method: 'GET' }), 301, 'https://castled.live/faq?a=1');
  assertRedirect(await run('https://castled.pages.dev/faq?a=1', { method: 'HEAD' }), 301, 'https://castled.live/faq?a=1');
  assertRedirect(await run('https://www.castled.live/faq', { method: 'HEAD' }), 301, 'https://castled.live/faq');
});

test('every other method gets 308, so a form POST keeps its method and body', async () => {
  for (const host of ['castled.pages.dev', 'www.castled.live']) {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      const init = method === 'OPTIONS' ? { method } : { method, body: '{"email":"a@b.test"}', headers: { 'content-type': 'application/json' } };
      assertRedirect(await run('https://' + host + '/api/early-access', init), 308, 'https://castled.live/api/early-access');
    }
  }
});

test('the redirect has no body and is cached for an hour at most', async () => {
  const { response } = await run('https://castled.pages.dev/faq');
  assert.equal(await response.text(), '');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=3600');
});

test('castled.live itself is served normally, for every method and path', async () => {
  assertPassesThrough(await run('https://castled.live/'));
  assertPassesThrough(await run('https://castled.live/privacy?x=1'));
  assertPassesThrough(await run('https://castled.live//evil.example'));
  assertPassesThrough(await run('https://castled.live/api/early-access', { method: 'POST', body: '{}' }));
  assertPassesThrough(await run('https://castled.live/faq', { method: 'HEAD' }));
  assertPassesThrough(await run('http://castled.live/faq'));
  assertPassesThrough(await run('https://CASTLED.LIVE/faq'));
});

test('preview and local hosts are served normally', async () => {
  for (const url of [
    'https://3f9c2a1b.castled.pages.dev/',
    'https://3f9c2a1b.castled.pages.dev/privacy',
    'https://main.castled.pages.dev/faq',
    'https://3f9c2a1b.castled.pages.dev/api/early-access',
    'http://localhost:8788/',
    'http://localhost:8788/api/early-access',
    'http://127.0.0.1:8788/faq',
    'http://[::1]:8788/faq',
  ]) {
    assertPassesThrough(await run(url));
  }
  assertPassesThrough(await run('https://3f9c2a1b.castled.pages.dev/api/early-access', { method: 'POST', body: '{}' }));
});

test('look-alike hosts are not redirected', async () => {
  for (const url of [
    'https://castled.pages.dev.evil.test/',
    'https://evilcastled.pages.dev/',
    'https://xwww.castled.live/',
    'https://www.castled.live.evil.test/',
    'https://castled.live.evil.test/',
    'https://castled.pages.dev..evil.test/',
    'https://castled.pages.dev../',
    'https://castled.example/',
    'https://evil.test/castled.pages.dev',
  ]) {
    assertPassesThrough(await run(url));
  }
});

test('a host written with a trailing dot (fully qualified form) is the same host and redirects', async () => {
  assertRedirect(await run('https://castled.pages.dev./faq?a=1'), 301, 'https://castled.live/faq?a=1');
  assertRedirect(await run('https://castled.pages.dev.:443/'), 301, 'https://castled.live/');
  assertRedirect(await run('https://castled.pages.dev%2e/privacy'), 301, 'https://castled.live/privacy');
  assertRedirect(await run('https://www.castled.live./pricing'), 301, 'https://castled.live/pricing');
  assertRedirect(await run('https://WWW.Castled.Live./pricing', { method: 'POST', body: '{}' }), 308, 'https://castled.live/pricing');
  // The target is still the fixed host, and the apex and previews written the same way are served.
  assertPassesThrough(await run('https://castled.live./faq'));
  assertPassesThrough(await run('https://3f9c2a1b.castled.pages.dev./faq'));
});

test('a host written with a user name in front is judged by the real host', async () => {
  // Request refuses such a URL, so use a plain object shaped like one. The real host is evil.test.
  const context = { request: { url: 'https://castled.pages.dev@evil.test/', method: 'GET' }, next: () => 'served' };
  assert.equal(await onRequest(context), 'served');
  const behind = { request: { url: 'https://evil.test@castled.pages.dev/faq', method: 'GET' }, next: () => 'served' };
  const response = await onRequest(behind);
  assert.equal(response.headers.get('location'), 'https://castled.live/faq');
});

test('following a redirect never loops: the target host is served, not redirected again', async () => {
  for (const url of [
    'https://castled.pages.dev/',
    'https://www.castled.live/faq?x=1',
    'https://castled.pages.dev//evil.example',
    'https://www.castled.live/\\evil.example',
  ]) {
    const first = await run(url);
    assert.equal(first.response.status, 301);
    const second = await run(first.response.headers.get('location'));
    assertPassesThrough(second);
  }
});

test('the early access form keeps working on castled.live and on the old address', async () => {
  // On castled.live the middleware steps aside and the Function's own same-origin check runs.
  const kv = { store: new Map(), async get() { return null; }, async put(key, value) { this.store.set(key, value); } };
  const post = (origin) => ({
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'Someone@Example.com' }),
  });
  const url = 'https://castled.live/api/early-access';

  const same = await run(url, post('https://castled.live'));
  assertPassesThrough(same);
  const accepted = await onRequestPost({ request: same.context.request, env: { EARLY_ACCESS: kv }, waitUntil() {} });
  assert.equal(accepted.status, 200);
  assert.ok(kv.store.has('email:someone@example.com'));

  const other = await run(url, post('https://evil.test'));
  assertPassesThrough(other);
  const refused = await onRequestPost({ request: other.context.request, env: { EARLY_ACCESS: kv }, waitUntil() {} });
  assert.equal(refused.status, 403);
  assert.equal(kv.store.size, 1);

  // A form POST that still reaches the old address is sent on with its method kept.
  assertRedirect(await run('https://castled.pages.dev/api/early-access', post('https://castled.pages.dev')), 308, url);
});
