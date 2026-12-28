import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const CONFIG_FILES = ['agentready.config.js', 'agentready.config.mjs', 'agentready.config.json'];
export const defineConfig = config => config;

const SECTIONS = {
  seo: { canonical: true, openGraph: true, twitter: true, jsonLd: true, breadcrumbs: true },
  geo: { entities: true },
  agents: { manifest: true, webmcp: false, workflows: [] },
  security: { contact: [], expires: '', policy: '', acknowledgments: '', encryption: '', hiring: '', languages: ['en'], legacyRoot: false, headers: true },
  accessibility: { autofix: false },
  sitemap: {},
  llms: { full: true, sections: {} },
  robots: { rules: [{ userAgent: '*', allow: ['/'], disallow: [] }], aiCrawlers: 'default' },
  feed: { include: ['/blog/'], title: '' },
};
const OFF_BY_DEFAULT = new Set(['feed']);
const OTHER = ['site', 'pages', 'organization', 'products', 'i18n', 'exclude', 'cleanUrls', 'inject', 'overwrite', 'removeComments'];

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = v => v == null || v === '' ? [] : [].concat(v);

/** Turn user config into one predictable shape. Throws on errors, collects warnings. */
export function normalize(input = {}) {
  if (input.__normalized) return input;
  const errors = [], warnings = [];
  if (!isObject(input)) throw new Error('AgentReady config must be an object.');
  for (const key of Object.keys(input)) {
    if (!OTHER.includes(key) && !(key in SECTIONS)) warnings.push(`Unknown config option "${key}".`);
  }
  const site = typeof input.site === 'string' ? { url: input.site } : { ...input.site };
  try {
    const url = new URL(site.url);
    if (!/^https?:$/.test(url.protocol) || url.search || url.hash) throw new Error();
    site.url = url.href.replace(/\/+$/, '');
    site.base = url.pathname.replace(/\/*$/, '/');
    site.name ||= url.hostname;
    if (url.protocol === 'http:') warnings.push('site.url uses http; use https in production.');
    if (site.base !== '/') warnings.push(`site is under ${site.base}: crawlers only read robots.txt and security.txt at the domain root.`);
  } catch {
    errors.push('"site" must be a full URL such as https://example.com');
  }
  site.description ||= '';

  const config = { __normalized: true, site, warnings };
  for (const [name, defaults] of Object.entries(SECTIONS)) {
    const value = input[name] ?? !OFF_BY_DEFAULT.has(name);
    if (typeof value !== 'boolean' && !isObject(value)) errors.push(`"${name}" must be true, false or an object.`);
    config[name] = { ...defaults, ...(isObject(value) ? value : {}), enabled: isObject(value) ? value.enabled !== false : Boolean(value) };
  }
  config.security.contact = list(config.security.contact).map(c => /^[^:\s]+@[^\s]+$/.test(c) ? `mailto:${c}` : c);
  for (const c of config.security.contact) {
    if (!/^(mailto:|tel:|https:\/\/)/.test(c) || /\s/.test(c)) errors.push(`security.contact "${c}" must be an email, tel: or https:// address.`);
  }
  const { expires } = config.security;
  if (expires && Number.isNaN(Date.parse(expires))) errors.push('security.expires must be a date.');
  for (const key of ['policy', 'acknowledgments', 'encryption', 'hiring']) {
    if (/\s/.test(config.security[key])) errors.push(`security.${key} must be a single URL.`);
  }
  if (!['default', 'allow', 'block'].includes(config.robots.aiCrawlers)) errors.push('robots.aiCrawlers must be "default", "allow" or "block".');

  config.pages = input.pages || {};
  if (!isObject(config.pages)) errors.push('"pages" must be an object keyed by path.');
  for (const key of Object.keys(config.pages)) if (!key.startsWith('/')) errors.push(`pages key "${key}" must start with "/".`);
  config.organization = input.organization || null;
  config.products = list(input.products);
  config.i18n = input.i18n || null;
  if (config.i18n && !isObject(config.i18n.locales)) errors.push('i18n.locales must map a language to a path prefix, e.g. { en: "/", fr: "/fr/" }.');
  config.exclude = list(input.exclude);
  config.cleanUrls = Boolean(input.cleanUrls);
  config.inject = input.inject !== false;
  config.overwrite = Boolean(input.overwrite);
  const comments = input.removeComments ?? { keepLicenses: true };
  if ( typeof comments !== 'boolean' && !isObject(comments)) errors.push('"removeComments" must be true, false or an object.');
  config.removeComments = comments ? { keepLicenses: Boolean(comments.keepLicenses) } : null;

  if (errors.length) throw new Error(`Invalid AgentReady config:\n- ${errors.join('\n- ')}`);
  return config;
}

export async function loadConfig(cwd = process.cwd(), file) {
  const path = file ? resolve(cwd, file) : CONFIG_FILES.map(f => join(cwd, f)).find(existsSync);
  if (!path || !existsSync(path)) throw new Error('No config found. Run "agentready init" or pass --config=<file>.');
  if (path.endsWith('.json')) return JSON.parse(await readFile(path, 'utf8'));
  return (await import(pathToFileURL(path).href)).default;
}
