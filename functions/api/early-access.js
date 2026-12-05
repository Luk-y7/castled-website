// POST /api/early-access
//
// Receives an application from early-access.html and stores it in Workers KV.
//
// Setup (Cloudflare dashboard, once):
//   1. Storage & databases > KV > Create a namespace (for example "castled-early-access").
//   2. Workers & Pages > castled > Settings > Bindings > Add > KV namespace.
//      Variable name: EARLY_ACCESS. Pick the namespace. Save, then redeploy.
//   3. Optional: add a plain-text variable EARLY_ACCESS_WEBHOOK with a Discord or Slack
//      incoming-webhook URL to get a message for each new application.
//
// Each application is stored under the key "email:<lowercased address>", so applying twice
// updates the existing entry instead of adding a duplicate.

const MAX_BODY_BYTES = 10 * 1024;

const TEXT_LIMITS = {
  name: 100,
  channel: 200,
  chess_username: 60,
  notes: 2000,
};

// The options on early-access.html. An empty string means "not answered".
const CHOICES = {
  streams_on: ['Twitch', 'YouTube', 'Both', 'Not yet'],
  computer: ['Mac', 'Windows'],
  how_often: ['Not yet', 'Now and then', 'Every week', 'Most days'],
  streams_with: ['OBS', 'Streamlabs', 'Something else', 'Nothing yet'],
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function reply(status, body, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign(
      { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      extraHeaders
    ),
  });
}

function text(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

export async function onRequestPost({ request, env, waitUntil }) {
  // Only accept submissions from this site's own pages.
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return reply(403, { error: 'forbidden' });
  }

  const type = request.headers.get('content-type') || '';
  if (!type.toLowerCase().includes('application/json')) {
    return reply(415, { error: 'unsupported_media_type' });
  }

  let raw;
  try {
    raw = await request.text();
  } catch (err) {
    return reply(400, { error: 'bad_request' });
  }
  if (raw.length > MAX_BODY_BYTES) return reply(413, { error: 'too_large' });

  let input;
  try {
    input = JSON.parse(raw);
  } catch (err) {
    return reply(400, { error: 'bad_json' });
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return reply(400, { error: 'bad_json' });
  }

  // Hidden "website" field: real people never fill it in, bots usually do.
  // Pretend it worked so the bot moves on, but store nothing.
  if (typeof input.website === 'string' && input.website.trim() !== '') {
    return reply(200, { ok: true });
  }

  const email = text(input.email, 254).toLowerCase();
  if (!EMAIL_PATTERN.test(email)) return reply(400, { error: 'invalid_email' });

  const application = { email: email };
  for (const field of Object.keys(TEXT_LIMITS)) {
    application[field] = text(input[field], TEXT_LIMITS[field]);
  }
  for (const field of Object.keys(CHOICES)) {
    const picked = text(input[field], 40);
    if (picked !== '' && !CHOICES[field].includes(picked)) {
      return reply(400, { error: 'invalid_' + field });
    }
    application[field] = picked;
  }

  if (!env.EARLY_ACCESS) {
    // Say so plainly. Showing "You're on the list" without saving anything would lose people.
    console.error('early-access: KV binding EARLY_ACCESS is not set up, application not saved');
    return reply(503, { error: 'not_configured' });
  }

  const key = 'email:' + email;
  const now = new Date().toISOString();
  try {
    const existing = await env.EARLY_ACCESS.get(key, 'json');
    application.created = existing && existing.created ? existing.created : now;
    application.updated = now;
    await env.EARLY_ACCESS.put(key, JSON.stringify(application));
  } catch (err) {
    console.error('early-access: could not save to KV', err);
    return reply(500, { error: 'save_failed' });
  }

  if (env.EARLY_ACCESS_WEBHOOK) {
    const summary =
      'New Castled early access application: ' + email +
      ' (streams on: ' + (application.streams_on || '-') +
      ', computer: ' + (application.computer || '-') +
      ', chess: ' + (application.chess_username || '-') + ')';
    // Discord reads "content", Slack reads "text"; each ignores the other.
    const notify = fetch(env.EARLY_ACCESS_WEBHOOK, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: summary, text: summary }),
    }).catch(function (err) {
      console.error('early-access: webhook failed', err);
    });
    waitUntil(notify);
  }

  return reply(200, { ok: true });
}

export function onRequest() {
  return reply(405, { error: 'method_not_allowed' }, { allow: 'POST' });
}
