import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { repositoryRoot } from './repository.ts';

/** Every entry of every `ports:` list of `compose.yaml`, as written. */
function publishedPorts(compose: string): readonly string[] {
  const entries: string[] = [];
  let inPorts = false;
  for (const line of compose.split('\n')) {
    if (/^\s+ports:\s*$/.test(line)) {
      inPorts = true;
      continue;
    }
    const entry = /^\s+- (.+)$/.exec(line);
    if (inPorts && entry?.[1] !== undefined) entries.push(entry[1].trim());
    else inPorts = false;
  }
  return entries;
}

const VARIABLE_PORT = /^127\.0\.0\.1:\$\{(PROMENADE_[A-Z_]+_PORT):-\d+\}:\d+$/;

/**
 * The local environment can run beside another copy of itself — a critic's,
 * a test run's — only if each port it publishes can be moved
 * (`docs/development.md`, "The local environment").
 */
describe('the ports of the local environment', () => {
  const compose = readFileSync(join(repositoryRoot, 'compose.yaml'), 'utf8');
  const guide = readFileSync(join(repositoryRoot, 'docs/development.md'), 'utf8');
  const ports = publishedPorts(compose);

  it('are found in compose.yaml', () => {
    expect(ports.length).toBeGreaterThan(5);
  });

  it.each(ports)('%s is bound to 127.0.0.1 and moved by a variable', (entry) => {
    expect(entry).toMatch(VARIABLE_PORT);
  });

  it.each(ports.map((entry) => VARIABLE_PORT.exec(entry)?.[1] ?? entry))(
    '%s is named in the development guide',
    (variable) => {
      expect(guide).toContain(`\`${variable}\``);
    },
  );
});
