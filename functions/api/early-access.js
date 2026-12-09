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
//   4. To get each application by email: make a free account at resend.com using the address
//      that should receive them (lukevideo500@gmail.com), create an API key, and add it under
//      Settings > Variables and Secrets as a Secret named RESEND_API_KEY (Production), then
//      redeploy. Without the key nothing is emailed, but applications are still saved.
//      Optional plain-text variables: NOTIFY_EMAIL (where the email goes; default below) and
//      EARLY_ACCESS_FROM (the sender; default is Resend's shared test sender, which Resend only
//      lets send to the address the Resend account was created with).
//
// Each application is stored under the key "email:<lowercased address>", so applying twice
// updates the existing entry instead of adding a duplicate.

const MAX_BODY_BYTES = 10 * 1024;

const DEFAULT_NOTIFY_EMAIL = 'lukevideo500@gmail.com';
// The display name is in quotes because it contains a dot (RFC 5322); the address is unchanged.
const DEFAULT_FROM = '"castled.live early access" <onboarding@resend.dev>';
const RESEND_URL = 'https://api.resend.com/emails';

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

// True when a repeat submission says the same thing as what is already saved.
function sameAnswers(saved, application) {
  if (!saved) return false;
  const fields = ['email'].concat(Object.keys(TEXT_LIMITS), Object.keys(CHOICES));
  return fields.every(function (field) {
    return saved[field] === application[field];
  });
}

// Emails the application to the site owner through Resend. Never throws: the application is
// already saved by the time this runs, so a failed email must not turn into an error page.
async function emailOwner(env, application, isNew) {
  const to = text(env.NOTIFY_EMAIL, 254) || DEFAULT_NOTIFY_EMAIL;
  const from = text(env.EARLY_ACCESS_FROM, 254) || DEFAULT_FROM;
  const line = function (label, value) {
    return label + ': ' + (value || '-');
  };
  const body = [
    isNew ? 'Someone new applied for castled.live early access.' : 'An existing applicant changed their answers.',
    '',
    line('Email', application.email),
    line('Name', application.name),
    line('Streams on', application.streams_on),
    line('Channel', application.channel),
    line('Computer', application.computer),
    line('How often they stream', application.how_often),
    line('Streams with', application.streams_with),
    line('Chess.com username', application.chess_username),
    '',
    'Notes:',
    application.notes || '-',
    '',
    'Reply to this email to write to them.',
  ].join('\n');

  try {
    const response = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + env.RESEND_API_KEY,
        'content-type': 'application/json',
        'user-agent': 'castled-website',
      },
      body: JSON.stringify({
        from: from,
        to: [to],
        reply_to: application.email,
        subject: (isNew ? 'New' : 'Updated') + ' castled.live early access application: ' + application.email,
        text: body,
      }),
    });
    if (!response.ok) {
      // Resend explains what is wrong (bad key, sender not allowed to reach this address, ...).
      const detail = (await response.text().catch(function () { return ''; })).slice(0, 300);
      console.error('early-access: email not sent, Resend answered ' + response.status + ': ' + detail);
    }
  } catch (err) {
    console.error('early-access: email not sent', err);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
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
  let existing = null;
  try {
    existing = await env.EARLY_ACCESS.get(key, 'json');
    application.created = existing && existing.created ? existing.created : now;
    application.updated = now;
    await env.EARLY_ACCESS.put(key, JSON.stringify(application));
  } catch (err) {
    console.error('early-access: could not save to KV', err);
    return reply(500, { error: 'save_failed' });
  }

  // Tell the owner. A repeat submission that changes nothing is not worth another email.
  const isNew = !existing;
  const worthTelling = isNew || !sameAnswers(existing, application);

  if (worthTelling && env.EARLY_ACCESS_WEBHOOK) {
    // The email and the chess username are typed by strangers. Slack turns <!channel>, <!here> and
    // <@U123> into pings, so no angle brackets go into the message; Discord pings on @everyone,
    // @here and roles unless allowed_mentions says otherwise (an empty parse list: ping nobody).
    const plain = function (value) {
      return value.replace(/[<>]/g, '');
    };
    const summary =
      (isNew ? 'New' : 'Updated') + ' castled.live early access application: ' + plain(email) +
      ' (streams on: ' + (application.streams_on || '-') +
      ', computer: ' + (application.computer || '-') +
      ', chess: ' + (plain(application.chess_username) || '-') + ')';
    // Discord reads "content" and "allowed_mentions", Slack reads "text"; each ignores the rest.
    const notify = fetch(env.EARLY_ACCESS_WEBHOOK, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: summary, text: summary, allowed_mentions: { parse: [] } }),
    }).catch(function (err) {
      console.error('early-access: webhook failed', err);
    });
    // Call it as context.waitUntil(...) so it keeps its `this` (in Workers a detached waitUntil
    // can throw "Illegal invocation").
    context.waitUntil(notify);
  }

  if (worthTelling && env.RESEND_API_KEY) {
    context.waitUntil(emailOwner(env, application, isNew));
  } else if (worthTelling) {
    console.warn('early-access: RESEND_API_KEY is not set, so no email was sent about ' + email);
  }

  return reply(200, { ok: true });
}

export function onRequest() {
  return reply(405, { error: 'method_not_allowed' }, { allow: 'POST' });
}
