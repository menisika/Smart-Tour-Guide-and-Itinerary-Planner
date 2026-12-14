import { Inject, Injectable } from '@nestjs/common';
import {
  attributeChangeOf,
  type AttributeValue,
  type ChangeRecord,
  type PlaceHistory,
  type PlaceName,
  type ProposedChange,
} from '@promenade/contracts';

import { UnitOfWork } from '../../../../platform/database/index.ts';
import type { CuratorRef, PlaceChangesApi } from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import { issuedKeyOf } from '../base/place-key.ts';
import { decideName } from '../names/place-names.ts';
import type { NameValue } from './attributes.ts';
import { ChangeRecords } from './change-records.ts';
import { SqlChangeStore } from './sql-change-store.ts';

/**
 * The change records of the base, behind `PlaceChangesApi` (S1.3-04): each
 * call in a unit of work of its own, through the one engine every writer of
 * a Place uses (`change-records.ts`).
 */
@Injectable()
export class PlaceChangesService implements PlaceChangesApi {
  constructor(
    @Inject(UnitOfWork) private readonly unitOfWork: UnitOfWork,
    @Inject(PlacesBase) private readonly base: PlacesBase,
  ) {}

  private within<Result>(
    work: (records: ChangeRecords, store: SqlChangeStore) => Promise<Result>,
  ): Promise<Result> {
    return this.unitOfWork.run((tx) => {
      const store = new SqlChangeStore(tx, this.base);
      return work(new ChangeRecords(store), store);
    });
  }

  async history(placeId: string): Promise<PlaceHistory | null> {
    if ((await this.base.findPlace(placeId)) === null) return null;
    return this.within(async (records) => ({
      placeId,
      records: [...(await records.history(placeId))],
    }));
  }

  proposedChanges(query: { readonly placeId?: string } = {}): Promise<readonly ProposedChange[]> {
    return this.within(async (records, store) => {
      const placeIds =
        query.placeId === undefined
          ? await store.placesWithProposals()
          : issuedKeyOf(query.placeId) === null
            ? []
            : [query.placeId];
      const answer: ProposedChange[] = [];
      for (const placeId of placeIds) {
        for (const record of await records.proposed(placeId)) {
          const attribute = attributeChangeOf(record.subject)?.attribute;
          const current =
            attribute === undefined
              ? null
              : ((await store.holding(placeId, attribute))?.value ?? null);
          answer.push({ record, current });
        }
      }
      return answer.sort((a, b) => Number(a.record.recordId) - Number(b.record.recordId));
    });
  }

  recordCuratorEdit(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    curator: CuratorRef,
  ): Promise<ChangeRecord> {
    return this.within((records) => records.edit(placeId, attribute, value, curator));
  }

  acceptProposedChange(recordId: string, curator: CuratorRef): Promise<ChangeRecord> {
    return this.within((records) => records.accept(recordId, curator));
  }

  rejectProposedChange(recordId: string, curator: CuratorRef): Promise<ChangeRecord> {
    return this.within((records) => records.reject(recordId, curator));
  }

  editAndAcceptProposedChange(
    recordId: string,
    value: AttributeValue,
    curator: CuratorRef,
  ): Promise<ChangeRecord> {
    return this.within((records) => records.editAndAccept(recordId, value, curator));
  }

  undoChange(recordId: string, curator: CuratorRef): Promise<ChangeRecord> {
    return this.within((records) => records.undo(recordId, curator));
  }

  async namesOfPlace(placeId: string): Promise<readonly PlaceName[] | null> {
    return (await this.base.findPlace(placeId))?.names ?? null;
  }

  proposeGeneratedName(
    placeId: string,
    locale: string,
    name: string,
    dossierVersion: string | null,
  ): Promise<'applied' | 'kept'> {
    const generated: NameValue = { name, origin: 'generated', local: false };
    return this.within(async (records) => {
      const outcome = await records.offer(
        placeId,
        `name:${locale}`,
        { ...generated },
        { kind: 'preparation' },
        { kind: 'preparation', dossierVersion },
        {
          place: { protected: false, openedArea: false },
          decide: (situation) =>
            decideName(
              {
                value: situation.holding.value as unknown as NameValue | null,
                attributed: situation.holding.setBy !== null,
              },
              generated,
              false,
            ),
        },
      );
      return outcome === 'applied' ? 'applied' : 'kept';
    });
  }

  resolvePlaceId(placeId: string): Promise<string | null> {
    return this.base.resolvePlaceId(placeId);
  }
}
