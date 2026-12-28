export function manifest(config, pages) {
  const open = pages.filter(p => p.public);
  const known = new Set(open.map(p => p.url));
  const own = url => url === config.site.url || url.startsWith(`${config.site.url}/`);
  const nav = new Map();
  // Only list internal links to public pages, so private routes never leak.
  for (const p of open) for (const a of p.navigation) if (known.has(a.url) || !own(a.url)) nav.set(a.url, a.label);
  return {
    schema: 'agentready/manifest@1',
    site: { name: config.site.name, url: `${config.site.url}/`, description: config.site.description },
    navigation: [...nav].map(([url, label]) => ({ label, url })),
    pages: open.map(p => ({
      url: p.url,
      title: p.title,
      description: p.description,
      ...(p.lang && { language: p.lang }),
      headings: p.headings.map(h => h.text),
      capabilities: [...new Set([
        'read',
        ...(p.forms.length ? ['submit-form'] : []),
        ...(p.manual.capabilities || []),
      ])],
      forms: p.forms,
      buttons: [...new Set(p.controls.filter(c => c.kind === 'button' && c.name).map(c => c.name))],
    })),
    ...(config.agents.workflows.length && { workflows: config.agents.workflows }),
  };
}

export function workflows(config) {
  if (!config.agents.workflows.length) return null;
  return `# ${config.site.name}: workflows\n` + config.agents.workflows.map(w =>
    `\n## ${w.name}\n${w.description ? `\n${w.description}\n` : ''}\n${(w.steps || []).map((s, i) => `${i + 1}. ${s}`).join('\n')}\n`).join('');
}
