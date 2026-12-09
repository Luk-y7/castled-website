// Run with:  node --test --no-warnings tests/brand.test.mjs
//
// Guards the castled.live brand: the product name is always written "castled.live" (lower case,
// also at the start of a sentence), every page names its own canonical address, and the Chess.com
// wording rule still holds. Reads files only; nothing is sent anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(join(ROOT, name), 'utf8');
const PAGES = readdirSync(ROOT).filter((name) => name.endsWith('.html')).sort();
const FUNCTIONS = ['functions/_middleware.js', 'functions/api/early-access.js'];

/** The address a page is served at once the host's clean URLs are applied. */
const pathOf = (file) => (file === 'index.html' ? '/' : '/' + file.replace(/\.html$/, ''));

const headOf = (html) => /<head>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? '';
const footerOf = (html) => /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '';

/** Everything a visitor can read or hear: text, plus the title, meta, alt, aria-label and title attributes. */
function visibleText(html) {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script)[\s\S]*?<\/\1>/g, ' ');
  const attributes = [...body.matchAll(/\s(?:alt|aria-label|title|placeholder|content)="([^"]*)"/g)].map((m) => m[1]);
  const title = /<title>([\s\S]*?)<\/title>/.exec(body)?.[1] ?? '';
  const text = body.replace(/<[^>]*>/g, ' ');
  return [title, ...attributes, text].join('\n');
}

test('there are pages to check, and every one is one of the known pages', () => {
  assert.deepEqual(PAGES, ['early-access.html', 'faq.html', 'how-it-works.html', 'index.html', 'pricing.html', 'privacy.html', 'release-notes.html', 'terms.html']);
});

test('the name is never written with a capital C: visible text, titles, meta, alt text and email text', () => {
  for (const file of PAGES) {
    const html = read(file);
    assert.ok(!/Castled/i.test(visibleText(html).replace(/castled\.live/g, '')), `${file}: visible text still says Castled`);
    // Nothing hidden either (attributes, comments), so it cannot come back through a copy and paste.
    assert.ok(!/Castled|CASTLED/.test(html), `${file}: has a capitalised Castled somewhere`);
  }
  for (const file of FUNCTIONS) {
    assert.ok(!/Castled|CASTLED/.test(read(file)), `${file}: has a capitalised Castled (the emails the Function sends must say castled.live)`);
  }
});

test('on every page, each use of the name is exactly castled.live', () => {
  for (const file of PAGES) {
    const html = read(file);
    for (const m of html.matchAll(/castled/gi)) {
      assert.equal(html.slice(m.index, m.index + 'castled.live'.length), 'castled.live', `${file}: "${html.slice(Math.max(0, m.index - 20), m.index + 30)}"`);
    }
  }
});

test('every page title contains castled.live', () => {
  for (const file of PAGES) {
    const titles = [...read(file).matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1]);
    assert.equal(titles.length, 1, `${file}: exactly one title`);
    assert.ok(titles[0].includes('castled.live'), `${file}: title "${titles[0]}" names castled.live`);
  }
  assert.match(read('privacy.html'), /<title>Privacy Policy · castled\.live<\/title>/);
});

test('every page has a description and the name in the header and footer is castled.live', () => {
  for (const file of PAGES) {
    const html = read(file);
    assert.match(html, /<meta name="description" content="[^"]+">/, `${file}: description`);
    const bar = /<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? '';
    const wordmark = /<a href="index\.html"[^>]*>([\s\S]*?)<\/a>/.exec(bar)?.[1] ?? '';
    assert.equal(wordmark.replace(/<svg[\s\S]*?<\/svg>/, '').trim(), 'castled.live', `${file}: header wordmark`);
    assert.match(footerOf(html), /© 2026 castled\.live</, `${file}: footer line`);
  }
});

test('every page has one canonical link to its own castled.live address, in the head', () => {
  for (const file of PAGES) {
    const html = read(file);
    const all = [...html.matchAll(/<link[^>]*\srel="canonical"[^>]*>/g)];
    assert.equal(all.length, 1, `${file}: exactly one canonical link`);
    assert.equal(
      [...headOf(html).matchAll(/<link rel="canonical" href="([^"]+)">/g)].map((m) => m[1]).join(),
      'https://castled.live' + pathOf(file),
      `${file}: canonical link in <head>`
    );
  }
  assert.match(read('index.html'), /<link rel="canonical" href="https:\/\/castled\.live\/">/);
  assert.match(read('privacy.html'), /<link rel="canonical" href="https:\/\/castled\.live\/privacy">/);
});

