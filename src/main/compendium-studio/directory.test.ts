import { cp, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveStudioManifest } from './reader';

const fixture = fileURLToPath(new URL('./fixtures/v2/', import.meta.url));
const temporary: string[] = [];
afterEach(async () => {
  for (const root of temporary.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('seleção de pasta do Studio', () => {
  it('abre o manifesto, a pasta e o pai imediato, ignorando a cópia bruta', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'studio-parent-'));
    temporary.push(parent);
    const root = join(parent, 'projeto_rpg');
    const file = join(root, 'manifest.json');
    await cp(fixture, join(parent, 'foundry'), { recursive: true });
    await writeFile(join(parent, 'summary.json'), '{}');
    await expect(resolveStudioManifest(parent)).rejects.toThrow('não contém');
    await cp(fixture, root, { recursive: true });
    for (const input of [parent, root, file]) {
      expect(await realpath(await resolveStudioManifest(input))).toEqual(await realpath(file));
    }
    await writeFile(join(parent, 'manifest.json'), '{}');
    await expect(resolveStudioManifest(parent)).rejects.toThrow('dois manifestos');
    await expect(resolveStudioManifest(join(parent, 'summary.json'))).rejects.toThrow('manifest.json');
  });

  it('recusa uma pasta de pacote redirecionada por junction', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'studio-parent-'));
    temporary.push(parent);
    const link = join(parent, 'projeto_rpg');
    await symlink(await realpath(fixture), link, 'junction');
    await expect(resolveStudioManifest(parent)).rejects.toThrow('inválido');
    await expect(resolveStudioManifest(link)).rejects.toThrow('original');
  });
});
