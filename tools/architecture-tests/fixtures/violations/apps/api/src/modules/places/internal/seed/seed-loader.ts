// Breaks the rule: only the reader of the seed may open a file, not its neighbours.
import { readFile } from 'node:fs/promises';

export const readBesideTheReader = (path: string) => readFile(path, 'utf8');
