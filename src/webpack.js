import { build } from './build.js';
import { normalize, loadConfig } from './config.js';

export default class AgentReadyPlugin {
  constructor(options) { this.options = options; }

  apply(compiler) {
    compiler.hooks.afterEmit.tapPromise('agentready', async compilation => {
      if (compilation.errors.length) return;
      const config = normalize(this.options ?? await loadConfig(compiler.context));
      const result = await build(config, compilation.outputOptions.path);
      const logger = compiler.getInfrastructureLogger('agentready');
      for (const warning of result.warnings) logger.warn(warning);
    });
  }
}
