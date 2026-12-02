// @ts-check
/**
 * An Expo config plugin: puts the files of the map that ship with the
 * application into the native projects when `expo prebuild` generates them.
 *
 *     "plugins": [ …, "./src/map/shipping/with-map-files.cjs" ]     (app.json)
 *
 * MapLibre Native cannot fall back to the faces of the system: the glyph
 * ranges must be files it can read (ADR-0008, facts). It reads `asset://…`
 * from the assets of the Android package and from the resources of the iOS
 * bundle, so `apps/mobile/assets/map/glyphs` is copied to `map-files/glyphs` in
 * both, and `map-files.ts` names it `asset://map-files/glyphs/{fontstack}/{range}.pbf`.
 * Only the tiles then need the network (ADR-0008, point 3).
 *
 * The native projects are generated and never edited by hand, so the copies
 * are made anew by every prebuild. After a change of a glyph file the native
 * shell is built again; the JavaScript alone does not carry them.
 */
const { cpSync, mkdirSync, rmSync } = require('node:fs');
const { join } = require('node:path');

const { IOSConfig, withDangerousMod, withXcodeProject } = require('expo/config-plugins');

/** Where the files lie; `map-files.ts` reads the same names. */
const shipped = require('./map-files.json');

/** The folder inside the application: what follows `asset://`. */
const FOLDER = shipped.folder;
/** The folder of the glyph ranges: what stands before the first name MapLibre writes into the address. */
const [GLYPHS = ''] = shipped.glyphs.split('/{');
/** What of `assets/map` ships. A sprite sheet would be named here. */
const SHIPPED = [GLYPHS];

/**
 * Copies the files of the map into `<into>/map-files`, replacing what was there.
 * @param {string} projectRoot the folder of the application, `apps/mobile`
 * @param {string} into the folder of the native project that holds bundled files
 * @returns {string} the folder written
 */
function copyMapFiles(projectRoot, into) {
  const target = join(into, FOLDER);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  for (const part of SHIPPED) {
    cpSync(join(projectRoot, shipped.source, part), join(target, part), { recursive: true });
  }
  return target;
}

/** Android: the assets of the package, which `asset://` is read from. */
/** @type {import('expo/config-plugins').ConfigPlugin} */
const withMapFilesOnAndroid = (config) =>
  withDangerousMod(config, [
    'android',
    (modded) => {
      const { projectRoot, platformProjectRoot } = modded.modRequest;
      copyMapFiles(projectRoot, join(platformProjectRoot, 'app', 'src', 'main', 'assets'));
      return modded;
    },
  ]);

/**
 * iOS: a folder of the bundle's resources, added to the project as a folder
 * so that the glyphs keep their paths inside the bundle.
 */
/** @type {import('expo/config-plugins').ConfigPlugin} */
const withMapFilesOnIos = (config) =>
  withXcodeProject(config, (modded) => {
    const { projectRoot, platformProjectRoot, projectName } = modded.modRequest;
    if (projectName === undefined) throw new Error('The iOS project has no name.');
    copyMapFiles(projectRoot, join(platformProjectRoot, projectName));

    const project = modded.modResults;
    const filepath = `${projectName}/${FOLDER}`;
    IOSConfig.XcodeUtils.addResourceFileToGroup({
      filepath,
      groupName: projectName,
      project,
      isBuildFile: true,
    });
    // A reference to a folder, copied whole: Xcode tells one from a file by
    // this type. The other three are what the project writer fills in for a
    // file whose kind it does not know, and a folder has none of them.
    const references = project.pbxFileReferenceSection();
    for (const reference of Object.values(references)) {
      if (typeof reference === 'object' && String(reference.path).replace(/"/g, '') === filepath) {
        reference.lastKnownFileType = 'folder';
        delete reference.fileEncoding;
        delete reference.explicitFileType;
        delete reference.includeInIndex;
      }
    }
    return modded;
  });

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withMapFiles = (config) => withMapFilesOnIos(withMapFilesOnAndroid(config));

module.exports = withMapFiles;
module.exports.copyMapFiles = copyMapFiles;
module.exports.FOLDER = FOLDER;
