import { buttonSpecimens } from './buttons';
import { inputSpecimens } from './inputs';
import list from './list.generated.json';
import { listSpecimens } from './lists';
import { markerSpecimens } from './markers';
import { materialsSpecimens } from './materials';
import { navigationSpecimens } from './navigation';
import { partySpecimens } from './party';
import { playerSpecimens } from './player';
import { progressSpecimens } from './progress';
import { sheetSpecimens } from './sheets';
import type { Specimen } from './specimen';
import { stateSpecimens } from './states';
import { webSpecimens } from './web';

/** A component as the design system's page names it. */
export interface ListedSpecimen {
  readonly id: string;
  readonly group: string;
  readonly title: string;
  readonly note: string;
  readonly height: number;
  /** A component of a web page: drawn once, at this width. */
  readonly wide?: number;
  /** A whole screen. */
  readonly device?: boolean;
  readonly variants: readonly { readonly id: string; readonly label: string }[];
}

/** Every component of design/system, in its order. */
export const listed: readonly ListedSpecimen[] = list;

/** The counterpart in code of each of them, by `id`. */
export const specimens: readonly Specimen[] = [
  ...materialsSpecimens,
  ...buttonSpecimens,
  ...inputSpecimens,
  ...sheetSpecimens,
  ...listSpecimens,
  ...playerSpecimens,
  ...progressSpecimens,
  ...markerSpecimens,
  ...stateSpecimens,
  ...navigationSpecimens,
  ...webSpecimens,
  ...partySpecimens,
];

export const specimenById: ReadonlyMap<string, Specimen> = new Map(
  specimens.map((specimen) => [specimen.id, specimen]),
);
