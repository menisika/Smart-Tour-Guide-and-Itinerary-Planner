import { Controller, Inject } from '@nestjs/common';
import {
  type AuditAction,
  type ConsoleChangeAnswer,
  consoleEditsEndpoint,
  consoleHistoryEndpoint,
  type ConsoleHistory,
  consoleHoursEndpoint,
  type ConsoleHours,
  consoleMergeEndpoint,
  consoleMoveEndpoint,
  type ConsoleMoveAnswer,
  type ConsolePlace,
  consolePlaceEndpoint,
  consolePlacesEndpoint,
  type ConsolePlaces,
  consoleSplitEndpoint,
  type ConsoleSplitAnswer,
  consoleUndoEndpoint,
  type CuratorEdit,
} from '@promenade/contracts';

import {
  ApiError,
  Caller,
  Contract,
  Input,
  type InputOf,
  type RequestCaller,
} from '../../../../platform/http/index.ts';
import { KNOWLEDGE_API, type KnowledgeApi } from '../../../knowledge/index.ts';
import { CURATOR_API, type CuratorApi, type PlaceReferrers } from '../../../places/index.ts';
import { ROUTE_PLACE_REFERENCES } from '../../../planning/index.ts';
import { changesOfRecords } from '../../console.api.ts';
import { answered, ConsoleActions } from '../console-actions.ts';

/**
 * The action an edit is written to the audit log as: hiding, a Venue's
 * selection and a Key Place each have their own when they are the whole
 * save; anything else is an edit of the Place.
 */
export function actionOfEdits(edits: readonly CuratorEdit[]): AuditAction {
  const [only] = edits;
  if (edits.length !== 1 || only === undefined) return 'place.edit';
  switch (only.attribute) {
    case 'hidden':
      return only.value ? 'place.hide' : 'place.unhide';
    case 'curatorSelected':
      return only.value ? 'place.venue-select' : 'place.venue-deselect';
    case 'keyPlace':
      return only.value ? 'place.key-add' : 'place.key-remove';
    default:
      return 'place.edit';
  }
}

/**
 * The Curator's work on Places in the console (`CUR-5`, `CUR-6`, `CUR-12`,
 * `PLC-1`, `PLC-11`, `PLC-12`): reading a city's Places, a Place, its history
 * and its hours; and the operations, each one unit of work with its entry of
 * the audit log (`ConsoleActions`).
 */
@Controller()
export class ConsolePlacesController {
  constructor(
    @Inject(CURATOR_API) private readonly curator: CuratorApi,
    @Inject(ROUTE_PLACE_REFERENCES) private readonly referrers: PlaceReferrers,
    @Inject(KNOWLEDGE_API) private readonly knowledge: KnowledgeApi,
    @Inject(ConsoleActions) private readonly actions: ConsoleActions,
  ) {}

  @Contract(consolePlacesEndpoint)
  async places(@Input() input: InputOf<typeof consolePlacesEndpoint>): Promise<ConsolePlaces> {
    const found = await this.curator.places(input.params.cityId, input.query);
    if (found === null) {
      throw new ApiError('console.city-unknown', `No city "${input.params.cityId}".`);
    }
    return found;
  }

  @Contract(consolePlaceEndpoint)
  place(@Input() input: InputOf<typeof consolePlaceEndpoint>): Promise<ConsolePlace> {
    return this.read(input.params.placeId);
  }

  @Contract(consoleHistoryEndpoint)
  async history(@Input() input: InputOf<typeof consoleHistoryEndpoint>): Promise<ConsoleHistory> {
    const found = await this.curator.history(input.params.placeId);
    if (found === null) throw unknownPlace(input.params.placeId);
    return found;
  }

  @Contract(consoleHoursEndpoint)
  async hours(@Input() input: InputOf<typeof consoleHoursEndpoint>): Promise<ConsoleHours> {
    const found = await this.curator.hours(
      input.params.placeId,
      {
        ...(input.query.openingHours === undefined
          ? {}
          : { openingHours: input.query.openingHours }),
        ...(input.query.firstDay === undefined ? {} : { firstDay: input.query.firstDay }),
      },
      new Date(),
    );
    if (found === null) throw unknownPlace(input.params.placeId);
    return found;
  }

