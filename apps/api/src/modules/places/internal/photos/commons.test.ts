import { describe, expect, it } from 'vitest';

import {
  authorOf,
  fileTitleOf,
  filesOfAnswer,
  imageInfoAnswerSchema,
  licenceNameOf,
  licenceUrlOf,
  plainText,
  reusableLicence,
} from './commons.ts';

describe('the licence of a file of Commons (KNW-17; ADR-0011, point 4)', () => {
  it.each([
    [{ License: 'cc-by-sa-4.0', LicenseShortName: 'CC BY-SA 4.0' }, 'cc-by-sa'],
    [{ License: 'cc-by-sa-3.0-pl', LicenseShortName: 'CC BY-SA 3.0 pl' }, 'cc-by-sa'],
    [{ License: 'cc-by-2.0', LicenseShortName: 'CC BY 2.0' }, 'cc-by'],
    [{ License: 'cc0', LicenseShortName: 'CC0' }, 'cc0'],
    [{ License: 'pd', LicenseShortName: 'Public domain' }, 'public-domain'],
    [{ LicenseShortName: 'Public domain' }, 'public-domain'],
    [{ LicenseShortName: 'CC BY-SA 2.5' }, 'cc-by-sa'],
  ] as const)('allows reuse under %j', (metadata, family) => {
    expect(reusableLicence(metadata)).toBe(family);
  });

  it.each([
    [{ License: 'gfdl', LicenseShortName: 'GFDL' }],
    [{ License: 'cc-by-nc-sa-2.0', LicenseShortName: 'CC BY-NC-SA 2.0' }],
    [{ License: 'cc-by-nd-4.0', LicenseShortName: 'CC BY-ND 4.0' }],
    [{ LicenseShortName: 'CC BY-NC 2.0' }],
    [{ License: 'fal', LicenseShortName: 'FAL' }],
    [{ LicenseShortName: 'Fair use' }],
    [{}],
  ] as const)('refuses a file under %j', (metadata) => {
    expect(reusableLicence(metadata)).toBeNull();
  });

  it('shows a licence by the short name Commons gives, else by its family', () => {
    expect(licenceNameOf({ LicenseShortName: 'CC BY-SA 4.0' }, 'cc-by-sa')).toBe('CC BY-SA 4.0');
    expect(licenceNameOf({ License: 'pd' }, 'public-domain')).toBe('Public domain');
  });

  it('keeps the address of a licence only when it is one, and makes it whole', () => {
    expect(licenceUrlOf({ LicenseUrl: '//creativecommons.org/licenses/by-sa/4.0' })).toBe(
      'https://creativecommons.org/licenses/by-sa/4.0',
    );
    expect(licenceUrlOf({ LicenseUrl: 'javascript:alert(1)' })).toBeNull();
    expect(licenceUrlOf({})).toBeNull();
  });
});

describe('the author of a file, as plain text (NFR-19)', () => {
  it('reads the link to a user and the words around it, without tags or entities', () => {
    expect(
      authorOf({
        Artist:
          '<bdi><a href="//commons.wikimedia.org/wiki/User:Jebulon" title="User:Jebulon">Jebulon</a>\n&amp; <span>A.&nbsp;N.&#160;Other</span></bdi>',
      }),
    ).toBe('Jebulon & A. N. Other');
  });

  it('falls back to the credit when no artist is named, and says none when neither is', () => {
    expect(authorOf({ Artist: '  ', Credit: 'Photo by <i>Somebody</i>' })).toBe(
      'Photo by Somebody',
    );
    expect(authorOf({ Artist: '<br/>' })).toBeNull();
  });

  it('says once a name a template wrote twice, one copy per language', () => {
    expect(
      authorOf({
        Artist:
          '<span lang="en">Unknown author</span><span lang="ru" style="display:none">Unknown author</span>',
      }),
    ).toBe('Unknown author');
    expect(authorOf({ Artist: 'Anna Anna' })).toBe('Anna');
  });

  it('cuts a very long credit at a length a line can hold', () => {
    const text = plainText('x'.repeat(400));
    expect(text).toHaveLength(256);
    expect(text?.endsWith('…')).toBe(true);
  });
});

describe('the files of an answer of the Action API of Commons', () => {
  it('names a file as Commons titles it, and maps a title Commons normalised back to the one asked', () => {
    expect(fileTitleOf('stone_bridge.jpg')).toBe('File:Stone bridge.jpg');
    expect(fileTitleOf('File:Town hall.jpg')).toBe('File:Town hall.jpg');

    const answer = imageInfoAnswerSchema.parse({
      query: {
        normalized: [{ from: 'File:a b.jpg', to: 'File:A b.jpg' }],
        pages: [
          {
            title: 'File:A b.jpg',
            imageinfo: [
              {
                thumburl: '//thumb.example.test/a-b/330px.jpg',
                thumbwidth: 330,
                descriptionurl: 'https://commons.example.test/wiki/File:A_b.jpg',
                mime: 'image/jpeg',
                extmetadata: { License: { value: 'cc0' }, Artist: { value: 'Somebody' } },
              },
            ],
          },
          { title: 'File:Gone.jpg', missing: true },
        ],
      },
    });
    const files = filesOfAnswer(answer, ['File:a b.jpg', 'File:Gone.jpg']);

    expect([...files.keys()]).toEqual(['File:a b.jpg']);
    expect(files.get('File:a b.jpg')).toEqual({
      title: 'File:a b.jpg',
      thumbnail: { url: 'https://thumb.example.test/a-b/330px.jpg', width: 330 },
      page: 'https://commons.example.test/wiki/File:A_b.jpg',
      mime: 'image/jpeg',
      metadata: { License: 'cc0', Artist: 'Somebody' },
    });
  });
});
