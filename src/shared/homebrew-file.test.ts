import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { buildHomebrewFile, HOMEBREW_FILE_FORMAT, HomebrewFileError, readHomebrewFile } from './homebrew-file';
import type { ContentRecord } from './protocol';

/** Arquivo de homebrew (nota 0247). */

const compendium = loadSrdCompendium();
const fireball = compendium.spells.find(spell => spell.id === 'fireball');
const fighter = compendium.classes.find(cls => cls.id === 'fighter');
const goblin = compendium.creatures[0];
if (!fireball || !fighter || !goblin) throw new Error('SRD entries missing');

const records: ContentRecord[] = [
  { id: crypto.randomUUID(), status: 'published', revision: 3, kind: 'spell', definition: { ...fireball, id: 'homebrew_fireball', name: 'Bola de fogo azul' } },
  { id: crypto.randomUUID(), status: 'draft', revision: 1, kind: 'class', definition: { ...fighter, id: 'homebrew_fighter', name: 'Guerreiro da casa' } },
  { id: crypto.randomUUID(), status: 'draft', revision: 1, kind: 'creature', definition: { ...goblin, id: 'homebrew_goblin', name: 'Goblin da casa' } },
];
const NOW = new Date('2026-12-14T12:00:00Z');

function file(entries: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ format: HOMEBREW_FILE_FORMAT, version: 1, appVersion: '0.7.0', exportedAt: NOW.toISOString(), entries, ...extra });
}

describe('homebrew file', () => {
  it('round-trips definitions without the campaign state', () => {
    const text = buildHomebrewFile(records, '0.7.0', NOW);
    expect(text).not.toContain(records[0]?.id);
    expect(text).not.toContain('published');
    const read = readHomebrewFile(text, 'homebrew.json');
    expect(read.invalid).toEqual([]);
    expect(read.appVersion).toBe('0.7.0');
    expect(read.entries).toEqual(records.map(record => ({ kind: record.kind, definition: record.definition })));
  });

  it('refuses files that are not a homebrew export', () => {
    expect(() => readHomebrewFile('{', 'x.json')).toThrow(HomebrewFileError);
    expect(() => readHomebrewFile(JSON.stringify({ entries: [] }), 'x.json')).toThrow('não é um homebrew');
    expect(() => readHomebrewFile(file([]), 'x.json')).toThrow('não é um homebrew');
    expect(() => readHomebrewFile(file([{}], { campaign: 'x' }), 'x.json')).toThrow('não é um homebrew');
    expect(() => readHomebrewFile(file([{}], { version: 2 }), 'x.json')).toThrow('Atualize o app');
  });

  it('keeps the valid entries and lists the rejected ones', () => {
    const [spell, cls] = records;
    if (!spell || !cls) throw new Error('records missing');
    const text = file([
      { kind: spell.kind, definition: spell.definition },
      { kind: 'spell', definition: { ...spell.definition, id: 'fireball' } },
      { kind: 'spell', definition: { ...spell.definition, id: 'homebrew_meteor', name: 'Meteoro', damage: undefined, description: '9999d100' } },
      { kind: 'class', definition: { ...cls.definition, hitDie: 'muito' } },
      { kind: spell.kind, definition: spell.definition },
      { kind: 'dragon', definition: { name: 'Smaug' } },
    ]);
    const read = readHomebrewFile(text, 'x.json');
    expect(read.entries.map(entry => entry.definition.id)).toEqual(['homebrew_fireball']);
    expect(read.invalid.map(entry => [entry.index, entry.label])).toEqual([
      [1, 'Magia: Bola de fogo azul'],
      [2, 'Magia: Meteoro'],
      [3, 'Classe: Guerreiro da casa'],
      [4, 'Magia: Bola de fogo azul'],
      [5, 'Smaug'],
    ]);
    expect(read.invalid[0]?.problem).toContain('homebrew_');
    expect(read.invalid[1]?.problem).toContain('Mais de 100 dados');
    expect(read.invalid[3]?.problem).toContain('repetido no arquivo');
  });
});
