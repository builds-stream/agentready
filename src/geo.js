// llms.txt follows the llmstxt.org proposal: H1, blockquote summary, then H2 link lists.
import { squash } from './html.js';

const line = s => squash(s);
const label = s => line(s).replace(/[[\]]/g, '\\$&');
const item = p => `- [${label(p.title)}](${p.url})${p.description ? `: ${line(p.description)}` : ''}`;

function sections(config, pages) {
  const groups = new Map();
  const custom = Object.entries(config.llms.sections);
  for (const page of pages) {
    const name = page.manual.section
      || custom.find(([, prefix]) => page.route.startsWith(prefix))?.[0]
      || (/^\/(docs?|documentation|guides?|api)(\/|\.|$)/.test(page.route) ? 'Documentation' : /^\/blog(\/|\.|$)/.test(page.route) ? 'Blog' : 'Pages');
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(page);
  }
  return groups;
}

const header = config => `# ${line(config.site.name)}\n${config.site.description ? `\n> ${line(config.site.description)}\n` : ''}`;

export function llms(config, pages) {
  let out = header(config);
  for (const [name, group] of sections(config, pages.filter(p => p.public))) out += `\n## ${name}\n\n${group.map(item).join('\n')}\n`;
  return out;
}

export function llmsFull(config, pages) {
  return header(config) + pages.filter(p => p.public).map(p =>
    `\n---\n\n## ${line(p.title)}\n\nSource: ${p.url}\n${p.description ? `Summary: ${line(p.description)}\n` : ''}\n${p.markdown}\n`).join('');
}

/** Declared entities and how pages link to each other. Nothing is guessed from prose. */
export function entities(config, pages) {
  const open = pages.filter(p => p.public);
  const known = new Set(open.map(p => p.url));
  return {
    site: { name: config.site.name, url: `${config.site.url}/`, description: config.site.description },
    organization: config.organization,
    products: config.products,
    pages: open.map(p => ({ url: p.url, title: p.title, linksTo: p.links.filter(u => known.has(u) && u !== p.url).sort() })),
  };
}
