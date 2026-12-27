// Run with:  node --test --no-warnings tests/release-notes.test.mjs
//
// Checks the release notes page: it exists, every page links to it, every version has its own id,
// versions run newest first, and the newest one is the version the app (package.json) says it is.
// Reads files only; nothing is sent anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP_PACKAGE = join(ROOT, '..', 'castled', 'package.json');
const PAGES = readdirSync(ROOT).filter((name) => name.endsWith('.html')).sort();
const read = (name) => readFileSync(join(ROOT, name), 'utf8');
const page = () => read('release-notes.html');

/** One entry per `<section class="release" data-version=...>`, in page order. */
function versionSections(html) {
  const sections = [];
  const re = /<section class="release"[^>]*\sdata-version="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g;
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    sections.push({ version: m[1], id: /\sid="([^"]+)"/.exec(tag)?.[1], body: m[2], tag });
  }
  return sections;
}

const compare = (a, b) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

test('the release notes page exists and is titled Release notes', () => {
  assert.ok(PAGES.includes('release-notes.html'));
  const html = page();
  assert.match(html, /<title>Release notes · castled\.live<\/title>/);
  assert.equal(html.match(/<h1[ >]/g).length, 1);
  assert.match(html, /<h1[^>]*>Release notes<\/h1>/);
  assert.equal(html.match(/<main[ >]/g).length, 1);
  assert.match(html, /<html lang="en">/);
});

test('every page links to the release notes page in its footer', () => {
  for (const name of PAGES) {
    const footer = /<footer[\s\S]*?<\/footer>/.exec(read(name));
    assert.ok(footer, `${name} has a footer`);
    assert.match(footer[0], /<a href="release-notes\.html"( aria-current="page")?>Release notes<\/a>/, `${name} links to the release notes`);
  }
});

test('every page keeps the same footer links, in the same order', () => {
  for (const name of PAGES) {
    const nav = /<nav aria-label="Footer"[\s\S]*?<\/nav>/.exec(read(name));
    assert.ok(nav, `${name} has the footer nav`);
    const hrefs = [...nav[0].matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(hrefs, ['privacy.html', 'terms.html', 'release-notes.html', 'mailto:lukevideo500@gmail.com'], name);
  }
});

test('only the release notes page marks the Release notes link as the current page', () => {
  for (const name of PAGES) {
    assert.equal(/href="release-notes\.html" aria-current="page"/.test(read(name)), name === 'release-notes.html', name);
  }
});

test('the release notes page uses the same header and footer shell as the other pages', () => {
  const others = PAGES.filter((name) => name !== 'release-notes.html');
  const shell = (html) => ({
    header: /<div class="bar">[\s\S]*?<\/header><\/div>/.exec(html)?.[0].replace(' aria-current="page"', ''),
    footer: /<footer[\s\S]*?<\/footer>/.exec(html)?.[0].replace(' aria-current="page"', ''),
  });
  const mine = shell(page());
  assert.ok(mine.header && mine.footer);
  for (const name of others) {
    const theirs = shell(read(name));
    assert.equal(theirs.header, mine.header, `${name} header`);
    assert.equal(theirs.footer, mine.footer, `${name} footer`);
  }
});

test('every version has a unique id built from its number, and a date', () => {
  const sections = versionSections(page());
  assert.ok(sections.length >= 1);
  const ids = sections.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  assert.equal(new Set(sections.map((s) => s.version)).size, sections.length, 'versions are unique');
  const allIds = [...page().matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(allIds).size, allIds.length, 'no id is used twice anywhere on the page');
  for (const s of sections) {
    assert.match(s.version, /^\d+\.\d+\.\d+$/);
    assert.equal(s.id, 'v' + s.version.replaceAll('.', '-'));
    assert.ok(s.tag.includes(`aria-labelledby="${s.id}-title"`), `${s.id} is labelled by its heading`);
    assert.match(s.body, new RegExp(`<h2 id="${s.id}-title"><a href="#${s.id}">Version ${s.version.replaceAll('.', '\\.')}</a></h2>`));
    assert.match(s.body, /<time datetime="\d{4}-\d{2}-\d{2}">[A-Z][a-z]+ \d{1,2}, \d{4}<\/time>/);
  }
});

test('versions run newest first, and the newest one is the app version in package.json', (t) => {
  const sections = versionSections(page());
  for (let i = 1; i < sections.length; i++) {
    assert.ok(compare(sections[i - 1].version, sections[i].version) > 0, 'newest first');
  }
  if (!existsSync(APP_PACKAGE)) {
    t.skip('the app folder is not next to this repo, so its version cannot be compared');
    return;
  }
  const appVersion = JSON.parse(readFileSync(APP_PACKAGE, 'utf8')).version;
  assert.equal(sections[0].version, appVersion, 'the newest release notes section is the app version');
});

test('each version groups its bullets under New, Improved or Fixed, with no empty group', () => {
  for (const s of versionSections(page())) {
    const groups = [...s.body.matchAll(/<h3>([^<]*)<\/h3>\s*<ul>([\s\S]*?)<\/ul>/g)];
    assert.equal([...s.body.matchAll(/<h3>/g)].length, groups.length, `${s.id}: every group has a list`);
    assert.ok(groups.length >= 1);
    const names = groups.map((g) => g[1]);
    assert.deepEqual(names, ['New', 'Improved', 'Fixed'].filter((n) => names.includes(n)), `${s.id}: groups in order`);
    for (const g of groups) assert.ok(/<li>[^<]+/.test(g[2]), `${s.id}: ${g[1]} has items`);
  }
});

test('the first entry mentions this week’s changes, and says it is an early access build', () => {
  const html = page();
  for (const phrase of ['Early access build', 'choose a folder', 'Made with castled.live', 'chat in its own window', 'more reliable', 'viewer count', 'game info strip', 'Music from a file', 'push to talk', 'lighter on memory']) {
    assert.ok(html.toLowerCase().includes(phrase.toLowerCase()), phrase);
  }
});

test('the notes only claim a Game info layer when the app has one, and say where push to talk works', () => {
  const html = page();
  const sceneTypes = join(ROOT, '..', 'castled', 'src', 'shared', 'sceneTypes.ts');
  if (/game info layer/i.test(html)) {
    assert.ok(existsSync(sceneTypes), 'cannot check the Game info layer claim: app source not found');
    const layers = /LAYER_TYPES = \[([^\]]*)\]/.exec(readFileSync(sceneTypes, 'utf8'))?.[1] ?? '';
    assert.ok(/game/i.test(layers), 'the page names a Game info layer but the app has no such layer');
  }
  assert.ok(/push to talk works while a castled\.live window is in front/i.test(html), 'push to talk limit is stated');
});

