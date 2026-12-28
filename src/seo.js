import { find, findAll, escapeHtml as esc, splice } from './html.js';
import { MARK, absolute, routeKey } from './discover.js';

const AI_CRAWLERS = ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended', 'CCBot'];
export const xml = s => esc(s).replace(/'/g, '&apos;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
export const json = data => JSON.stringify(data).replace(/</g, '\\u003c');
const toUrl = (config, value) => { try { return new URL(value, config.site.url + '/').href; } catch { return ''; } };

/** Language versions of a page, only for versions that actually exist. */
export function alternates(config, page, pages) {
  if (!config.i18n) return [];
  const locales = Object.entries(config.i18n.locales).map(([lang, p]) => [lang, p.replace(/\/*$/, '/')]).sort((a, b) => b[1].length - a[1].length);
  const own = locales.find(([, p]) => page.route.startsWith(p));
  if (!own) return [];
  const rest = page.route.slice(own[1].length);
  const found = locales.flatMap(([lang, prefix]) => {
    const match = pages.find(p => p.public && routeKey(p.route) === routeKey(prefix + rest)
      && locales.find(([, x]) => p.route.startsWith(x))[0] === lang);
    return match ? [{ lang, url: match.url }] : [];
  }).sort((a, b) => a.lang < b.lang ? -1 : 1);
  if (found.length < 2) return [];
  const fallback = found.find(a => a.lang === (config.i18n.default || locales.at(-1)[0]));
  return fallback ? [...found, { lang: 'x-default', url: fallback.url }] : found;
}

export function structuredData(config, page, pages) {
  const { site } = config;
  const home = `${site.url}/`;
  const graph = [];
  if (page.route === '/') {
    graph.push({ '@type': 'WebSite', '@id': `${home}#website`, url: home, name: site.name, ...(site.description && { description: site.description }) });
    const org = config.organization;
    if (org) graph.push({ '@type': 'Organization', '@id': `${home}#organization`, url: home, ...org, ...(org.logo && { logo: toUrl(config, org.logo) }) });
  }
  graph.push({
    '@type': page.type === 'article' ? 'Article' : 'WebPage', '@id': `${page.canonical}#page`, url: page.canonical,
    name: page.title, ...(page.type === 'article' && { headline: page.title }),
    ...(page.description && { description: page.description }),
    ...(page.lang && { inLanguage: page.lang }),
    ...(page.image && { image: toUrl(config, page.image) }),
    ...(page.published && { datePublished: page.published }),
    ...(page.modified && { dateModified: page.modified }),
    ...(page.keywords.length && { keywords: page.keywords.join(', ') }),
    isPartOf: { '@id': `${home}#website` },
  });
  if (config.seo.breadcrumbs && page.route !== '/') {
    const parts = page.route.split('/').filter(Boolean);
    const trail = [{ name: 'Home', url: home }];
    for (let i = 1; i < parts.length; i++) {
      const parent = pages.find(p => p.public && routeKey(p.route) === routeKey('/' + parts.slice(0, i).join('/')));
      if (parent) trail.push({ name: parent.title, url: parent.url });
    }
    trail.push({ name: page.title, url: page.url });
    graph.push({ '@type': 'BreadcrumbList', itemListElement: trail.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name, item: t.url })) });
  }
  if (page.faq.length) {
    graph.push({ '@type': 'FAQPage', mainEntity: page.faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  }
  for (const product of config.products.filter(p => p.page && routeKey(p.page) === routeKey(page.route))) {
    const { page: _, ...data } = product;
    graph.push({ '@type': 'Product', ...data, ...(data.image && { image: toUrl(config, data.image) }), url: page.url });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

/** Add missing head tags. Existing tags are only changed when config sets a value. */
export function inject(config, page, pages, extra = []) {
  const { source, doc, manual } = page;
  const edits = [], add = [];
  const all = tag => findAll(doc, n => n.tag === tag);
  const whole = n => ({ start: n.start, end: n.end });
  const meta = (attr, key, content, override) => {
    if (!content) return;
    const old = all('meta').find(m => m.attrs[attr]?.toLowerCase() === key);
    const tag = `<meta ${attr}="${key}" content="${esc(content)}"`;
    if (!old) add.push(`${tag} ${MARK}>`);
    else if (override && old.attrs.content !== content) edits.push({ ...whole(old), text: `${tag}>` });
  };
  const link = (attrs, exists, override) => {
    const old = all('link').find(exists);
    const tag = `<link ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}`;
    if (!old) add.push(`${tag} ${MARK}>`);
    else if (override && old.attrs.href !== attrs.href) edits.push({ ...whole(old), text: `${tag}>` });
  };

  const htmlEl = find(doc, n => n.tag === 'html');
  const lang = config.site.language;
  if (config.accessibility.autofix && htmlEl && !htmlEl.attrs.lang && lang) {
    edits.push({ start: htmlEl.start + 5, end: htmlEl.start + 5, text: ` lang="${esc(lang)}"` });
  }

  if (config.seo.enabled) {
    const title = find(doc, n => n.tag === 'title');
    if (!title && (manual.title || config.accessibility.autofix) && page.title !== page.route) add.push(`<title>${esc(page.title)}</title>`);
    else if (title && manual.title) edits.push({ start: title.openEnd, end: title.closeStart, text: esc(manual.title) });
    meta('name', 'description', page.description, manual.description);
    if (config.seo.canonical) link({ rel: 'canonical', href: page.canonical }, l => l.attrs.rel === 'canonical', manual.canonical);
    const image = page.image && toUrl(config, page.image);
    if (config.seo.openGraph) {
      meta('property', 'og:title', page.title, manual.title);
      meta('property', 'og:description', page.description, manual.description);
      meta('property', 'og:url', page.canonical, manual.canonical);
      meta('property', 'og:type', page.type === 'article' ? 'article' : 'website', manual.type);
      meta('property', 'og:site_name', config.site.name);
      meta('property', 'og:image', image || (config.site.image && toUrl(config, config.site.image)), manual.image);
    }
    if (config.seo.twitter) {
      meta('name', 'twitter:card', image || config.site.image ? 'summary_large_image' : 'summary');
      meta('name', 'twitter:title', page.title, manual.title);
      meta('name', 'twitter:description', page.description, manual.description);
    }
    for (const a of alternates(config, page, pages)) {
      link({ rel: 'alternate', hreflang: a.lang, href: a.url }, l => l.attrs.hreflang === a.lang);
    }
    if (config.feed.enabled) link({ rel: 'alternate', type: 'application/atom+xml', href: `${config.site.base}feed.xml` }, l => l.attrs.type === 'application/atom+xml');
    const hasOwnJsonLd = all('script').some(s => s.attrs.type === 'application/ld+json');
    if (config.seo.jsonLd && !hasOwnJsonLd) add.push(`<script type="application/ld+json" ${MARK}>${json(structuredData(config, page, pages))}</script>`);
  }
  add.push(...extra);

  if (add.length) {
    const head = find(doc, n => n.tag === 'head');
    let at;
    if (head) at = head.end > head.closeStart || source.startsWith('</head', head.closeStart) ? head.closeStart : head.openEnd;
    else {
      const anchor = find(doc, n => n.tag === 'meta' && n.attrs.charset) || htmlEl;
      at = anchor ? anchor.openEnd : /^\s*<!doctype[^>]*>/i.exec(source)?.[0].length || 0;
    }
    edits.push({ start: at, end: at, text: add.join('\n') + '\n' });
  }
  return splice(source, edits);
}

export function robots(config) {
  const lines = [];
  const rules = [...config.robots.rules];
  const general = rules.find(r => [].concat(r.userAgent || '*').includes('*'));
  if (config.robots.aiCrawlers !== 'default') {
    const block = config.robots.aiCrawlers === 'block';
    // A named group replaces the "*" group, so allowed bots must repeat its rules.
    rules.push({ userAgent: AI_CRAWLERS, allow: block ? [] : general?.allow || ['/'], disallow: block ? ['/'] : general?.disallow || [] });
  }
  for (const rule of rules) {
    for (const agent of [].concat(rule.userAgent || '*')) lines.push(`User-agent: ${agent}`);
    for (const p of [].concat(rule.allow || [])) lines.push(`Allow: ${p}`);
    for (const p of [].concat(rule.disallow || [])) lines.push(`Disallow: ${p}`);
    lines.push('');
  }
  if (config.sitemap.enabled) lines.push(`Sitemap: ${config.site.url}/sitemap.xml`);
  return lines.join('\n').replace(/[\r]/g, '').trimEnd() + '\n';
}

/** Pages whose canonical points elsewhere are duplicates, so they are left out. */
export const sitemapPages = pages => pages.filter(p => p.public && p.canonical === p.url);

export function sitemap(config, pages) {
  const entries = sitemapPages(pages).map(page => {
    const alt = alternates(config, page, pages).map(a => `\n    <xhtml:link rel="alternate" hreflang="${xml(a.lang)}" href="${xml(a.url)}"/>`).join('');
    const images = [...new Set(page.images.map(i => i.url))].map(u => `\n    <image:image><image:loc>${xml(u)}</image:loc></image:image>`).join('');
    const mod = page.modified ? `\n    <lastmod>${xml(page.modified)}</lastmod>` : '';
    return `  <url>\n    <loc>${xml(page.url)}</loc>${mod}${alt}${images}\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${entries.join('\n')}\n</urlset>\n`;
}

/** Atom feed of dated pages under feed.include. Returns null when there are none. */
export function feed(config, pages) {
  const iso = d => { const t = new Date(d); return Number.isNaN(+t) ? '' : t.toISOString(); };
  const items = pages.filter(p => p.public && iso(p.published) && [].concat(config.feed.include).some(x => p.route.startsWith(x) && p.route !== x))
    .sort((a, b) => Date.parse(b.published) - Date.parse(a.published) || (a.route < b.route ? -1 : 1));
  if (!items.length) return null;
  const updated = items.map(p => iso(p.modified) || iso(p.published)).sort().at(-1);
  const home = absolute(config, '/');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">\n  <title>${xml(config.feed.title || config.site.name)}</title>\n  <id>${xml(home)}</id>\n  <link href="${xml(home)}"/>\n  <link rel="self" href="${xml(config.site.url)}/feed.xml"/>\n  <updated>${updated}</updated>\n  <author><name>${xml(config.organization?.name || config.site.name)}</name></author>\n${items.map(p => `  <entry>\n    <title>${xml(p.title)}</title>\n    <id>${xml(p.url)}</id>\n    <link href="${xml(p.url)}"/>\n    <published>${iso(p.published)}</published>\n    <updated>${iso(p.modified) || iso(p.published)}</updated>\n    <summary>${xml(p.description)}</summary>\n  </entry>`).join('\n')}\n</feed>\n`;
}
