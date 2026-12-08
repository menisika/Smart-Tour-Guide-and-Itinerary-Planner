import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type RenderedImage, Resvg } from '@resvg/resvg-js';
import type { SharedRoute } from '@promenade/contracts';
import { decompress } from 'wawoff2';

import { PREVIEW_NUMBER_FAMILY, previewSvg } from './route-preview.ts';

/**
 * Turns the SVG of a Route's picture into the PNG a messenger reads
 * (`@resvg/resvg-js`, the owner's decision of 6 December 2026).
 *
 * The numbers are set in the design system's face for numbers, from the
 * repository's fonts. Those are WOFF2 only, and `resvg` skips a WOFF2 font
 * without a word and draws no text at all; so each file is decompressed to
 * TrueType once, with `wawoff2`, into a folder of the system's temporary
 * files (checked on 7 December 2026 with `resvg-js` 2.6.2: no font — 0 dark
 * pixels of a line of text; the WOFF2 files — 0; the TrueType made from them
 * — 4 055). No font of the system is read, so the picture is the same on
 * every machine.
 */
export class RoutePreviewImages {
  private fonts: Promise<string[]> | null = null;

  /** `fontDir` holds the WOFF2 files of the face the numbers are set in. */
  constructor(private readonly fontDir: string) {}

  /** The PNG of the picture of a shared Route. */
  async png(shared: SharedRoute): Promise<Buffer> {
    return (await this.render(shared)).asPng();
  }

  /** The picture of a shared Route, drawn: its PNG, and its pixels for a test to read. */
  async render(shared: SharedRoute): Promise<RenderedImage> {
    const fontFiles = await this.loadFonts();
    return new Resvg(previewSvg(shared), {
      font: { loadSystemFonts: false, fontFiles, defaultFontFamily: PREVIEW_NUMBER_FAMILY },
    }).render();
  }

  /**
   * Decompresses the fonts once and answers where the TrueType files are; a
   * failure is tried again at the next picture.
   */
  loadFonts(): Promise<string[]> {
    this.fonts ??= (async () => {
      const files = (await readdir(this.fontDir)).filter((file) => file.endsWith('.woff2')).sort();
      if (files.length === 0) throw new Error(`No WOFF2 font in ${this.fontDir}.`);
      const into = await mkdtemp(join(tmpdir(), 'promenade-preview-fonts-'));
      return Promise.all(
        files.map(async (file) => {
          const ttf = join(into, file.replace(/\.woff2$/, '.ttf'));
          await writeFile(ttf, await decompress(await readFile(join(this.fontDir, file))));
          return ttf;
        }),
      );
    })().catch((error: unknown) => {
      this.fonts = null;
      throw error;
    });
    return this.fonts;
  }
}
