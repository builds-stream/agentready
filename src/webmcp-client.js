// Optional WebMCP tools (experimental browser API). Does nothing where unsupported.
// Read-only apart from open_page, which only navigates to pages listed in the manifest.
const context = document.modelContext ?? navigator.modelContext;

if (context?.registerTool) {
  let cache;
  const load = () => cache ??= fetch(new URL('agent-manifest.json', import.meta.url))
    .then(r => { if (!r.ok) throw new Error(`Manifest: ${r.status}`); return r.json(); })
    .catch(error => { cache = undefined; throw error; });
  const path = url => new URL(url).pathname;
  const findPage = async wanted => (await load()).pages.find(p => p.url === wanted || path(p.url) === wanted);
  const byPath = { type: 'object', properties: { path: { type: 'string', description: 'Page path or URL from list_pages' } }, required: ['path'] };

  const tools = [
    {
      name: 'list_pages',
      description: 'List the public pages of this website with their titles and descriptions.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: async () => (await load()).pages.map(p => ({ path: path(p.url), title: p.title, description: p.description })),
    },
    {
      name: 'get_page',
      description: 'Get the headings, forms and capabilities of one page.',
      inputSchema: byPath,
      annotations: { readOnlyHint: true },
      execute: async ({ path: wanted }) => (await findPage(wanted)) ?? { error: 'Unknown page' },
    },
    {
      name: 'open_page',
      description: 'Navigate this tab to a page on this website.',
      inputSchema: byPath,
      execute: async ({ path: wanted }) => {
        const page = await findPage(wanted);
        if (!page) return { error: 'Unknown page' };
        setTimeout(() => location.assign(path(page.url)), 0);
        return { opening: path(page.url) };
      },
    },
  ];
  for (const tool of tools) {
    try { await context.registerTool(tool); } catch (error) { console.warn('AgentReady WebMCP:', error); }
  }
}
