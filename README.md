# AgentReady

Build-time SEO, GEO and agent readiness for ordinary websites. You write HTML; it adds the machine-readable parts. No server, no API key, one build-time dependency (the `acorn` parser).

It cannot promise rankings or AI citations. It makes your content easier to find and read.

## Quick start

```sh
npm install --save-dev @builds-stream/agentready
npx agentready init
npx agentready build ./dist     # your site's final HTML folder
npx agentready check ./dist
npx agentready audit ./dist
```

> Install it first. The unscoped `agentready` on npm is a different package, so `npx agentready` without a local install runs someone else's code.

### Vite

```js
import { defineConfig } from 'vite';
import agentReady from '@builds-stream/agentready';

export default defineConfig({
  plugins: [agentReady({ site: 'https://example.com', security: { contact: 'security@example.com' } })],
});
```

With no options, `agentReady()` reads `agentready.config.js`.

Rollup: `import agentReady from '@builds-stream/agentready/rollup'`. Webpack: `import AgentReadyPlugin from '@builds-stream/agentready/webpack'`, then `new AgentReadyPlugin(options)`. Anything else (Hugo, Astro, Eleventy, Next static export): run the CLI after your build.

## Compatibility

AgentReady works with any build that outputs HTML files. It reads the finished HTML, not your source, so it does not depend on your compiler.

| Setup | How to use it | Tested |
|---|---|---|
| Vite | built-in plugin | Vite 7 |
| Rollup | built-in plugin (HTML must already be in the output folder) | Rollup 4 |
| Webpack | built-in plugin | webpack 5 |
| Plain HTML | command line | yes |
| Anything else (Hugo, esbuild, Parcel, Astro, Eleventy and so on) | command line after your build | not tested |

- Needs Node. Tested on Node 22; `package.json` declares 18 or later, which is untested.
- Pages rendered in the browser or on a server at request time are not covered unless you pre-render them to HTML.

## What you get

| File | Contents |
|---|---|
| Your HTML | Missing description, canonical, Open Graph, Twitter, hreflang and JSON-LD tags |
| `robots.txt`, `sitemap.xml` | Crawl rules; pages, images, languages |
| `feed.xml` | Atom feed of dated pages (`feed: true`) |
| `llms.txt`, `llms-full.txt` | Page index and readable Markdown ([proposal](https://llmstxt.org)) |
| `entities.json` | Organisation, products, links between pages |
| `agent-manifest.json` | Navigation, headings, forms, buttons |
| `workflows.md` | Workflows you describe |
| `agentready-webmcp.js` | Optional browser tools (`agents: { webmcp: true }`) |
| `.well-known/security.txt` | RFC 9116 |

`entities.json` and `agent-manifest.json` are this project's own formats, not web standards.

## Config

```js
export default {
  site: { url: 'https://example.com', name: 'Example', description: 'Example website', language: 'en', image: '/share.png' },
  pages: {
    '/pricing': { title: 'Pricing', description: 'Explore our pricing', type: 'article', keywords: ['pricing'] },
  },
  organization: { name: 'Example Ltd', logo: '/logo.png', sameAs: [] },
  products: [{ name: 'Widget', page: '/pricing', description: 'A widget' }],
  security: { contact: ['security@example.com'], policy: 'https://example.com/security' },
};
```

| Option | Default | What it does |
|---|---|---|
| `seo`, `geo`, `agents`, `security`, `accessibility`, `sitemap`, `llms`, `robots` | on | `false` turns a module off |
| `feed` | off | `{ include: ['/blog/'], title }` |
| `pages` | `{}` | Per page: `title`, `description`, `type`, `keywords`, `image`, `canonical`, `noindex`, `published`, `modified`, `section`, `capabilities`, `faq` |
| `robots.rules` | allow all | `[{ userAgent, allow, disallow }]` |
| `robots.aiCrawlers` | `default` | `allow` or `block` adds a group for common AI crawlers |
| `llms.sections` | `{}` | `{ 'API reference': '/api/' }` |
| `i18n` | off | `{ default: 'en', locales: { en: '/', fr: '/fr/' } }` |
| `agents.workflows` | `[]` | `[{ name, description, steps }]` |
| `security` | | `contact` (needed for the file), `expires`, `policy`, `encryption`, `acknowledgments`, `hiring`, `languages`, `legacyRoot` |
| `accessibility.autofix` | `false` | Adds only a missing `lang` (from `site.language`) and `<title>` (from `<h1>`) |
| `exclude` | `[]` | Paths to leave out, e.g. `['/drafts/*']` |
| `cleanUrls` | `false` | Use `/about` instead of `/about.html` if your host does |
| `inject` | `true` | `false` leaves HTML untouched |
| `overwrite` | `false` | Allow replacing files you wrote yourself |
| `removeComments` | on, keeps licences | Delete comments from the output (below) |

## Removing comments

This is on by default and keeps licence notices.

```js
removeComments: true     // delete everything, licence notices too
removeComments: false    // leave comments alone
```

This deletes comments from HTML (including inline scripts and styles), JavaScript, CSS and SVG files in the output folder. Source files are not touched.

- `true` also removes licence notices, which some third-party licences require you to keep.
- Short HTML markers that React, Vue and Svelte need at runtime are kept.
- Files that cannot be parsed, or that have an `integrity` hash, are left unchanged with a warning.
- Source maps are not deleted and can contain your comments. Turn them off in your build.
- It is not a secret scanner. Replace any password or key that was ever published.

## Rules it follows

- **Your values win.** Config beats HTML, HTML beats guesses. Existing tags change only when config sets a value.
- **Your files are safe.** A hand-written `robots.txt` (or similar) is kept, with a warning. `.agentready.json` in the output records which files are ours.
- **HTML is edited in place** in the folder you point it at, so point it at build output, not source. Try `--dry-run` first.
- **Privacy.** `noindex`, excluded and disallowed pages are left out of generated files. Input values, `hidden` content, sign-in forms and `data-agentready="ignore"` elements are not described. This is not access control: protect private pages on the server.
- **FAQ data** comes from `pages[].faq` or `<details data-faq>`, never guessed.
- **Stable output.** The default `security.txt` expiry is the first of the current month, next year, so it changes monthly. Rebuild at least yearly.

## Limits

- Client-rendered apps with empty HTML need pre-rendering.
- The audit is a set of static checks, not a full accessibility review.
- HTTP headers are only recommended. Set them on your server or host.
- WebMCP is experimental and works only in some browsers. The script does nothing elsewhere. A strict Content Security Policy must allow it.
- For a site in a subfolder, copy `robots.txt` and `security.txt` to the domain root.

## Repo layout

```
src/    core (config, HTML parsing, discovery), SEO, GEO, agents, security, audit, adapters
bin/    command line
demo/   example site (npm run demo)
test/   tests (npm test)
```

## Demo

Install the package dependencies, then run:

```sh
npm install
npm run demo
```

The command builds the Fern Street Bakery sample into `demo-dist/` and serves it locally. Open the local URL printed by `serve` (usually `http://localhost:3000`). The generated folder is ignored by Git.

## Contributing

Fork, keep changes small, run `npm test`, open a pull request. Avoid new dependencies.

## Security

Please report vulnerabilities privately through **Security → Report a vulnerability** on GitHub, not a public issue.

## License

[MIT](LICENSE)
