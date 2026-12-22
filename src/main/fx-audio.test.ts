import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FOLDER = 'src/renderer/public/fx-audio';
/** Read as text: the main process never imports the screen. */
const used = [...new Set([...readFileSync('src/renderer/src/canvas/fx-recordings.ts', 'utf8').matchAll(/clip: '([^']+)'/g)].map((match) => match[1] ?? ''))];

describe('recorded effect sounds', () => {
  it('ship exactly the files they use, each with its source', () => {
    const shipped = readdirSync(FOLDER).filter((file) => file !== 'LICENSE.txt').sort();
    expect(used.sort()).toEqual(shipped);
    const license = readFileSync(`${FOLDER}/LICENSE.txt`, 'utf8');
    for (const file of shipped) expect(license, file).toContain(file);
  });
});
