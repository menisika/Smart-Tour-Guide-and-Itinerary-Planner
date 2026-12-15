/**
 * The robots file of a host (RFC 9309), read as the website Freshness Check
 * obeys it: the group of rules of the client's product token, else the group
 * of `*`; of the rules that match a path, the longest wins, and between an
 * allow and a disallow of the same length, the allow. `*` matches any run of
 * characters and a final `$` the end of the path. A file with no group for
 * the client allows everything.
 */

interface Rule {
  readonly allow: boolean;
  readonly pattern: string;
}

interface Group {
  readonly agents: readonly string[];
  readonly rules: Rule[];
}

/** The groups of a robots file, in order. */
function groupsOf(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (line === '') continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      if (current === null || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      (current.agents as string[]).push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (current === null) continue;
    if (field === 'allow' || field === 'disallow') {
      // An empty disallow allows everything; an empty allow says nothing.
      if (value === '') continue;
      current.rules.push({ allow: field === 'allow', pattern: value });
    }
  }
  return groups;
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const expression = body
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${expression}${anchored ? '$' : ''}`).test(path);
}

/** The product token of a client's name: `Promenade/0.0 (+https://…)` → `promenade`. */
export function productToken(userAgent: string): string {
  return (userAgent.split(/[/\s]/)[0] ?? '').toLowerCase();
}

/** Whether the robots file lets a client of this name read the path (with its query). */
export function robotsAllow(robots: string, userAgent: string, path: string): boolean {
  const groups = groupsOf(robots);
  const token = productToken(userAgent);
  const own = groups.filter((group) => group.agents.some((agent) => agent === token));
  const chosen = own.length > 0 ? own : groups.filter((group) => group.agents.includes('*'));
  const rules = chosen.flatMap((group) => group.rules);
  let best: Rule | null = null;
  for (const rule of rules) {
    if (!matches(rule.pattern, path)) continue;
    if (
      best === null ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)
    ) {
      best = rule;
    }
  }
  return best === null || best.allow;
}
