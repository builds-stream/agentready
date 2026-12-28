import { find, findAll, textOf, squash } from './html.js';
import { HEADER_ADVICE } from './security.js';

function accessibility(page) {
  const out = [];
  const { doc } = page;
  const warn = message => out.push(message);
  if (!find(doc, n => n.tag === 'html')?.attrs.lang) warn('missing document language (<html lang>)');
  if (!page.hasTitle) warn('missing page title');
  const images = findAll(doc, n => n.tag === 'img' && !('alt' in n.attrs));
  if (images.length) warn(`${images.length} image(s) missing alt`);
  const unnamed = kind => page.controls.filter(c => c.kind === kind && !c.name).length;
  if (unnamed('field')) warn(`${unnamed('field')} form field(s) without a label`);
  if (unnamed('button')) warn(`${unnamed('button')} button(s) without an accessible name`);
  const links = findAll(doc, n => n.tag === 'a' && 'href' in n.attrs && !squash(textOf(n)) && !n.attrs['aria-label'] && !n.attrs.title);
  if (links.length) warn(`${links.length} link(s) without an accessible name`);
  const clickable = findAll(doc, n => ['div', 'span'].includes(n.tag) && 'onclick' in n.attrs && !n.attrs.role);
  if (clickable.length) warn(`${clickable.length} clickable <div>/<span>; use <button>`);
  const levels = findAll(doc, n => /^h[1-6]$/.test(n.tag)).map(n => Number(n.tag[1]));
  if (!levels.includes(1)) warn('no <h1>');
  if (levels.filter(l => l === 1).length > 1) warn('more than one <h1>');
  if (levels.some((l, i) => i && l > levels[i - 1] + 1)) warn('heading levels are skipped');
  if (!find(doc, n => n.tag === 'main' || n.attrs?.role === 'main')) warn('no <main> landmark');
  return out;
}

/** Returns [{ section, level: 'ok' | 'warn' | 'info', message, page? }] */
export function audit(config, pages, generated = []) {
  const results = [];
  const add = (section, level, message, page) => results.push({ section, level, message, ...(page && { page }) });
  const open = pages.filter(p => p.public);
  const made = name => generated.includes(name);
  const check = (section, ok, good, bad) => open.filter(p => !ok(p)).length
    ? open.filter(p => !ok(p)).forEach(p => add(section, 'warn', bad, p.route))
    : add(section, 'ok', good);
  const file = (section, name, on) => on && add(section, made(name) ? 'ok' : 'warn', made(name) ? `${name} present` : `${name} missing`);

  if (!open.length) add('SEO', 'warn', 'no public HTML pages found (client-rendered apps need pre-rendering)');
  if (config.seo.enabled) {
    check('SEO', p => p.hasTitle || p.manual.title, 'page titles found', 'missing page title');
    check('SEO', p => find(p.doc, n => n.tag === 'link' && n.attrs.rel === 'canonical'), 'canonical URLs found', 'missing canonical URL');
    const titles = new Map();
    for (const p of open) titles.set(p.title, [...titles.get(p.title) || [], p.route]);
    for (const [title, routes] of titles) if (routes.length > 1) add('SEO', 'warn', `duplicate title "${title}" on ${routes.join(', ')}`);
  }
  file('SEO', 'sitemap.xml', config.sitemap.enabled);
  file('SEO', 'robots.txt', config.robots.enabled);
  if (config.geo.enabled) {
    file('GEO', 'llms.txt', config.llms.enabled);
    check('GEO', p => p.hasDescription, 'every page has a written description', 'no written description (using first paragraph)');
    check('GEO', p => p.markdown.length > 40, 'pages have readable text', 'almost no text in the HTML');
  }
  if (config.agents.enabled) {
    file('Agent Readiness', 'agent-manifest.json', config.agents.manifest);
    check('Agent Readiness', p => find(p.doc, n => n.tag === 'nav') || p.links.length, 'navigation detected', 'no links or <nav>');
    check('Agent Readiness', p => p.controls.every(c => c.name), 'controls have accessible names', 'some controls lack accessible names');
  }
  if (config.security.enabled) {
    if (!config.security.contact.length) add('Security', 'warn', 'security.contact not set, so security.txt is not generated');
    else file('Security', '.well-known/security.txt', true);
    const expires = Date.parse(config.security.expires);
    if (expires < Date.now()) add('Security', 'warn', 'security.expires is in the past');
    else if (expires > Date.now() + 366 * 864e5) add('Security', 'warn', 'security.expires is more than a year away');
    if (config.security.headers) for (const h of HEADER_ADVICE) add('Security', 'info', `recommended header (set on your server): ${h}`);
  }
  if (config.accessibility.enabled) {
    let clean = true;
    for (const p of pages.filter(p => !p.excluded)) {
      for (const message of accessibility(p)) { add('Accessibility', 'warn', message, p.route); clean = false; }
    }
    if (clean) add('Accessibility', 'ok', 'no issues found by automated checks');
  }
  return results;
}

export function report(results) {
  const icon = { ok: '✓', warn: '!', info: 'i' };
  let out = 'AgentReady Audit\n', section = '';
  const order = ['SEO', 'GEO', 'Agent Readiness', 'Security', 'Accessibility'];
  for (const r of [...results].sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section))) {
    if (r.section !== section) out += `\n${section = r.section}\n`;
    out += `${icon[r.level]} ${r.message}${r.page ? ` on ${r.page}` : ''}\n`;
  }
  return out;
}
