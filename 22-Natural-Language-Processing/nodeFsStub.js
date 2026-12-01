// The browser has no file system: the import map of index.html loads this module in place of
// node:fs, which the aima library imports to read aima-data under Node.
export function readFileSync() { throw new Error('no file system in the browser'); }
export const readdirSync = readFileSync;
export const writeFileSync = readFileSync;
