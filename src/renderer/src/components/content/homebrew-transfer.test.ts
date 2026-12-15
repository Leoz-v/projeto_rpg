import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import type { ContentCatalog, ContentPayload, ContentRecord } from '../../../../shared/protocol';
import { defaultChoice, importIntent, importRows } from './homebrew-transfer';

/** A importação de um arquivo de homebrew (nota 0247). */

const compendium = loadSrdCompendium();
const fireball = compendium.spells.find(spell => spell.id === 'fireball');
const dagger = compendium.items.find(item => item.id === 'dagger');
if (!fireball || !dagger) throw new Error('SRD entries missing');

const spell: ContentPayload = { kind: 'spell', definition: { ...fireball, id: 'homebrew_fireball', name: 'Bola azul' } };
const changedSpell: ContentPayload = { kind: 'spell', definition: { ...spell.definition, name: 'Bola roxa' } };
const item: ContentPayload = { kind: 'item', definition: { ...dagger, id: 'homebrew_dagger', name: 'Adaga da casa' } };
const changedItem: ContentPayload = { kind: 'item', definition: { ...item.definition, name: 'Adaga nova' } };

const record = (payload: ContentPayload, status: ContentRecord['status'], revision = 2): ContentRecord =>
  ({ ...payload, id: crypto.randomUUID(), status, revision });

describe('homebrew import plan', () => {
  it('creates new entries and leaves existing ones alone by default', () => {
    const existing = record(spell, 'draft');
    const catalog: ContentCatalog = { [existing.id]: existing };
    const [same, fresh] = importRows([spell, item], catalog);
    expect(same).toMatchObject({ same: true, choices: ['skip'] });
    expect(fresh).toMatchObject({ same: false, choices: ['create', 'skip'] });
    if (!same || !fresh) throw new Error('rows missing');
    expect(defaultChoice(same)).toBe('skip');
    expect(importIntent(fresh, defaultChoice(fresh))).toEqual({ kind: 'content.create', data: { content: item } });
    expect(importIntent(same, 'replace')).toBeNull();
  });

  it('replaces a changed entry with its revision, published items included (note 0248)', () => {
    const existingSpell = record(spell, 'published', 4);
    const existingItem = record(item, 'published');
    const catalog: ContentCatalog = { [existingSpell.id]: existingSpell, [existingItem.id]: existingItem };
    const [spellRow, itemRow] = importRows([changedSpell, changedItem], catalog);
    if (!spellRow || !itemRow) throw new Error('rows missing');
    expect(spellRow.choices).toEqual(['skip', 'replace']);
    expect(importIntent(spellRow, 'replace')).toEqual({ kind: 'content.update', data: { id: existingSpell.id, expectedRevision: 4, content: changedSpell } });
    expect(itemRow.choices).toEqual(['skip', 'replace']);
    expect(importIntent(itemRow, 'replace')).toEqual({ kind: 'content.update', data: { id: existingItem.id, expectedRevision: 2, content: changedItem } });
  });

  it('matches by kind and identifier', () => {
    const existing = record(spell, 'draft');
    const otherKind = { kind: 'feat', definition: { ...compendium.feats[0], id: 'homebrew_fireball', name: 'Talento' } } as ContentPayload;
    expect(importRows([otherKind], { [existing.id]: existing })[0]?.existing).toBeUndefined();
  });
});
