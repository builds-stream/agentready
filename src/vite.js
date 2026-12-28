import { resolve } from 'node:path';
import { build } from './build.js';
import { normalize, loadConfig } from './config.js';

/** Vite plugin. With no options it reads agentready.config.js from the project root. */
export default function agentReady(options) {
  let outDir, root, skip, logger;
  return {
    name: 'agentready',
    apply: 'build',
    enforce: 'post',
    configResolved(vite) {
      root = vite.root;
      outDir = resolve(vite.root, vite.build.outDir);
      skip = Boolean(vite.build.ssr);
      logger = vite.logger;
    },
    closeBundle: {
      sequential: true,
      order: 'post',
      async handler(error) {
        if (error || skip || this.environment && this.environment.name !== 'client') return;
        const config = normalize(options ?? await loadConfig(root));
        const result = await build(config, outDir);
        for (const warning of result.warnings) logger.warn(`[agentready] ${warning}`);
        logger.info(`[agentready] ${result.pages} pages, wrote ${result.written.join(', ')}`);
      },
    },
  };
}
