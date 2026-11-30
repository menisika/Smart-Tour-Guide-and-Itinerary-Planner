#!/usr/bin/env node
// @ts-check
/**
 * Writes what the components page of the application stands its specimens on
 * (work package F-12): the map of the mockups as a picture, one per theme, and
 * a photograph of a Place.
 *
 *     pnpm design            in one terminal
 *     node design/tools/export-specimen-assets.mjs [--port 4310]
 *
 * Glass is only glass over something, so a specimen of a pane needs the map
 * behind it; the live map is work package S1-OUT-02, and a components page
 * must not wait for tiles. The pictures are drawn by the same function as the
 * mockups (`backdrop` in design/system/parts/map.js). It needs a Chrome on the
 * machine, like `export-approved.mjs`.
 */
/* global document */
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

const here = (/** @type {string} */ p) => fileURLToPath(new URL(p, import.meta.url));
const portFlag = process.argv.indexOf('--port');
const port = portFlag === -1 ? 4310 : Number(process.argv[portFlag + 1]);
const out = here('../../apps/mobile/assets/specimens/');
/** A phone's width and the tallest stage, in points; the picture has two pixels to a point. */
const SIZE = { width: 412, height: 420 };
/** The photograph at the head of a page, by its order in design/data/photos.json. */
const PHOTOGRAPHS = ['02', '04'];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 });
await page.goto(`http://localhost:${port}/system/`);
await page.waitForSelector('[data-stage]');

for (const theme of ['light', 'dark', 'sun']) {
  await page.evaluate(
    async ({ theme, width, height }) => {
      const { loadData } = await import('/directions/shared/data.js');
      const { backdrop } = await import('/system/parts/map.js');
      const data = await loadData();
      document.getElementById('specimen-asset')?.remove();
      const stage = document.createElement('div');
      stage.id = 'specimen-asset';
      stage.className = 'screen';
      stage.dataset.theme = theme;
      stage.dataset.os = 'ios';
      stage.style.cssText = `position:fixed;left:0;top:0;z-index:99999;width:${width}px;height:${height}px;overflow:hidden`;
      stage.innerHTML = `<div class="tt-under">${backdrop(data, { lang: 'ru', theme, width, height, around: 4, u: 1.5, state: { labels: 0 } })}</div>`;
      // Added to the body, never replacing it: the map keeps its geometry there.
      document.body.append(stage);
    },
    { theme, ...SIZE },
  );
  await page.locator('#specimen-asset').screenshot({
    path: `${out}map.${theme}.jpg`,
    type: 'jpeg',
    quality: 82,
  });
}
await browser.close();

for (const name of PHOTOGRAPHS) {
  copyFileSync(here(`../assets/photos/${name}.jpg`), `${out}photo-${name}.jpg`);
}
console.log(`Wrote the map in three themes and ${PHOTOGRAPHS.length} photographs to ${out}`);
