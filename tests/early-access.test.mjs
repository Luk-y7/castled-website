// Run with:  node --test --no-warnings tests/
//
// Drives the real Function (functions/api/early-access.js) with a fake KV namespace, a fake
// request context, and a fake `fetch`, so no network is used and nothing is stored anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/early-access.js';

const ORIGIN = 'https://castled.live';

function fakeKV() {
  const data = new Map();
  return {
    data,
    async get(key, type) {
      const value = data.get(key);
      return value === undefined ? null : type === 'json' ? JSON.parse(value) : value;
    },
    async put(key, value) {
      data.set(key, value);
    },
  };
}

// Mirrors Cloudflare: waitUntil is a method, so calling it without its context object throws.
function fakeContext(body, env, headers) {
  const context = {
    pending: [],
    env: env,
    request: new Request(ORIGIN + '/api/early-access', {
      method: 'POST',
      headers: Object.assign({ origin: ORIGIN, 'content-type': 'application/json' }, headers),
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    waitUntil(promise) {
      if (this !== context) throw new TypeError('Illegal invocation');
      this.pending.push(promise);
    },
  };
  return context;
}

// Replaces fetch and console for one test; returns what was called.
async function withFakes(options, run) {
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const realWarn = console.warn;
  const calls = [];
  const logs = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init, body: init && init.body ? JSON.parse(init.body) : null });
    if (options.fetchThrows) throw new Error('network down');
    const reply = options.reply && options.reply(String(url));
    return reply || new Response('{"id":"abc"}', { status: 200 });
  };
  console.error = (...args) => logs.push(args.join(' '));
  console.warn = (...args) => logs.push(args.join(' '));
  try {
    await run({ calls, logs });
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    console.warn = realWarn;
  }
}

const APPLICATION = {
  email: 'Streamer@Example.com',
  name: 'Sam',
  channel: 'twitch.tv/sam',
  chess_username: 'samchess',
  streams_on: 'Twitch',
  computer: 'Mac',
  how_often: 'Every week',
  streams_with: 'OBS',
  notes: 'Line one\nLine two',
};

async function submit(body, env, headers) {
  const context = fakeContext(body, env, headers);
  const response = await onRequestPost(context);
  await Promise.all(context.pending);
  return response;
}

const emailCalls = (calls) => calls.filter((call) => call.url === 'https://api.resend.com/emails');

test('a new application is saved and emailed to the owner', async () => {
  const kv = fakeKV();
  await withFakes({}, async ({ calls }) => {
    const response = await submit(APPLICATION, { EARLY_ACCESS: kv, RESEND_API_KEY: 're_test_key' });
    assert.equal(response.status, 200);
    assert.ok(kv.data.has('email:streamer@example.com'), 'saved under the lowercased address');

    const sent = emailCalls(calls);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].init.method, 'POST');
    assert.equal(sent[0].init.headers.authorization, 'Bearer re_test_key');
    assert.ok(sent[0].init.headers['user-agent'], 'Resend rejects requests with no User-Agent');
    assert.deepEqual(sent[0].body.to, ['lukevideo500@gmail.com']);
    assert.equal(sent[0].body.reply_to, 'streamer@example.com');
    assert.equal(sent[0].body.from, '"castled.live early access" <onboarding@resend.dev>');
    assert.match(sent[0].body.text, /^Someone new applied for castled\.live early access\./);
    assert.equal(sent[0].body.subject, 'New castled.live early access application: streamer@example.com');
    assert.match(sent[0].body.text, /Email: streamer@example\.com/);
    assert.match(sent[0].body.text, /Name: Sam/);
    assert.match(sent[0].body.text, /Streams on: Twitch/);
    assert.match(sent[0].body.text, /Computer: Mac/);
    assert.match(sent[0].body.text, /Chess\.com username: samchess/);
    assert.match(sent[0].body.text, /Line one\nLine two/);
    assert.equal(sent[0].body.html, undefined, 'plain text only, so applicant text cannot inject markup');
  });
});

test('NOTIFY_EMAIL and EARLY_ACCESS_FROM override the defaults', async () => {
  await withFakes({}, async ({ calls }) => {
    await submit(APPLICATION, {
      EARLY_ACCESS: fakeKV(),
      RESEND_API_KEY: 'k',
      NOTIFY_EMAIL: 'someone@else.test',
      EARLY_ACCESS_FROM: 'castled.live <hello@mail.example.test>',
    });
    const [sent] = emailCalls(calls);
    assert.deepEqual(sent.body.to, ['someone@else.test']);
    assert.equal(sent.body.from, 'castled.live <hello@mail.example.test>');
  });
});

test('without RESEND_API_KEY the application is still saved, no email is attempted, and the log says why', async () => {
  const kv = fakeKV();
  await withFakes({}, async ({ calls, logs }) => {
    const response = await submit(APPLICATION, { EARLY_ACCESS: kv });
    assert.equal(response.status, 200);
    assert.equal(kv.data.size, 1);
    assert.equal(emailCalls(calls).length, 0);
    assert.ok(logs.some((line) => line.includes('RESEND_API_KEY is not set')));
  });
});