test('no page, and no email the Function sends, points at the old castled.pages.dev address', () => {
  // (functions/_middleware.js is left out: it has to name the old address to redirect it.)
  for (const file of [...PAGES, 'functions/api/early-access.js']) {
    assert.ok(!/pages\.dev/i.test(read(file)), `${file}: mentions pages.dev`);
  }
});

test('the Chess.com wording rule still holds', () => {
  for (const file of PAGES) {
    const html = read(file);
    const footer = footerOf(html);
    assert.ok(footer.includes('Compatible with Chess.com.'), `${file}: footer says Compatible with Chess.com`);
    assert.ok(footer.includes('Not affiliated with Chess.com'), `${file}: footer says Not affiliated with Chess.com`);
    assert.ok(footer.includes('Compatible with Chess.com. Not affiliated with Chess.com, Twitch or YouTube.'), `${file}: footer wording is unchanged`);
    // The name appears outside the footer only where it is a factual answer: the FAQ and the legal pages.
    if (!['faq.html', 'privacy.html', 'terms.html'].includes(file)) {
      assert.ok(!/chess\.com/i.test(html.replace(footer, '')), `${file}: Chess.com outside the footer`);
    }
    // Never in a title, a description, alt text or an aria-label, and never linked or drawn.
    const head = headOf(html);
    assert.ok(!/chess\.com/i.test(/<title>[\s\S]*?<\/title>/.exec(head)[0]), `${file}: Chess.com in the title`);
    assert.ok(!/chess\.com/i.test(/<meta name="description"[^>]*>/.exec(head)[0]), `${file}: Chess.com in the description`);
    assert.ok(![...html.matchAll(/\s(?:alt|aria-label)="([^"]*)"/g)].some((m) => /chess\.com/i.test(m[1])), `${file}: Chess.com in alt text or an aria-label`);
    assert.ok(!/(?:href|src)="[^"]*chess\.com/i.test(html), `${file}: links to or loads something from Chess.com`);
  }
});

test('the header wordmark has no fixed width, so the longer name cannot be clipped', () => {
  for (const file of PAGES) {
    const bar = /<header[\s\S]*?<\/header>/.exec(read(file))?.[0] ?? '';
    const style = /<a href="index\.html"[^>]*style="([^"]*)"/.exec(bar)?.[1] ?? '';
    assert.ok(style.length > 0, `${file}: found the wordmark`);
    assert.ok(!/(?:^|;)\s*(?:min-|max-)?width\s*:|overflow|text-overflow|nowrap/.test(style), `${file}: wordmark style "${style}"`);
  }
});

test('every page has balanced tags and one html, head, body and main', () => {
  const VOID = new Set(['meta', 'link', 'br', 'hr', 'img', 'input', 'source', 'area', 'base', 'col', 'embed', 'track', 'wbr']);
  for (const file of PAGES) {
    const html = read(file)
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/g, '<$1></$1>');
    const stack = [];
    for (const m of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)) {
      const [, closing, name, rest] = m;
      const tag = name.toLowerCase();
      if (VOID.has(tag) || rest.trimEnd().endsWith('/')) continue;
      if (!closing) {
        stack.push(tag);
      } else {
        assert.equal(stack.pop(), tag, `${file}: </${tag}> closes the wrong tag near "${html.slice(m.index - 40, m.index + 20).replace(/\s+/g, ' ')}"`);
      }
    }
    assert.deepEqual(stack, [], `${file}: unclosed tags`);
    for (const tag of ['html', 'head', 'body', 'main']) {
      assert.equal(html.match(new RegExp('<' + tag + '[ >]', 'g'))?.length, 1, `${file}: one <${tag}>`);
    }
    assert.match(html, /^<!doctype html>/i, `${file}: doctype`);
  }
});

test('the README names the new address and the redirect', () => {
  const readme = read('README.md');
  assert.match(readme, /^# castled\.live website/m);
  assert.ok(readme.includes('functions/_middleware.js'), 'mentions the middleware');
  assert.ok(readme.includes('https://castled.live'), 'names the new address');
  for (const file of [...PAGES, ...FUNCTIONS]) assert.ok(readme.includes('`' + file + '`'), `README page table lists ${file}`);
  // castled.pages.dev may appear only to say it redirects.
  for (const line of readme.split('\n').filter((l) => /pages\.dev/i.test(l))) {
    assert.ok(/redirect|preview|old address|no longer/i.test(line), `README line mentions pages.dev without saying it redirects: ${line}`);
  }
});
