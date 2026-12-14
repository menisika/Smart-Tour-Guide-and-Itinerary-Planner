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
 * The local environment can run beside another copy of itself — a worker's,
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

/** A service of `compose.yaml`, read as far as its image goes. */
interface ComposeService {
  readonly name: string;
  /** The image it names, or the one it takes from the block it merges. */
  readonly image: string | undefined;
  /** It has a `build:` of its own. */
  readonly builds: boolean;
  /** It says `pull_policy: never`: it runs an image built on this machine. */
  readonly neverPulls: boolean;
}

/** The value of the first `key:` line among `lines` at exactly `indent` spaces. */
function valueAt(lines: readonly string[], indent: number, key: string): string | undefined {
  const pattern = new RegExp(`^ {${indent}}${key}:\\s*(.*?)\\s*$`);
  for (const line of lines) {
    const match = pattern.exec(line);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

/**
 * The services of `compose.yaml` and the blocks they merge (`<<: *anchor`),
 * read line by line: the file keeps each service at two spaces under
 * `services:` and each shared block at the top level.
 */
function composeServices(compose: string): readonly ComposeService[] {
  const anchors = new Map<string, readonly string[]>();
  const services = new Map<string, string[]>();
  let current: string[] | undefined;
  let inServices = false;
  for (const line of compose.split('\n')) {
    const topLevel = /^([a-z][\w-]*):\s*(?:&([\w-]+))?\s*$/.exec(line);
    if (topLevel?.[1] !== undefined) {
      inServices = topLevel[1] === 'services';
      current = [];
      if (topLevel[2] !== undefined) anchors.set(topLevel[2], current);
      continue;
    }
    const service = inServices ? /^ {2}([a-z][\w-]*):\s*$/.exec(line) : null;
    if (service?.[1] !== undefined) {
      current = [];
      services.set(service[1], current);
      continue;
    }
    current?.push(line);
  }
  return [...services].map(([name, lines]) => {
    const merged = valueAt(lines, 4, '<<')?.replace(/^\*/, '');
    const mergedLines = merged === undefined ? [] : (anchors.get(merged) ?? []);
    return {
      name,
      image: valueAt(lines, 4, 'image') ?? valueAt(mergedLines, 2, 'image'),
      builds: valueAt(lines, 4, 'build') !== undefined,
      neverPulls: valueAt(lines, 4, 'pull_policy') === 'never',
    };
  });
}

/** An image the environment builds: its project's name, a dash, a name, `:local`. */
const PROJECT_IMAGE = /^\$\{COMPOSE_PROJECT_NAME\}-[a-z0-9]+(?:-[a-z0-9]+)*:local$/;

/**
 * A second copy of the environment — a worker's, a worktree's, the journal
 * suite's under another project — builds images too. Named alike, its build
 * would take the owner's tag, and the owner's next `up` without `--build`
 * would run it (`docs/development.md`, "The local environment").
 */
describe('the images of the local environment', () => {
  const compose = readFileSync(join(repositoryRoot, 'compose.yaml'), 'utf8');
  const guide = readFileSync(join(repositoryRoot, 'docs/development.md'), 'utf8');
  const services = composeServices(compose);
  const built = services.filter((service) => service.builds);
  const project = /^name:\s*([a-z0-9][\w-]*)\s*$/m.exec(compose)?.[1];

  it('are found in compose.yaml', () => {
    expect(services.map((service) => service.name)).toEqual(
      expect.arrayContaining(['postgres', 'firebase-auth', 'migrate', 'api', 'worker', 'job']),
    );
    expect(built.length).toBeGreaterThan(1);
    expect(project).toBeDefined();
  });

  it.each(built.map((service) => [service.name, service.image]))(
    'the image %s builds, %s, is named after the Compose project',
    (_name, image) => {
      expect(image).toMatch(PROJECT_IMAGE);
    },
  );

  it.each(
    services
      .filter((service) => service.neverPulls)
      .map((service) => [service.name, service.image]),
  )('%s runs %s, an image a service of the environment builds', (_name, image) => {
    expect(built.map((service) => service.image)).toContain(image);
  });

  it.each(built.map((service) => service.image ?? service.name))(
    '%s is named in the development guide as the default project calls it',
    (image) => {
      expect(guide).toContain(`\`${image.replace('${COMPOSE_PROJECT_NAME}', project ?? '')}\``);
    },
  );
});
