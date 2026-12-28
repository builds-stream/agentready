#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig, CONFIG_FILES } from '../src/config.js';
import { build, check, inspect } from '../src/build.js';
import { report } from '../src/audit.js';

const USAGE = `Usage: agentready <command> [site-folder] [options]

  init     create a config file
  build    generate resources in the site folder
  check    validate config and generated output
  audit    report SEO, GEO, agent, security and accessibility issues

Options: --config=<file>  --dry-run (build)  --strict (check, audit)  --json (audit)
The site folder defaults to ./dist. build edits it in place and removes comments
unless removeComments is false, so never point it at source files.`;

const TEMPLATE = `export default {
  site: {
    url: 'https://example.com', // your real address
    name: 'Example',
    description: 'What your website is about.',
    language: 'en',
  },
  security: {
    contact: [], // e.g. ['security@example.com']
  },
  pages: {
    // '/pricing.html': { title: 'Pricing', description: 'Explore our pricing' },
  },
};
`;

const args = process.argv.slice(2);
const flags = args.filter(a => a.startsWith('--'));
const [command, folder] = args.filter(a => !a.startsWith('--'));
const has = name => flags.includes(`--${name}`);
const option = name => flags.find(f => f.startsWith(`--${name}=`))?.slice(name.length + 3);

try {
  const known = flags.every(f => /^--(config=.+|dry-run|strict|json|help)$/.test(f));
  if (!known || has('help') || !['init', 'build', 'check', 'audit'].includes(command)) {
    console.log(USAGE);
    process.exitCode = has('help') ? 0 : 1;
  } else if (command === 'init') {
    const found = CONFIG_FILES.find(f => existsSync(f));
    if (found) throw new Error(`${found} already exists.`);
    const pkg = existsSync('package.json') ? JSON.parse(await readFile('package.json', 'utf8')) : {};
    const name = pkg.type === 'module' ? 'agentready.config.js' : 'agentready.config.mjs';
    await writeFile(name, TEMPLATE, { flag: 'wx' });
    console.log(`Created ${name}. Edit it, then run: agentready build <site-folder>`);
  } else {
    const dir = resolve(folder || 'dist');
    const config = await loadConfig(process.cwd(), option('config'));
    if (command === 'build') {
      const r = await build(config, dir, { dryRun: has('dry-run') });
      r.warnings.forEach(w => console.warn(`! ${w}`));
      console.log(`${has('dry-run') ? '[dry run] ' : ''}${r.pages} public pages, ${r.updated} HTML files updated${r.cleaned ? `, comments removed from ${r.cleaned} other files` : ''}\n${r.written.map(f => `  ${f}`).join('\n')}`);
    } else if (command === 'check') {
      const { errors, warnings } = await check(config, dir);
      warnings.forEach(w => console.warn(`! ${w}`));
      errors.forEach(e => console.error(`✗ ${e}`));
      if (!errors.length) console.log('✓ Check passed');
      if (errors.length || has('strict') && warnings.length) process.exitCode = 1;
    } else {
      const { results } = await inspect(config, dir);
      console.log(has('json') ? JSON.stringify(results, null, 2) : report(results));
      if (has('strict') && results.some(r => r.level === 'warn')) process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