test('if Resend refuses, the applicant still sees success and the reason is logged without the key', async () => {
  const kv = fakeKV();
  const refusal = () => new Response('{"message":"You can only send testing emails to your own email address"}', { status: 403 });
  await withFakes({ reply: refusal }, async ({ logs }) => {
    const response = await submit(APPLICATION, { EARLY_ACCESS: kv, RESEND_API_KEY: 're_secret_value' });
    assert.equal(response.status, 200);
    assert.equal(kv.data.size, 1);
    const log = logs.join('\n');
    assert.match(log, /Resend answered 403/);
    assert.match(log, /only send testing emails/);
    assert.ok(!log.includes('re_secret_value'), 'the API key must never be logged');
  });
});

test('if the network call throws, the applicant still sees success', async () => {
  const kv = fakeKV();
  await withFakes({ fetchThrows: true }, async ({ logs }) => {
    const response = await submit(APPLICATION, { EARLY_ACCESS: kv, RESEND_API_KEY: 'k' });
    assert.equal(response.status, 200);
    assert.equal(kv.data.size, 1);
    assert.ok(logs.some((line) => line.includes('email not sent')));
  });
});

test('sending the same answers again does not email again; changed answers email an update', async () => {
  const kv = fakeKV();
  const env = { EARLY_ACCESS: kv, RESEND_API_KEY: 'k' };
  await withFakes({}, async ({ calls }) => {
    await submit(APPLICATION, env);
    await submit(APPLICATION, env);
    assert.equal(emailCalls(calls).length, 1, 'identical repeat is not re-sent');

    await submit(Object.assign({}, APPLICATION, { notes: 'Changed my mind about OBS' }), env);
    const sent = emailCalls(calls);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].body.subject, 'Updated castled.live early access application: streamer@example.com');
    assert.equal(kv.data.size, 1, 'still one entry per address');
  });
});

test('the Discord/Slack webhook still works next to the email', async () => {
  await withFakes({}, async ({ calls }) => {
    const response = await submit(APPLICATION, {
      EARLY_ACCESS: fakeKV(),
      RESEND_API_KEY: 'k',
      EARLY_ACCESS_WEBHOOK: 'https://hooks.example.test/abc',
    });
    assert.equal(response.status, 200);
    const hook = calls.find((call) => call.url === 'https://hooks.example.test/abc');
    assert.ok(hook, 'webhook was called');
    assert.match(hook.body.content, /^New castled\.live early access application: streamer@example\.com/);
    assert.equal(emailCalls(calls).length, 1);
  });
});

test('nothing is emailed for rejected or bot submissions', async () => {
  await withFakes({}, async ({ calls }) => {
    const env = { EARLY_ACCESS: fakeKV(), RESEND_API_KEY: 'k' };
    assert.equal((await submit(Object.assign({}, APPLICATION, { website: 'http://spam.test' }), env)).status, 200);
    assert.equal((await submit(Object.assign({}, APPLICATION, { email: 'not-an-email' }), env)).status, 400);
    assert.equal((await submit(Object.assign({}, APPLICATION, { computer: 'Toaster' }), env)).status, 400);
    assert.equal((await submit(APPLICATION, env, { origin: 'https://evil.test' })).status, 403);
    assert.equal(env.EARLY_ACCESS.data.size, 0);
    assert.equal(calls.length, 0);
  });
});

test('the same-origin check accepts castled.live and rejects every other origin', async () => {
  await withFakes({}, async ({ calls }) => {
    const env = () => ({ EARLY_ACCESS: fakeKV() });
    // The form on https://castled.live posts to https://castled.live/api/early-access.
    assert.equal((await submit(APPLICATION, env(), { origin: 'https://castled.live' })).status, 200);
    // No Origin header at all (some privacy settings strip it) is still accepted, as before.
    const bare = fakeContext(APPLICATION, env());
    bare.request.headers.delete('origin');
    assert.equal((await onRequestPost(bare)).status, 200);
    // Anything else is refused, including look-alikes and the old and www addresses.
    for (const origin of [
      'https://evil.test',
      'https://castled.live.evil.test',
      'https://evilcastled.live',
      'http://castled.live',
      'https://castled.live:8443',
      'https://www.castled.live',
      'https://castled.pages.dev',
    ]) {
      assert.equal((await submit(APPLICATION, env(), { origin })).status, 403, origin);
    }
    assert.equal(calls.length, 0);
  });
});

test('with no KV binding the form says so (503) and sends no email', async () => {
  await withFakes({}, async ({ calls }) => {
    const response = await submit(APPLICATION, { RESEND_API_KEY: 'k' });
    assert.equal(response.status, 503);
    assert.equal(calls.length, 0);
  });
});
