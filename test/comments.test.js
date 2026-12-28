import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as acorn from 'acorn';
import { build } from '../src/index.js';
import { stripJs, stripCss, stripHtml } from '../src/comments.js';

test('removes JS comments without changing behaviour', () => {
  const code = `// SECRET
const a = 'http://x.com/*keep*/', re = /\\/*keep*\\//, t = \`//keep \${1 /* SECRET */}\`;
function f() { return/* SECRET
*/1 }
return [a, re.source, t, f()];`;
  const out = stripJs(code, acorn, {}, 'script');
  assert.doesNotMatch(out, /SECRET/);
  assert.deepEqual(new Function(out)(), new Function(code)());
});

test('CSS and HTML keep strings and framework markers', () => {
  assert.equal(stripCss('a/*x*/.b{content:"/*s*/";margin:1px/*x*/2px}'), 'a.b{content:"/*s*/";margin:1px 2px}');
  const html = '<!-- SECRET --><!--[--><a title="<!--keep-->">x</a><!--]--><textarea><!--keep--></textarea><style>/* SECRET */</style><script>// SECRET\n</script>';
  const out = stripHtml(html, acorn);
  assert.doesNotMatch(out, /SECRET/);
  assert.equal(out.match(/keep/g).length, 2);
  assert.match(out, /<!--\[-->/);
});

test('build cleans output files, leaves broken ones, and can keep licences', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ar-'));
  const files = { 'index.html': '<title>x</title><!-- SECRET -->', 'a.js': '/*! LICENCE */\nlet a; // SECRET', 'bad.js': 'let = ; // stays' };
  for (const [n, c] of Object.entries(files)) await writeFile(join(dir, n), c);
  const config = { site: 'https://example.com', agents: { webmcp: true }, removeComments: { keepLicenses: true } };
  const result = await build(config, dir);
  const read = n => readFile(join(dir, n), 'utf8');
  assert.doesNotMatch(await read('index.html') + await read('a.js'), /SECRET/);
  assert.match(await read('a.js'), /LICENCE/);
  assert.equal(await read('bad.js'), files['bad.js']);
  assert.ok(result.warnings.some(w => w.startsWith('bad.js')));
  assert.doesNotMatch(await read('agentready-webmcp.js'), /^\/\//m);
  assert.deepEqual((await build(config, dir)).kept, []);
});

test('comment removal is on by default, keeps licences and can be turned off', async () => {
  for (const [option, expected] of [[undefined, '/*! L */\n'], [false, '/*! L */\n// S'], [true, ' \n']]) {
    const dir = await mkdtemp(join(tmpdir(), 'ar-'));
    await writeFile(join(dir, 'a.js'), '/*! L */\n// S');
    await build({ site: 'https://example.com', removeComments: option }, dir);
    assert.equal(await readFile(join(dir, 'a.js'), 'utf8'), expected);
  }
});
