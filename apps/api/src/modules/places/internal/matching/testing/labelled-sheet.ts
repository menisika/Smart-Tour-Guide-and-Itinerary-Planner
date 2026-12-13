import type { MatchSettings } from '../matcher.ts';
import { decide, type LabelledSet } from './labelled-set.ts';

function cell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/**
 * The labelled set as a sheet for the owner to read and label
 * (`fixtures/matching/labelled-pairs.md`): the doubtful pairs first, each with
 * its evidence, the label proposed and what matching makes of it; then the
 * rest. The owner's answers go into `owner` of the set.
 */
export function labelledSheet(set: LabelledSet, settings: MatchSettings): string {
  const rows = (doubtful: boolean) =>
    set.pairs
      .filter((pair) => pair.doubtful === doubtful)
      .map((pair) => {
        const { score, decision } = decide(pair, set, settings);
        const record =
          pair.record.source === 'wikidata'
            ? `${pair.record.names.join(' / ')} (Wikidata: ${(pair.record.classes ?? []).join(', ') || 'no class'})`
            : `${pair.record.names.join(' / ')} (map: ${pair.record.kind ?? ''})`;
        return `| ${[
          pair.id,
          record,
          `${pair.place.names.join(' / ')} (${pair.place.kind})`,
          String(pair.metres),
          score === null ? '—' : String(score),
          decision,
          pair.label,
          pair.owner ?? (doubtful ? '**?**' : '—'),
          pair.why,
          pair.from,
        ]
          .map(cell)
          .join(' | ')} |`;
      });
  const header = [
    '| Pair | Record | Place | Metres | Score | Matching | Proposed | Owner | Why | From |',
    '| --- | --- | --- | --: | --: | --- | --- | --- | --- | --- |',
  ];
  return [
    '# The labelled set of match decisions — the sheet to label',
    '',
    `Written from \`labelled-pairs.json\` by \`labelled-set.test.ts\`; do not edit it by hand. Matching links a pair at a score of ${String(settings.strictScore)} or more, queues it for a Curator from ${String(settings.doubtfulScore)} (in an area opened to one), and leaves it alone below. A score is per mille: the likeness of the names, times what the distance leaves of it, halved when the item's classes are known and none fits the kind.`,
    '',
    '**To label:** a pair marked **?** in the column "Owner" waits for a label from the owner — "same" when the record and the Place are one thing on the ground, "different" when they are not; the column holds the labels the owner gave. The proposed label is in "Proposed"; "Why" says what it rests on.',
    '',
    '## Doubtful pairs: the owner confirms these',
    '',
    ...header,
    ...rows(true),
    '',
    '## The other pairs',
    '',
    ...header,
    ...rows(false),
    '',
  ].join('\n');
}
