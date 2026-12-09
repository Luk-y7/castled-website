// Run with:  node --test --no-warnings tests/links.test.mjs
//
// Guards the mechanical parts of every page: no placeholder or broken links, every picture has alt
// text, every form field has a label, headings stay in order, one language and one contact address,
// and no page states a price other than $0 (the Pro price is not decided). Reads files only;
// nothing is sent anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = readdirSync(ROOT).filter((name) => name.endsWith('.html')).sort();
const read = (name) => readFileSync(join(ROOT, name), 'utf8');
const strip = (html) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script)[\s\S]*?<\/\1>/g, '<$1></$1>');
const idsOf = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const attr = (tag, name) => new RegExp('\\s' + name + '="([^"]*)"').exec(tag)?.[1];

test('every link and picture on every page goes somewhere real', () => {
  for (const file of PAGES) {
    const html = strip(read(file));
    for (const m of html.matchAll(/<(a|link|img|script)\b[^>]*>/g)) {
      const tag = m[0];
      const target = m[1] === 'a' || m[1] === 'link' ? attr(tag, 'href') : attr(tag, 'src');
      if (m[1] === 'a') assert.notEqual(target, undefined, `${file}: a link with no href: ${tag}`);
      if (target === undefined) continue;
      assert.ok(target !== '' && target !== '#', `${file}: placeholder link ${tag}`);
      if (/^mailto:/.test(target)) continue;
      if (/^https?:/.test(target)) {
        assert.ok(target.startsWith('https://'), `${file}: ${target} is not https`);
        assert.ok(!/pages\.dev/.test(target), `${file}: ${target} points at the old address`);
        continue;
      }
      const [path, hash] = target.split('#');
      const local = path === '' ? file : path;
      assert.ok(existsSync(join(ROOT, local)), `${file}: ${target} does not exist`);
      if (hash) assert.ok(idsOf(local.endsWith('.html') ? read(local) : '').has(hash), `${file}: ${target} has no such id`);
    }
    for (const m of html.matchAll(/<a\b[^>]*\starget="_blank"[^>]*>/g)) {
      assert.match(attr(m[0], 'rel') ?? '', /noopener/, `${file}: target=_blank without rel=noopener: ${m[0]}`);
    }
  }
});

test('every picture has an alt attribute (empty is right for decoration)', () => {
  for (const file of PAGES) {
    for (const m of strip(read(file)).matchAll(/<img\b[^>]*>/g)) assert.notEqual(attr(m[0], 'alt'), undefined, `${file}: ${m[0]}`);
  }
});

test('every form field has a label for it, or an aria-label', () => {
  for (const file of PAGES) {
    const html = strip(read(file));
    for (const m of html.matchAll(/<(input|textarea|select)\b[^>]*>/g)) {
      if (attr(m[0], 'type') === 'hidden') continue;
      const id = attr(m[0], 'id');
      const labelled = (id !== undefined && new RegExp('<label[^>]*\\sfor="' + id + '"').test(html)) || attr(m[0], 'aria-label') !== undefined;
      assert.ok(labelled, `${file}: no label for ${m[0].slice(0, 80)}`);
    }
  }
});

test('every page says its language, has one h1, and its headings never skip a level', () => {
  for (const file of PAGES) {
    const html = strip(read(file));
    assert.match(html, /<html[^>]*\slang="en"/, `${file}: lang`);
    const levels = [...html.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
    assert.equal(levels.filter((n) => n === 1).length, 1, `${file}: exactly one h1`);
    levels.forEach((level, i) => assert.ok(i === 0 || level <= levels[i - 1] + 1, `${file}: h${level} follows h${levels[i - 1]}`));
  }
});

test('every page shows the same contact address, and it is the one the Function emails', () => {
  const owner = /const DEFAULT_NOTIFY_EMAIL = '([^']+)'/.exec(readFileSync(join(ROOT, 'functions/api/early-access.js'), 'utf8'))?.[1];
  assert.ok(owner, 'found the Function owner address');
  for (const file of PAGES) {
    for (const m of read(file).matchAll(/mailto:([^"?]+)/g)) assert.equal(m[1], owner, `${file}: ${m[0]}`);
  }
});

test('no page states a price other than $0 (the Pro price is announced later)', () => {
  for (const file of PAGES) {
    const text = strip(read(file)).replace(/<[^>]*>/g, ' ');
    for (const m of text.matchAll(/\$\s?\d[\d.,]*/g)) assert.equal(m[0].replace(/\s/g, ''), '$0', `${file}: ${m[0]}`);
    assert.ok(!/€|£|per month|\/mo\b|a month|per year/i.test(text), `${file}: states a billing period`);
  }
});