  @Contract(consoleEditsEndpoint)
  async edit(
    @Input() input: InputOf<typeof consoleEditsEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleChangeAnswer> {
    const { placeId } = input.params;
    const records = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const written = await this.curator.edit(tx, placeId, input.body.edits, curator);
      return {
        action: actionOfEdits(input.body.edits),
        entity: { type: 'place', id: placeId },
        changes: changesOfRecords(written),
        result: written,
      };
    });
    return { records: [...records], place: await this.read(placeId) };
  }

  @Contract(consoleUndoEndpoint)
  async undo(
    @Input() input: InputOf<typeof consoleUndoEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleChangeAnswer> {
    const { recordId } = input.params;
    const placeId = await this.curator.placeOfRecord(recordId);
    if (placeId === null) {
      throw new ApiError('console.change-unknown', `No change record "${recordId}".`);
    }
    const records = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const written = await this.curator.undo(tx, recordId, curator);
      return {
        action: 'place.undo',
        entity: { type: 'place', id: placeId },
        changes: { ...changesOfRecords(written), undoes: { before: null, after: recordId } },
        result: written,
      };
    });
    return { records: [...records], place: await this.read(placeId) };
  }

  @Contract(consoleMergeEndpoint)
  async merge(
    @Input() input: InputOf<typeof consoleMergeEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleChangeAnswer> {
    const { placeId } = input.params;
    const { mergedPlaceId, take } = input.body;
    const outcome = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const done = await this.curator.merge(
        tx,
        placeId,
        mergedPlaceId,
        take,
        curator,
        this.knowledge,
      );
      return {
        action: 'place.merge',
        entity: { type: 'place', id: placeId },
        changes: {
          ...changesOfRecords(done.records.filter((record) => record.placeId === placeId)),
          merged: { before: null, after: mergedPlaceId },
        },
        result: done,
      };
    });
    return { records: [...outcome.records], place: await this.read(placeId) };
  }

  @Contract(consoleSplitEndpoint)
  async split(
    @Input() input: InputOf<typeof consoleSplitEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleSplitAnswer> {
    const { placeId } = input.params;
    const outcome = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const done = await this.curator.split(
        tx,
        placeId,
        input.body.links,
        input.body.dossier === 'moves',
        curator,
        this.knowledge,
      );
      return {
        action: 'place.split',
        entity: { type: 'place', id: placeId },
        changes: {
          splitOff: { before: null, after: done.splitPlaceId },
          restored: { before: null, after: done.restored },
          links: { before: null, after: input.body.links.map((link) => ({ ...link })) },
        },
        result: done,
      };
    });
    return {
      records: [...outcome.records],
      place: await this.read(placeId),
      split: await this.read(outcome.splitPlaceId),
    };
  }

  @Contract(consoleMoveEndpoint)
  async move(
    @Input() input: InputOf<typeof consoleMoveEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleMoveAnswer> {
    const { placeId } = input.params;
    const { toPlaceId } = input.body;
    const outcome = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const done = await this.curator.move(tx, placeId, toPlaceId, curator, this.knowledge);
      return {
        action: 'place.move',
        entity: { type: 'place', id: placeId },
        changes: {
          ...changesOfRecords(done.records),
          movedTo: { before: null, after: toPlaceId },
          dossierRelinked: { before: false, after: done.dossierRelinked },
        },
        result: done,
      };
    });
    return {
      records: [...outcome.records],
      place: await this.read(placeId),
      dossierRelinked: outcome.dossierRelinked,
    };
  }

  private async read(placeId: string): Promise<ConsolePlace> {
    try {
      const found = await this.curator.place(placeId, this.referrers);
      if (found === null) throw unknownPlace(placeId);
      return found;
    } catch (error) {
      throw answered(error);
    }
  }
}

function unknownPlace(placeId: string): ApiError {
  return new ApiError('console.place-unknown', `No Place "${placeId}".`);
}
