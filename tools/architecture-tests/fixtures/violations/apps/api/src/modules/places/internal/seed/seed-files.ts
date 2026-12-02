// Allowed: the one file of a module that reads the disk — a seed that came with the image.
import { readFile } from 'node:fs/promises';

export const readSeedFile = (path: string) => readFile(path, 'utf8');
