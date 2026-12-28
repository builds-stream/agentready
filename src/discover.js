// Find HTML files and turn each into a plain page record. Manual config wins over inference.
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { parse, walk, find, findAll, textOf, squash, splice } from './html.js';

export const MARK = 'data-ar-gen'; // set on every tag we add, so re-runs stay clean
const SKIP_DIRS = new Set(['node_modules']);

async function* htmlFiles(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : 1)) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const path = join(folder, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(path);
    else if (/\.html?$/i.test(entry.name)) yield path;
  }
}

export function routeFor(file, cleanUrls) {
  let route = '/' + file.replace(/(^|\/)index\.html?$/i, '$1');
  if (cleanUrls) route = route.replace(/\.html?$/i, '');
  return route;
}
/** '/pricing', '/pricing/' and '/pricing.html' all mean the same page. */
export const routeKey = route => route.replace(/(index)?\.html?$/i, '').replace(/\/+$/, '') || '/';
export const absolute = (config, route) => config.site.url + encodeURI(route);
const glob = pattern => new RegExp('^' + pattern.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*'));

export function strip(source) {
  const edits = findAll(parse(source), n => n.attrs && MARK in n.attrs)
    .map(n => ({ start: n.start, end: source[n.end] === '\n' ? n.end + 1 : n.end, text: '' }));
  return splice(source, edits);
}

const hidden = n => n.attrs && ('hidden' in n.attrs || n.attrs['aria-hidden'] === 'true' || n.attrs['data-agentready'] === 'ignore');
const CHROME = new Set(['script', 'style', 'noscript', 'template', 'svg', 'nav', 'footer', 'aside', 'form', 'head', 'dialog']);

/** Readable Markdown of the main content. Form values and hidden content are never read. */
export function markdown(node, base) {
  const render = n => {
    if (n.tag === '#text') return n.value.replace(/\s+/g, ' ');
    if (CHROME.has(n.tag) || hidden(n)) return '';
    const inner = () => n.children.map(render).join('');
    if (/^h[1-6]$/.test(n.tag)) return `\n\n${'#'.repeat(Math.min(6, Number(n.tag[1]) + 2))} ${squash(inner())}\n\n`;
    if (n.tag === 'a' && n.attrs.href) {
      const label = squash(inner());
      try {
        const url = new URL(n.attrs.href, base);
        if (label && /^(https?|mailto):$/.test(url.protocol)) return `[${label}](${url.href})`;
      } catch { /* bad href: keep the text */ }
      return label;
    }
    if (n.tag === 'img') return n.attrs.alt ? ` ${n.attrs.alt} ` : '';
    if (n.tag === 'br') return '\n';
    if (n.tag === 'pre') return `\n\n\`\`\`\n${textOf({ ...n, tag: 'span' }).replace(/^\n+|\s+$/g, '')}\n\`\`\`\n\n`;
    if (n.tag === 'li') return `\n- ${squash(inner())}`;
    if (n.tag === 'tr') return `\n${n.children.filter(c => c.attrs).map(c => squash(render(c))).join(' | ')}`;
    if (['p', 'div', 'section', 'article', 'ul', 'ol', 'table', 'blockquote', 'details', 'summary', 'header'].includes(n.tag)) return `\n\n${inner()}\n\n`;
    return inner();
  };
  return render(node).split(/(```[\s\S]*?```)/)
    .map((part, i) => i % 2 ? part : part.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n'))
    .join('').replace(/\n{3,}/g, '\n\n').trim();
}

function accessibleName(node, doc) {
  const { attrs } = node;
  const byId = id => find(doc, n => n.attrs?.id === id);
  const labelled = (attrs['aria-labelledby'] || '').split(/\s+/).filter(Boolean).map(byId).filter(Boolean).map(textOf).join(' ');
  if (squash(labelled)) return squash(labelled);
  if (squash(attrs['aria-label'] || '')) return squash(attrs['aria-label']);
  if (['input', 'select', 'textarea'].includes(node.tag)) {
    const type = (attrs.type || '').toLowerCase();
    if (['submit', 'button', 'reset'].includes(type)) return attrs.value || (type === 'button' ? '' : type);
    if (type === 'image') return attrs.alt || '';
    const label = find(doc, n => n.tag === 'label' && (attrs.id && n.attrs.for === attrs.id || [...walk(n)].includes(node)));
    // Text inside a wrapping <select>/<textarea> is a value, not part of the label.
    const own = n => n === node ? '' : n.tag === '#text' ? n.value : n.children.map(own).join(' ');
    return squash(label ? own(label) : attrs.title || '');
  }
  return squash(textOf(node)) || attrs.title || '';
}

/** Buttons and forms: names and field types only, never values. */
function interactive(doc) {
  const field = n => ['input', 'select', 'textarea'].includes(n.tag) && !['hidden', 'submit', 'button', 'reset', 'image'].includes(n.attrs.type);
  const forms = [], controls = [];
  for (const n of walk(doc, hidden)) {
    if (n.tag === '#text') continue;
    if (field(n) || n.tag === 'button' || n.tag === 'input' && ['submit', 'button', 'image'].includes(n.attrs.type) || n.attrs.role === 'button') {
      controls.push({ node: n, kind: field(n) ? 'field' : 'button', name: accessibleName(n, doc) });
    }
    if (n.tag === 'form') {
      const fields = findAll(n, field).map(f => ({ name: accessibleName(f, doc) || f.attrs.name || '', type: f.tag === 'input' ? f.attrs.type || 'text' : f.tag, required: 'required' in f.attrs }));
      if (fields.some(f => f.type === 'password') || hidden(n)) continue; // don't advertise sign-in forms
      const submit = find(n, b => b.tag === 'button' && b.attrs.type !== 'button' || b.tag === 'input' && b.attrs.type === 'submit');
      forms.push({ name: accessibleName(n, doc).length < 80 && n.attrs['aria-label'] || submit && accessibleName(submit, doc) || 'Form', method: (n.attrs.method || 'get').toLowerCase(), fields });
    }
  }
  return { forms, controls };
}

function extract(source, file, config) {
  const doc = parse(source);
  const route = routeFor(file, config.cleanUrls);
  const manual = Object.entries(config.pages).find(([k]) => routeKey(k) === routeKey(route))?.[1] || {};
  const metas = findAll(doc, n => n.tag === 'meta');
  const meta = name => metas.find(m => (m.attrs.name || m.attrs.property || '').toLowerCase() === name)?.attrs.content;
  const htmlEl = find(doc, n => n.tag === 'html');
  const body = find(doc, n => n.tag === 'main') || find(doc, n => n.tag === 'article') || find(doc, n => n.tag === 'body') || doc;
  const titleEl = find(doc, n => n.tag === 'title');
  const h1 = find(body, n => n.tag === 'h1');
  const paragraph = findAll(body, n => n.tag === 'p').map(p => squash(textOf(p))).find(t => t.length > 30) || '';
  const clip = t => t.length > 160 ? t.slice(0, 157).replace(/\s+\S*$/, '') + '…' : t;
  const title = manual.title || squash(titleEl ? textOf(titleEl) : '') || (h1 ? squash(textOf(h1)) : '');
  const url = absolute(config, route);
  const canonical = find(doc, n => n.tag === 'link' && n.attrs.rel === 'canonical')?.attrs.href;
  const details = findAll(body, n => n.tag === 'details' && 'data-faq' in n.attrs).map(d => {
    const q = d.children.find(c => c.tag === 'summary');
    return q && { q: squash(textOf(q)), a: squash(d.children.filter(c => c !== q).map(textOf).join(' ')) };
  }).filter(Boolean);
  const links = findAll(doc, n => n.tag === 'a' && n.attrs.href);
  const resolveLink = a => { try { const u = new URL(a.attrs.href, url); u.hash = ''; return u.href; } catch { return ''; } };

  return {
    file, route, url, source, doc, manual,
    title: title || route,
    hasTitle: Boolean(titleEl && squash(textOf(titleEl))),
    description: manual.description || meta('description') || clip(paragraph),
    hasDescription: Boolean(manual.description || meta('description')),
    keywords: manual.keywords || [],
    type: manual.type || (meta('og:type') === 'article' ? 'article' : 'website'),
    lang: htmlEl?.attrs.lang || '',
    canonical: manual.canonical || canonical || url,
    noindex: manual.noindex || /noindex/i.test(meta('robots') || ''),
    published: manual.published || meta('article:published_time') || '',
    modified: manual.modified || meta('article:modified_time') || '',
    image: manual.image || meta('og:image') || '',
    images: findAll(body, n => n.tag === 'img' && n.attrs.src && !n.attrs.src.startsWith('data:')).map(i => { try { return { url: new URL(i.attrs.src, url).href, alt: i.attrs.alt || '' }; } catch { return null; } }).filter(Boolean),
    headings: findAll(body, n => /^h[1-6]$/.test(n.tag)).map(h => ({ level: Number(h.tag[1]), text: squash(textOf(h)) })),
    markdown: markdown(body, url),
    faq: manual.faq || details,
    links: [...new Set(links.map(resolveLink).filter(Boolean))],
    navigation: findAll(doc, n => n.tag === 'nav').flatMap(n => findAll(n, a => a.tag === 'a' && a.attrs.href)).map(a => ({ label: squash(textOf(a)), url: resolveLink(a) })).filter(a => a.label && a.url),
    ...interactive(doc),
  };
}

/** Is a path blocked for all user agents? Longest matching rule wins, as in RFC 9309. */
export function disallowed(config, path) {
  if (!config.robots.enabled) return false;
  let best = { length: -1, block: false };
  for (const rule of config.robots.rules) {
    if (![].concat(rule.userAgent || '*').includes('*')) continue;
    for (const [patterns, block] of [[rule.disallow, true], [rule.allow, false]]) {
      for (const p of [].concat(patterns || [])) {
        const re = new RegExp(glob(p.replace(/\$$/, '')).source + (p.endsWith('$') ? '$' : ''));
        if (re.test(path) && (p.length > best.length || p.length === best.length && !block)) best = { length: p.length, block };
      }
    }
  }
  return best.block;
}

export async function discover(dir, config) {
  const pages = [];
  for await (const path of htmlFiles(dir)) {
    const file = relative(dir, path).split(sep).join('/');
    const original = await readFile(path, 'utf8');
    const page = extract(strip(original), file, config);
    page.original = original;
    page.excluded = /(^|\/)404\.html?$/i.test(file)
      || config.exclude.some(x => glob(x.startsWith('/') ? x : `/${x}`).test(page.route));
    // "public" pages are the only ones any generated file may mention.
    page.public = !page.excluded && !page.noindex && !disallowed(config, new URL(page.url).pathname);
    pages.push(page);
  }
  return pages.sort((a, b) => a.route < b.route ? -1 : a.route > b.route ? 1 : 0);
}
