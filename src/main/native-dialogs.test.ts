import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

// O lint não lê `src/renderer/src/tidy/`; este teste cobre a tela inteira (nota 0270).
it('never opens native message boxes from the renderer', () => {
  const root = resolve('src/renderer/src');
  const offenders = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => /\bwindow\.(confirm|alert|prompt)\(|(?<![\w.]|function |async )(alert|prompt)\(/.test(readFileSync(join(root, file), 'utf8')));
  expect(offenders).toEqual([]);
});
