import { consoleChanges, consoleGate, consoleHours, consoleMap } from './changes.tsx';
import { consoleFacts, consoleForm, consoleStory } from './facts.tsx';
import { consoleAudio, consoleFigures, consoleRun } from './figures.tsx';
import list from './list.generated.json';
import { consolePanes, consoleTable } from './lists.tsx';
import { consoleControls, consoleMarks, consoleShell } from './shell.tsx';
import type { Specimen } from './specimen.ts';

/** A component as the design system's page names it. */
export interface ListedSpecimen {
  readonly id: string;
  readonly group: string;
  readonly title: string;
  readonly note: string;
  readonly height: number;
  /** The width the component is drawn at: the width of a desk. */
  readonly wide?: number;
}

/** Every component of the console in design/system, in its order. */
export const listed: readonly ListedSpecimen[] = list;

/** The counterpart in code of each of them, by `id`. */
export const specimens: readonly Specimen[] = [
  consoleShell,
  consoleControls,
  consoleMarks,
  consoleTable,
  consolePanes,
  consoleFacts,
  consoleStory,
  consoleForm,
  consoleFigures,
  consoleAudio,
  consoleRun,
  consoleChanges,
  consoleMap,
  consoleGate,
  consoleHours,
];

export const specimenById: ReadonlyMap<string, Specimen> = new Map(
  specimens.map((specimen) => [specimen.id, specimen]),
);
