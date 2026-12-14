/**
 * The streets a network is built from: an extract of the map around a city,
 * as nodes and ways with the tags the map gives them.
 *
 * Where an extract comes from is behind {@link StreetExtractSource}. Until
 * the map Source keeps snapshots (S1.3-03) it is a file in the OpenStreetMap
 * JSON format — the `elements` of nodes, ways and relations that the map's
 * own interfaces answer with — which is how the streets of the fixed town are
 * drawn, and how a command can hand over the streets of a real city.
 */
import type { City } from '@promenade/contracts';
import { z } from 'zod';

import type { WayTags } from './walkability.ts';

/** A node of the map: a point with the identifier the map gave it. */
export interface StreetNode {
  readonly id: number;
  readonly latitude: number;
  readonly longitude: number;
}

/** A way of the map: a line through nodes, with what the map says of it. */
export interface StreetWay {
  readonly id: number;
  readonly nodeIds: readonly number[];
  readonly tags: WayTags;
}

export interface StreetExtract {
  readonly nodes: readonly StreetNode[];
  readonly ways: readonly StreetWay[];
}

/** Where the build of a network gets the streets of a city. */
export interface StreetExtractSource {
  /**
   * The streets around a city: every way that can matter to a walk inside its
   * boundary widened by the margin of its graph, with the nodes of those ways.
   * It may hold more — a whole country — and what lies outside is cut away by
   * the build. The order of what it holds does not matter.
   */
  streetsOf(city: City): Promise<StreetExtract>;
  /**
   * What the streets of the city are read from, as text that changes whenever
   * they may: the snapshot of the extract the city records, or the hash of a
   * file's content (S1.3-07). The key of a network names it.
   */
  identityOf(city: City): Promise<string>;
}
export const STREET_EXTRACT_SOURCE = Symbol('StreetExtractSource');

/** How many problems the message of an error spells out; the error itself keeps them all. */
const PROBLEMS_SPELLED_OUT = 20;

/** An extract does not hold what the format asks. */
export class StreetExtractError extends Error {
  constructor(
    /** What was read: the path of a file, or another name of the extract. */
    readonly origin: string,
    /** One line per problem. */
    readonly problems: readonly string[],
  ) {
    const shown = problems.slice(0, PROBLEMS_SPELLED_OUT).map((problem) => `  - ${problem}`);
    const more = problems.length - shown.length;
    super(
      `The street extract ${origin} cannot be read:\n${(more > 0 ? [...shown, `  … and ${more} more`] : shown).join('\n')}`,
    );
    this.name = 'StreetExtractError';
  }
}

// An identifier of the map is a whole number that a JavaScript number holds exactly.
const idSchema = z.int().min(1);

const nodeSchema = z.object({
  id: idSchema,
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

const waySchema = z.object({
  id: idSchema,
  nodes: z.array(idSchema),
  tags: z.record(z.string(), z.string()).optional(),
});

const documentSchema = z.object({
  elements: z.array(z.object({ type: z.string() }).loose()),
});

function issuesOf(element: string, error: z.ZodError): string[] {
  return error.issues.map(
    (issue) =>
      `${element}${issue.path.length === 0 ? '' : `, ${issue.path.join('.')}`}: ${issue.message}`,
  );
}

/**
 * The streets in a document of the OpenStreetMap JSON format, already parsed
 * as JSON. Nodes and ways are read; relations, and everything a node or a way
 * says that the build does not need — its tags for a node, its author, its
 * date — are left where they are.
 *
 * Throws a {@link StreetExtractError} with every problem found: an element
 * that is not shaped as the format says, and a node that is there twice —
 * which of the two would be taken must not depend on their order.
 */
export function streetExtractOf(content: unknown, origin: string): StreetExtract {
  const document = documentSchema.safeParse(content);
  if (!document.success) throw new StreetExtractError(origin, issuesOf('document', document.error));

  const problems: string[] = [];
  const nodes: StreetNode[] = [];
  const ways: StreetWay[] = [];
  const seen = new Set<number>();

  document.data.elements.forEach((element, index) => {
    if (element.type === 'node') {
      const node = nodeSchema.safeParse(element);
      if (!node.success) {
        problems.push(...issuesOf(`element ${index} (node)`, node.error));
      } else if (seen.has(node.data.id)) {
        problems.push(`element ${index} (node): node ${node.data.id} is there twice`);
      } else {
        seen.add(node.data.id);
        nodes.push({ id: node.data.id, latitude: node.data.lat, longitude: node.data.lon });
      }
    } else if (element.type === 'way') {
      const way = waySchema.safeParse(element);
      if (!way.success) {
        problems.push(...issuesOf(`element ${index} (way)`, way.error));
      } else {
        ways.push({ id: way.data.id, nodeIds: way.data.nodes, tags: way.data.tags ?? {} });
      }
    }
  });

  if (problems.length > 0) throw new StreetExtractError(origin, problems);
  return { nodes, ways };
}
