// Delete comments from built HTML, JS, CSS and SVG. JavaScript is parsed with acorn,
// because text matching can mistake strings or regular expressions for comments.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { parse, findAll, splice } from './html.js';

const LICENSE = /^!|@license|@preserve|@copyright|SPDX-License-Identifier/i;
// Comments that React, Vue, Svelte and similar read at runtime. Removing them breaks hydration.
const MARKER = /^(\s*|\$[?!~]?|\/\$|\[!?|\]!?|[!&-]|teleport (start|end|anchor))$/;
const kept = (text, options) => options.keepLicenses && LICENSE.test(text.trim());

export async function loadParser() {
  try { return await import('acorn'); } catch {
    throw new Error('removeComments needs the "acorn" parser. Run "npm install", or set removeComments: false.');
  }
}

/** Returns null if the code cannot be parsed, so the caller can leave it alone. */
export function stripJs(code, acorn, options = {}, sourceType) {
  for (const type of sourceType ? [sourceType] : ['module', 'script']) {
    const found = [];
    try {
      acorn.parse(code, { ecmaVersion: 'latest', sourceType: type, allowHashBang: true, allowReturnOutsideFunction: type === 'script',
        onComment: (block, text, start, end) => found.push({ block, text, start, end }) });
    } catch { continue; }
    return splice(code, found
      .filter(c => !(c.start === 0 && code.startsWith('#!')) && !kept(c.text, options))
      // A block comment can separate two tokens or two lines, so leave that behind.
      .map(c => ({ start: c.start, end: c.end, text: !c.block ? '' : /[\n\r\u2028\u2029]/.test(c.text) ? '\n' : ' ' })));
  }
  return null;
}

export function stripCss(css, options = {}) {
  const word = c => /[\w%-]|[^\x00-\x7f]/.test(c || '');
  return css.replace(/"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|url\(\s*[^"'\s)][^)]*\)|\\[\s\S]|\/\*([\s\S]*?)(?:\*\/|$)/gi,
    (match, text, at) => text === undefined || kept(text, options) ? match
      : word(css[at - 1]) && word(css[at + match.length]) ? ' ' : '');
}

export const stripSvg = (svg, options = {}) => svg.replace(/(<!\[CDATA\[[\s\S]*?\]\]>)|<!--([\s\S]*?)-->/g,
  (match, cdata, text) => cdata || kept(text, options) ? match : '');

export function stripHtml(html, acorn, options = {}, warn = () => {}) {
  const doc = parse(html);
  const edits = doc.comments.filter(c => {
    const text = html.slice(c.start + 4, c.end - 3);
    return !MARKER.test(text) && !kept(text, options);
  }).map(c => ({ ...c, text: '' }));
  for (const node of findAll(doc, n => n.tag === 'script' || n.tag === 'style')) {
    const inner = node.children[0];
    if (!inner) continue;
    let next = inner.value;
    if (node.tag === 'style') next = stripCss(inner.value, options);
    else {
      const type = (node.attrs.type || '').trim().toLowerCase();
      if (!['', 'module', 'text/javascript', 'application/javascript'].includes(type)) continue; // JSON, templates
      next = stripJs(inner.value, acorn, options, type === 'module' ? 'module' : 'script');
      if (next === null) { warn('an inline script could not be parsed; its comments remain'); continue; }
    }
    if (next !== inner.value) edits.push({ start: inner.start, end: inner.end, text: next });
  }
  return splice(html, edits);
}

async function* assets(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const path = join(folder, entry.name);
    if (entry.isDirectory()) yield* assets(path);
    else if (/\.(m?js|cjs|css|svg|map)$/i.test(entry.name)) yield path;
  }
}

/** Clean every JS, CSS and SVG file in the output folder. HTML is handled by build(). */
export async function cleanAssets(dir, acorn, options, { skip, pages, dryRun, warn }) {
  // Changing a file with an integrity="" hash would make the browser block it.
  const locked = new Set(pages.flatMap(p => findAll(p.doc, n => n.attrs?.integrity && (n.attrs.src || n.attrs.href))
    .map(n => (n.attrs.src || n.attrs.href).split(/[?#]/)[0].split('/').pop())));
  let changed = 0, maps = 0;
  for await (const path of assets(dir)) {
    const name = relative(dir, path).split(sep).join('/');
    if (name.endsWith('.map')) { maps++; continue; }
    if (skip.includes(name)) continue;
    const source = await readFile(path, 'utf8');
    const next = /\.css$/i.test(name) ? stripCss(source, options)
      : /\.svg$/i.test(name) ? stripSvg(source, options)
        : stripJs(source, acorn, options);
    if (next === null) { warn(`${name}: could not be parsed, so its comments remain.`); continue; }
    if (next === source) continue;
    if (locked.has(name.split('/').pop())) { warn(`${name}: has an integrity hash, so its comments remain.`); continue; }
    changed++;
    if (!dryRun) await writeFile(path, next);
  }
  if (maps) warn(`${maps} source map file(s) found. They can contain your original comments; turn source maps off.`);
  return changed;
}
