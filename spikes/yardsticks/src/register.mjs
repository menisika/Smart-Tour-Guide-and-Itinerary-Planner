// Lets Node run the TypeScript of the workspace that is not erasable-only
// (parameter properties, as in `ApiError`): a sync load hook that compiles
// every `.ts` file with the SWC the API already depends on.
import { createRequire, registerHooks } from 'node:module';

const require = createRequire(new URL('../../../apps/api/package.json', import.meta.url));
const swc = require('@swc/core');

registerHooks({
  load(url, context, nextLoad) {
    if (!url.startsWith('file:') || !url.endsWith('.ts')) return nextLoad(url, context);
    const loaded = nextLoad(url, { ...context, format: 'module' });
    const { code } = swc.transformSync(String(loaded.source), {
      filename: new URL(url).pathname,
      jsc: { target: 'es2023', parser: { syntax: 'typescript', decorators: true } },
      module: { type: 'es6' },
      sourceMaps: false,
    });
    return { format: 'module', source: code, shortCircuit: true };
  },
});
