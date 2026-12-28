import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, check, inspect, normalize } from '../src/index.js';
import { parse, find, textOf } from '../src/html.js';

async function site(files) {
  const dir = await mkdtemp(join(tmpdir(), 'ar-'));
  for (const [name, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), content);
  }
  return dir;
}
const page = (title, body = '<p>Some readable text that is long enough to describe.</p>', head = '') =>
  `<!doctype html><html lang="en"><head><title>${title}</title>${head}</head><body><main><h1>${title}</h1>${body}</main></body></html>`;
const base = { site: 'https://example.com', security: { contact: 'a@example.com' } };
const read = (dir, f) => readFile(join(dir, f), 'utf8');

test('parser handles attributes, entities, comments and raw text', () => {
  const doc = parse('<!-- <title>no</title> --><script>"<title>no</title>"</script><title data-x="a>b">A &amp; B</title>');
  assert.equal(textOf(find(doc, n => n.tag === 'title')), 'A & B');
});

test('generates resources and passes check', async () => {
  const dir = await site({ 'index.html': page('Home'), 'docs/a.html': page('Guide') });
  await build(base, dir);
  assert.match(await read(dir, 'sitemap.xml'), /<loc>https:\/\/example\.com\/docs\/a\.html<\/loc>/);
  assert.match(await read(dir, 'robots.txt'), /Sitemap: https:\/\/example\.com\/sitemap\.xml/);
  assert.match(await read(dir, 'llms.txt'), /## Documentation\n\n- \[Guide\]/);
  assert.match(await read(dir, '.well-known/security.txt'), /Contact: mailto:a@example\.com\nExpires: /);
  assert.match(await read(dir, 'index.html'), /rel="canonical" href="https:\/\/example\.com\/"/);
  assert.deepEqual((await check(base, dir)).errors, []);
});

test('rebuilding is stable and picks up config changes', async () => {
  const dir = await site({ 'index.html': page('Home') });
  await build(base, dir);
  const first = await read(dir, 'index.html');
  await build(base, dir);
  assert.equal(await read(dir, 'index.html'), first);
  await build({ ...base, site: 'https://new.example' }, dir);
  assert.doesNotMatch(await read(dir, 'index.html'), /example\.com/);
});

test('manual values win; existing tags are otherwise kept', async () => {
  const dir = await site({ 'a.html': page('Old', undefined, '<meta content="mine" name="description">'), 'b.html': page('B', undefined, '<meta name="description" content="mine">') });
  await build({ ...base, pages: { '/a': { title: 'New $& title', description: 'Set' } } }, dir);
  const a = await read(dir, 'a.html');
  assert.match(a, /<title>New \$&amp; title<\/title>/);
  assert.match(a, /name="description" content="Set"/);
  assert.doesNotMatch(a, /mine/);
  assert.equal((await read(dir, 'b.html')).match(/name="description"/g).length, 1);
});

test('private pages and values never appear in public files', async () => {
  const dir = await site({
    'index.html': page('Home', '<nav><a href="/admin/x.html">SecretNav</a></nav><p hidden>SecretHidden</p><form><input type="hidden" name="t" value="SecretToken"><input aria-label="Q" value="SecretValue"></form>'),
    'admin/x.html': page('SecretAdmin'),
    'n.html': page('SecretNoindex', undefined, '<meta name="robots" content="noindex">'),
  });
  await build({ ...base, robots: { rules: [{ userAgent: '*', disallow: ['/admin/'] }] } }, dir);
  for (const f of ['sitemap.xml', 'llms.txt', 'llms-full.txt', 'agent-manifest.json', 'entities.json']) {
    assert.doesNotMatch(await read(dir, f), /Secret|admin/, f);
  }
});

test('never overwrites a hand-written file', async () => {
  const dir = await site({ 'index.html': page('Home'), 'robots.txt': 'mine\n' });
  const result = await build(base, dir);
  assert.equal(await read(dir, 'robots.txt'), 'mine\n');
  assert.deepEqual(result.kept, ['robots.txt']);
});

test('works on minimal HTML without <head>, and JSON-LD cannot break out', async () => {
  const dir = await site({ 'index.html': '<!doctype html><meta charset="utf-8"><title>T</title><h1>&lt;/script&gt;</h1>' });
  await build({ ...base, pages: { '/': { title: '</script><b>' } } }, dir);
  const out = await read(dir, 'index.html');
  assert.match(out, /^<!doctype html><meta charset="utf-8">/);
  assert.equal(out.match(/<\/script>/g).length, 1);
});

test('audit reports accessibility problems', async () => {
  const dir = await site({ 'index.html': '<title>x</title><img src="a.png"><button></button><input><h1>a</h1><h3>b</h3>' });
  const text = (await inspect(base, dir)).results.map(r => r.message).join('\n');
  for (const needle of [/missing alt/, /without a label/, /accessible name/, /skipped/, /<main>/, /language/]) assert.match(text, needle);
});

test('hreflang, feed, AI crawler rules', async () => {
  const dir = await site({ 'index.html': page('Home'), 'fr/index.html': page('Accueil'), 'blog/p.html': page('Post', undefined, '<meta property="article:published_time" content="2026-01-02">') });
  await build({ ...base, i18n: { default: 'en', locales: { en: '/', fr: '/fr/' } }, feed: true, robots: { aiCrawlers: 'block' } }, dir);
  assert.match(await read(dir, 'index.html'), /hreflang="fr" href="https:\/\/example\.com\/fr\/"/);
  assert.match(await read(dir, 'feed.xml'), /<title>Post<\/title>/);
  assert.match(await read(dir, 'robots.txt'), /User-agent: GPTBot[\s\S]*Disallow: \//);
});

test('rejects bad config', () => {
  assert.throws(() => normalize({ site: 'nope' }), /full URL/);
  assert.throws(() => normalize({ ...base, security: { contact: 'a@b.com\nEvil: 1' } }), /security\.contact/);
});

test('demo builds cleanly', async () => {
  const dir = await site({});
  await cp(fileURLToPath(new URL('../demo', import.meta.url)), dir, { recursive: true });
  const config = (await import('../demo/agentready.config.js')).default;
  await build(config, dir);
  assert.deepEqual((await check(config, dir)).errors, []);
});
