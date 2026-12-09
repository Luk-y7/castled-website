// Runs before every request to the site (Cloudflare Pages Functions middleware).
//
// The site lives at https://castled.live. The old address (castled.pages.dev) and the www
// address (www.castled.live) send visitors there, keeping the path and the query string.
// Every other host is served as normal: castled.live itself, preview deployments such as
// <hash>.castled.pages.dev, and local testing (localhost, wrangler's dev server).
//
// The redirect target is built from a fixed host, never from the request, so a crafted path
// or Host header cannot send anyone to another site.

const SITE_HOST = 'castled.live';
const REDIRECTED_HOSTS = new Set(['castled.pages.dev', 'www.castled.live']);

export function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  // 'castled.pages.dev.' (with the closing dot) is the same host, so judge it without the dot.
  if (!REDIRECTED_HOSTS.has(url.hostname.replace(/\.$/, ''))) return context.next();

  const target = new URL('https://' + SITE_HOST);
  target.pathname = url.pathname;
  target.search = url.search;

  // 301 for pages. 308 for everything else, so a form POST keeps its method and body.
  const status = request.method === 'GET' || request.method === 'HEAD' ? 301 : 308;
  return new Response(null, {
    status,
    // An hour, not forever: if the new address ever misbehaves, browsers stop following it soon.
    headers: { location: target.href, 'cache-control': 'public, max-age=3600' },
  });
}
