import { Controller, Inject } from '@nestjs/common';
import { type PlaceKnowledge, placeKnowledgeEndpoint } from '@promenade/contracts';

import { Contract, Input, type InputOf } from '../../../../platform/http/index.ts';
import { PlaceKnowledgeReader } from './place-knowledge.ts';

/** What the guide knows of a Place, over HTTP, to anyone and without a token. */
@Controller()
export class PlaceKnowledgeController {
  constructor(@Inject(PlaceKnowledgeReader) private readonly reader: PlaceKnowledgeReader) {}

  @Contract(placeKnowledgeEndpoint)
  read(@Input() input: InputOf<typeof placeKnowledgeEndpoint>): Promise<PlaceKnowledge> {
    return this.reader.read(input.params.placeId);
  }
}
