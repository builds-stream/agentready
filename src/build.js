// Build-tool independent core: read a folder of final HTML, write static resources into it.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, stat, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { normalize } from './config.js';
import { parse } from './html.js';
import { discover } from './discover.js';
import { inject, robots, sitemap, feed, json } from './seo.js';
import { llms, llmsFull, entities } from './geo.js';
import { manifest, workflows } from './agents.js';
import { securityTxt } from './security.js';
import { audit } from './audit.js';
import { loadParser, stripHtml, stripJs, cleanAssets } from './comments.js';

const LEDGER = '.agentready.json'; // remembers our files, so yours are never overwritten
const hash = s => createHash('sha256').update(s).digest('hex');
const read = path => readFile(path, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });

export const OUTPUTS = ['robots.txt', 'sitemap.xml', 'feed.xml', 'llms.txt', 'llms-full.txt', 'entities.json', 'agent-manifest.json', 'workflows.md', 'agentready-webmcp.js', '.well-known/security.txt', 'security.txt'];

async function generate(config, pages) {
  const files = {};
  const pretty = data => JSON.stringify(data, null, 2) + '\n';
  if (config.robots.enabled) files['robots.txt'] = robots(config);
  if (config.sitemap.enabled) files['sitemap.xml'] = sitemap(config, pages);
  if (config.feed.enabled) files['feed.xml'] = feed(config, pages);
  if (config.geo.enabled) {
    if (config.llms.enabled) files['llms.txt'] = llms(config, pages);
    if (config.llms.enabled && config.llms.full) files['llms-full.txt'] = llmsFull(config, pages);
    if (config.geo.entities) files['entities.json'] = pretty(entities(config, pages));
  }
  if (config.agents.enabled) {
    if (config.agents.manifest || config.agents.webmcp) files['agent-manifest.json'] = pretty(manifest(config, pages));
    files['workflows.md'] = workflows(config);
    if (config.agents.webmcp) files['agentready-webmcp.js'] = await readFile(new URL('./webmcp-client.js', import.meta.url), 'utf8');
  }
  if (config.security.enabled) {
    const text = securityTxt(config);
    files['.well-known/security.txt'] = text;
    if (config.security.legacyRoot) files['security.txt'] = text;
  }
  return files;
}

export async function build(input, dir, { dryRun = false } = {}) {
  const config = normalize(input);
  if (!(await stat(dir).catch(() => null))?.isDirectory()) throw new Error(`Output folder not found: ${dir}. Build your site first.`);
  const warnings = [...config.warnings];
  const pages = await discover(dir, config);
  if (config.security.enabled && !config.security.contact.length) warnings.push('security.txt skipped: set security.contact.');

  const scripts = config.agents.enabled && config.agents.webmcp
    ? [`<script type="module" src="${config.site.base}agentready-webmcp.js" data-ar-gen></script>`] : [];
  const acorn = config.removeComments && await loadParser(); // fail before writing anything
  let updated = 0;
  for (const page of pages) {
    let next = config.inject && page.public ? inject(config, page, pages, scripts) : page.source;
    if (acorn) next = stripHtml(next, acorn, config.removeComments, m => warnings.push(`${page.file}: ${m}.`));
    if (next === page.original) continue;
    updated++;
    if (!dryRun) await writeFile(join(dir, page.file), next);
  }

  const cleaned = acorn ? await cleanAssets(dir, acorn, config.removeComments, { skip: OUTPUTS, pages, dryRun, warn: m => warnings.push(m) }) : 0;
  const files = await generate(config, pages);
  if (acorn && files['agentready-webmcp.js']) files['agentready-webmcp.js'] = stripJs(files['agentready-webmcp.js'], acorn);
  const before = JSON.parse(await read(join(dir, LEDGER)) || '{}');
  const ledger = {}, written = [], kept = [];
  for (const name of OUTPUTS) {
    const content = files[name];
    const path = join(dir, name);
    const current = await read(path);
    const ours = current !== null && before[name] === hash(current);
    if (content == null) {
      if (ours && !dryRun) await rm(path); // we made it earlier and it is now switched off
      continue;
    }
    if (current !== null && !ours && current !== content && !config.overwrite) {
      kept.push(name);
      warnings.push(`Kept your existing ${name}. Set overwrite: true to replace it.`);
      continue;
    }
    ledger[name] = hash(content);
    written.push(name);
    if (dryRun) continue;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
  if (!dryRun) await writeFile(join(dir, LEDGER), JSON.stringify(ledger, null, 2) + '\n');
  return { pages: pages.filter(p => p.public).length, updated, cleaned, written, kept, warnings };
}

/** Read-only look at a built folder. */
export async function inspect(input, dir) {
  const config = normalize(input);
  const pages = await discover(dir, config);
  // Audit what is actually on disk, including tags added by a previous build.
  for (const p of pages) p.doc = parse(p.original);
  const present = [];
  for (const name of OUTPUTS) if (await read(join(dir, name)) !== null) present.push(name);
  return { config, pages, present, results: audit(config, pages, present) };
}

/** Validate generated output. Returns { errors, warnings }. */
export async function check(input, dir) {
  const { config, pages, present } = await inspect(input, dir);
  const errors = [], warnings = [...config.warnings];
  const need = (on, name) => on && !present.includes(name) && errors.push(`${name} is missing. Run "agentready build".`);
  need(config.robots.enabled, 'robots.txt');
  need(config.sitemap.enabled, 'sitemap.xml');
  need(config.geo.enabled && config.llms.enabled, 'llms.txt');
  need(config.security.enabled && config.security.contact.length, '.well-known/security.txt');

  const text = async name => present.includes(name) ? read(join(dir, name)) : null;
  const map = await text('sitemap.xml');
  if (map) {
    const known = new Set(pages.map(p => p.url));
    for (const [, loc] of map.matchAll(/<loc>([^<]*)<\/loc>/g)) {
      if (!known.has(loc.replace(/&amp;/g, '&'))) errors.push(`sitemap.xml lists a page that does not exist: ${loc}`);
    }
  }
  const rules = await text('robots.txt');
  if (map && rules && !/^Sitemap:\s*https?:\/\//mi.test(rules)) warnings.push('robots.txt does not point to your sitemap.');
  const sec = await text('.well-known/security.txt');
  if (sec) {
    if (!/^Contact: /m.test(sec)) errors.push('security.txt has no Contact field.');
    const expires = Date.parse(sec.match(/^Expires: (.+)$/m)?.[1]);
    if (!(expires > Date.now())) errors.push('security.txt is expired or has no valid Expires field.');
  }
  for (const name of ['agent-manifest.json', 'entities.json']) {
    const data = await text(name);
    if (data) try { JSON.parse(data); } catch { errors.push(`${name} is not valid JSON.`); }
  }
  for (const p of pages) {
    for (const s of p.original.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      try { JSON.parse(s[1]); } catch { errors.push(`Invalid JSON-LD on ${p.route}`); }
    }
  }
  return { errors, warnings };
}
