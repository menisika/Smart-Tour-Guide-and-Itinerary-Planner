import { Inject, Injectable } from '@nestjs/common';
import type {
  ChangeRecord,
  ConsoleHistory,
  ConsoleHours,
  ConsolePlace,
  ConsolePlaces,
  ConsolePlacesQuery,
  CuratorEdit,
  SourceRecordRef,
} from '@promenade/contracts';

import { Database, type Transaction } from '../../../../platform/database/index.ts';
import {
  type CuratorApi,
  type CuratorOutcome,
  type CuratorRef,
  type DossierRelinker,
  HOURS_API,
  type HoursApi,
  type MoveOutcome,
  type PlaceReferrers,
  type SplitOutcome,
  TERRITORIES_API,
  type TerritoriesApi,
} from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import { ConsoleReads } from './console-reads.ts';
import { CuratorOperations } from './curator-operations.ts';

/** The Curator's work on Places behind `CuratorApi`: the operations and what the console reads. */
@Injectable()
export class CuratorService implements CuratorApi {
  private readonly operations: CuratorOperations;
  private readonly reads: ConsoleReads;

  constructor(
    @Inject(PlacesBase) base: PlacesBase,
    @Inject(Database) database: Database,
    @Inject(HOURS_API) hours: HoursApi,
    @Inject(TERRITORIES_API) territories: TerritoriesApi,
  ) {
    this.operations = new CuratorOperations(base, territories);
    this.reads = new ConsoleReads(base, database, hours, territories);
  }

  edit(
    tx: Transaction,
    placeId: string,
    edits: readonly CuratorEdit[],
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    return this.operations.edit(tx, placeId, edits, curator);
  }

  hide(
    tx: Transaction,
    placeId: string,
    hidden: boolean,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    return this.operations.hide(tx, placeId, hidden, curator);
  }

  selectVenue(
    tx: Transaction,
    placeId: string,
    selected: boolean,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    return this.operations.selectVenue(tx, placeId, selected, curator);
  }

  setKeyPlace(
    tx: Transaction,
    placeId: string,
    key: boolean,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    return this.operations.setKeyPlace(tx, placeId, key, curator);
  }

  merge(
    tx: Transaction,
    placeId: string,
    mergedPlaceId: string,
    take: readonly string[],
    curator: CuratorRef,
    dossiers: DossierRelinker,
  ): Promise<CuratorOutcome> {
    return this.operations.merge(tx, placeId, mergedPlaceId, take, curator, dossiers);
  }

  split(
    tx: Transaction,
    placeId: string,
    links: readonly SourceRecordRef[],
    moveDossier: boolean,
    curator: CuratorRef,
    dossiers: DossierRelinker,
  ): Promise<SplitOutcome> {
    return this.operations.split(tx, placeId, links, moveDossier, curator, dossiers);
  }

  move(
    tx: Transaction,
    placeId: string,
    toPlaceId: string,
    curator: CuratorRef,
    dossiers: DossierRelinker,
  ): Promise<MoveOutcome> {
    return this.operations.move(tx, placeId, toPlaceId, curator, dossiers);
  }

  undo(tx: Transaction, recordId: string, curator: CuratorRef): Promise<readonly ChangeRecord[]> {
    return this.operations.undo(tx, recordId, curator);
  }

  place(placeId: string, referrers: PlaceReferrers): Promise<ConsolePlace | null> {
    return this.reads.place(placeId, referrers);
  }

  places(cityId: string, query: ConsolePlacesQuery): Promise<ConsolePlaces | null> {
    return this.reads.places(cityId, query);
  }

  history(placeId: string): Promise<ConsoleHistory | null> {
    return this.reads.history(placeId);
  }

  hours(
    placeId: string,
    query: { readonly openingHours?: string; readonly firstDay?: string },
    now: Date,
  ): Promise<ConsoleHours | null> {
    return this.reads.hours(placeId, query, now);
  }

  placeOfRecord(recordId: string): Promise<string | null> {
    return this.reads.placeOfRecord(recordId);
  }
}
