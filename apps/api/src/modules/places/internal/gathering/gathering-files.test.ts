import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { GatheringFileError } from './gathering-file.ts';
import { gatheringFiles } from './gathering-files.ts';
import { townDecisionsFile, townGatheringFile } from './testing/town-sources.ts';

describe('the files of a gathering', () => {
  it("read the fixed town's country with the schemes it names, and its Curator's decisions", async () => {
    const read = await gatheringFiles.read(townGatheringFile);
    expect(read.transliteration.map((scheme) => scheme.from)).toEqual([read.file.languages[0]]);
    expect(read.file.names.rank[0]).toBe(read.file.extract.sourceId);
    const decisions = await gatheringFiles.readDecisions(townDecisionsFile);
    expect(decisions.decisions.length).toBeGreaterThan(0);
  });

  it('name every problem of a file that is not as its format says', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'promenade-gathering-'));
    const path = join(dir, 'gathering.json');
    await writeFile(path, JSON.stringify({ regionId: 'a', languages: [] }));
    await expect(gatheringFiles.read(path)).rejects.toThrow(GatheringFileError);
    await expect(gatheringFiles.read(path)).rejects.toThrow('languages');

    await writeFile(path, 'not JSON');
    await expect(gatheringFiles.read(path)).rejects.toThrow(GatheringFileError);

    const decisions = join(dir, 'decisions.json');
    await writeFile(
      decisions,
      JSON.stringify({
        decisions: [{ place: { sourceId: 'map', recordId: 'n/1' }, set: { colour: 'red' } }],
      }),
    );
    // `colour` is no attribute of a Place that a change record speaks of.
    await expect(gatheringFiles.readDecisions(decisions)).rejects.toThrow(GatheringFileError);
    await expect(gatheringFiles.readDecisions(decisions)).rejects.toThrow('decisions.0.set');
  });
});