test('lists in the Coming soon section have space above them', () => {
  assert.ok(/\.soon ul\{margin:12px 0 16px;/.test(page()));
});

test('the Coming soon list has only what is not built, and not the removed Encoder and Preset rows', () => {
  const html = page();
  const list = /id="coming-soon"[\s\S]*?<\/section>/.exec(html)[0];
  // Not built yet, so they stay here (the reasons are in the app's docs/NEEDS_LUKE.md).
  for (const item of ['Music from a YouTube link', 'Game sound on Mac', 'Streaming on Windows', 'Camera background blur and removal', 'Languages other than English', 'Installing updates automatically', 'Buying Pro']) {
    assert.ok(list.includes(item), item);
  }
  // Built, so each moved out of Coming soon into the newest version's New list.
  const newest = versionSections(html)[0].body;
  const newList = /<h3>New<\/h3>\s*<ul>([\s\S]*?)<\/ul>/.exec(newest)[1];
  const built = {
    'Instant replay (Pro)': /instant replay/i,
    'Vertical video': /vertical video/i,
    'Starting soon and Be right back scenes': /starting soon/i,
    'Alerts for cheers (bits)': /cheer/i,
    'Your own logo (Pro)': /own logo/i,
    'Chat command cooldowns (Pro)': /cooldown/i,
  };
  for (const [name, words] of Object.entries(built)) {
    assert.ok(!words.test(list), `${name} is no longer coming soon`);
    assert.ok(words.test(newList), `${name} is in the newest New list`);
  }
  assert.ok(!/encoder|preset/i.test(html), 'no Encoder or Preset anywhere');
  // The Coming soon section comes after every version section.
  assert.ok(html.indexOf('id="coming-soon"') > html.lastIndexOf('data-version='));
});

test('the vertical video note says castled.live does not post to Shorts, Reels or TikTok, and the Pro features say Pro', () => {
  const newest = versionSections(page())[0].body;
  const items = [...newest.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]);
  const pick = (re) => items.find((text) => re.test(text)) ?? '';
  assert.match(pick(/vertical video/i), /does not post to those sites/i);
  assert.match(pick(/own logo/i), /\(Pro\)/);
  assert.match(pick(/cooldown/i), /\(Pro\)/);
  assert.match(pick(/cheer/i), /reconnect/i);
});

test('headings stay in order: one h1, then h2 per section, h3 inside', () => {
  const levels = [...page().matchAll(/<h([1-6])[ >]/g)].map((m) => Number(m[1]));
  assert.equal(levels[0], 1);
  for (let i = 1; i < levels.length; i++) assert.ok(levels[i] - levels[i - 1] <= 1, 'no skipped heading level');
});

test('Chess.com appears only in the two allowed phrases', () => {
  const rest = page().replaceAll('Compatible with Chess.com', '').replaceAll('Not affiliated with Chess.com', '');
  assert.ok(!/chess\.com/i.test(rest));
});

test('the page adds no script beyond the site-wide Google tag, no new stylesheet and no new font', () => {
  const html = page();
  // The Google tag must be the same on every page, so compare with the pricing page.
  const scripts = (h) => h.match(/<script[\s\S]*?<\/script>/gi) ?? [];
  assert.equal(scripts(html).length, 2);
  assert.match(scripts(html)[0], /googletagmanager\.com\/gtm\.js\?id=GTM-WVN9TC3K"/);
  assert.deepEqual(scripts(html), scripts(read('pricing.html')));
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  const pricing = [...read('pricing.html').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links, pricing);
  assert.ok(!/@font-face|<img|url\(/i.test(html));
});

test('the page never uses red, which means live on this site', () => {
  const html = page().replace(/<svg[\s\S]*?<\/svg>/g, '');
  assert.ok(!/#FF5A36/i.test(html));
});

test('the marketing pages do not offer Windows without saying it is coming soon (streaming on Windows is on the Coming soon list)', () => {
  for (const file of ['index.html', 'faq.html', 'pricing.html', 'how-it-works.html']) {
    const text = read(file)
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(style|script|svg)[\s\S]*?<\/\1>/g, ' ');
    // Look at every place the word appears: the visible text and the description or other attributes.
    const sentences = text.replace(/<[^>]*>/g, (tag) => ' ' + [...tag.matchAll(/(?:content|alt|aria-label)="([^"]*)"/g)].map((m) => m[1]).join('. ') + '. ').split(/(?<=[.!?])\s+|\n/);
    for (const sentence of sentences.filter((s) => /windows/i.test(s))) {
      assert.match(sentence, /coming soon|not yet/i, `${file}: "${sentence.trim()}" names Windows without saying it is coming soon`);
    }
  }
});
