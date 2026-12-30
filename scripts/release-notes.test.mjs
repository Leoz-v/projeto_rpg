import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

// O workflow `Release` põe este arquivo no rascunho (nota 0390); aqui o PR da versão falha antes da tag.
it('has release notes that match the app version', () => {
  const notes = readFileSync(`docs/releases/${version}.md`, 'utf8');
  expect(notes).toContain(`VTT-Setup-${version}.exe`);
  expect(notes).toContain(`VTT-${version}.AppImage`);
  expect(notes).toContain(`...v${version}`);
});
