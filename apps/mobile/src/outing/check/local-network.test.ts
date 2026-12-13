import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const APPLICATION = join(import.meta.dirname, '../../..');

describe('the check build reads the local environment over plain HTTP', () => {
  const plugin = require('../../../plugins/with-local-network.cjs') as {
    allowCleartext: (manifest: unknown) => {
      manifest: { application: { $: Record<string, string> }[] };
    };
  };

  it('allows plain HTTP in the application of the Android manifest', () => {
    const manifest = { manifest: { application: [{ $: { 'android:name': '.MainApplication' } }] } };

    expect(plugin.allowCleartext(manifest).manifest.application[0]?.$).toEqual({
      'android:name': '.MainApplication',
      'android:usesCleartextTraffic': 'true',
    });
  });

  it('is one of the plugins of the application', () => {
    const app = JSON.parse(readFileSync(join(APPLICATION, 'app.json'), 'utf8')) as {
      expo: { plugins: unknown[] };
    };
    expect(app.expo.plugins).toContain('./plugins/with-local-network.cjs');
  });
});
