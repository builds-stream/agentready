import { resolve, dirname } from 'node:path';
import { build } from './build.js';
import { normalize, loadConfig } from './config.js';

/** Rollup plugin. HTML must already be in the output folder when the bundle is written. */
export default function agentReady(options) {
  return {
    name: 'agentready',
    writeBundle: {
      sequential: true,
      order: 'post',
      async handler(output) {
        const dir = resolve(output.dir || dirname(output.file));
        const result = await build(normalize(options ?? await loadConfig()), dir);
        for (const warning of result.warnings) this.warn(warning);
      },
    },
  };
}
