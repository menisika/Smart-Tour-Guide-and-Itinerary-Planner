import { Controller, Inject } from '@nestjs/common';
import {
  type ConsoleConfirmAnswer,
  consoleConfirmPlaceEndpoint,
  consoleDismissReadingEndpoint,
  consoleEnterHoursEndpoint,
  type ConsoleReadingAnswer,
  consoleWebsitesEndpoint,
  type ConsoleWebsites,
} from '@promenade/contracts';

import {
  ApiError,
  Caller,
  Contract,
  Input,
  type InputOf,
  type RequestCaller,
} from '../../../../platform/http/index.ts';
import { WEBSITES_API, type WebsitesApi } from '../../../places/index.ts';
import { changesOfRecords } from '../../console.api.ts';
import { ConsoleActions } from '../console-actions.ts';

/**
 * What the website Freshness Check found and the Places to check in person,
 * in the Sources tab (S1.3-08; ADR-0031, points 17, 19, 21): the fragments
 * of websites beside the current hours, with "enter hours" and "dismiss",
 * and the list with "confirm". Each answer is one unit of work with its entry
 * of the audit log (`ConsoleActions`).
 */
@Controller()
export class ConsoleWebsitesController {
  constructor(
    @Inject(WEBSITES_API) private readonly websites: WebsitesApi,
    @Inject(ConsoleActions) private readonly actions: ConsoleActions,
  ) {}

  @Contract(consoleWebsitesEndpoint)
  async list(@Input() input: InputOf<typeof consoleWebsitesEndpoint>): Promise<ConsoleWebsites> {
    const found = await this.websites.websites(input.params.cityId);
    if (found === null) {
      throw new ApiError('console.city-unknown', `No city "${input.params.cityId}".`);
    }
    return found;
  }

  @Contract(consoleEnterHoursEndpoint)
  enterHours(
    @Input() input: InputOf<typeof consoleEnterHoursEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleReadingAnswer> {
    const { readingId } = input.params;
    return this.actions.run(caller, input.body.note, async (tx, curator) => {
      const records = await this.websites.enterHours(
        tx,
        readingId,
        input.body.openingHours,
        curator,
      );
      return {
        action: 'website.enter-hours',
        entity: { type: 'website-reading', id: readingId },
        changes: {
          ...changesOfRecords(records),
          state: { before: 'open', after: 'entered' },
        },
        result: { readingId, state: 'entered', records: [...records] },
      };
    });
  }

  @Contract(consoleDismissReadingEndpoint)
  dismiss(
    @Input() input: InputOf<typeof consoleDismissReadingEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleReadingAnswer> {
    const { readingId } = input.params;
    return this.actions.run(caller, input.body.note, async (tx, curator) => {
      await this.websites.dismissReading(tx, readingId, curator);
      return {
        action: 'website.dismiss',
        entity: { type: 'website-reading', id: readingId },
        changes: { state: { before: 'open', after: 'dismissed' } },
        result: { readingId, state: 'dismissed', records: [] },
      };
    });
  }

  @Contract(consoleConfirmPlaceEndpoint)
  confirm(
    @Input() input: InputOf<typeof consoleConfirmPlaceEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleConfirmAnswer> {
    const { placeId } = input.params;
    return this.actions.run(caller, input.body.note, async (tx, curator) => {
      const confirmed = await this.websites.confirmPlace(tx, placeId, curator);
      return {
        action: 'place.confirm',
        entity: { type: 'place', id: placeId },
        changes: Object.fromEntries(
          confirmed.records.map((record) => [
            record.subject.kind === 'confirmed' ? record.subject.attribute : record.recordId,
            {
              before: null,
              after: record.subject.kind === 'confirmed' ? record.subject.value : null,
            },
          ]),
        ),
        result: { place: confirmed.place, records: [...confirmed.records] },
      };
    });
  }
}
