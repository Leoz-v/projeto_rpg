/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
describe('CharacterBiographyTab upstream structure', () => {
  it('activates native responsive biography styles and restores native section structure', () => {
    const bio = source('./tabs/BiographyTab.tsx');
    expect(bio).toContain("const panel = useTabPanelAttributes('biography')");
    expect(bio).toContain('<div {...panel}>');
    expect(bio).toContain('className="tidy-tab-row flexrow"');
    expect(bio).toContain('className="biography-entries"');
    expect(bio.match(/<GoldHeaderUnderline \/>/g)).toHaveLength(2);
    expect(bio).toContain("if (value === '' && !unlocked) return null;");
    expect(bio).toContain('editor.save()');
    expect(bio).toContain('editor.conflicts.length');
  });
  it('retains the three original underline SVG segments', () => {
    const underline = source('./components/GoldHeaderUnderline.tsx');
    expect(underline.match(/<svg\b/g)).toHaveLength(3);
    expect(underline).toContain('M0 4.42259H1');
    expect(underline).toContain('gold-header-underline');
  });
});

it('uses the native singleton editor and journal reader without replacing host drafts', () => {
  const bio = source('./tabs/BiographyTab.tsx');
  const journal = source('./tabs/SyncedJournalTab.tsx');
  expect(bio).toContain('flexible-editor-container singleton');
  expect(bio).toContain('<DescriptionControls');
  expect(journal).toContain('journal-entry-selector');
  expect(journal).toContain('tidy-vertical-tabs flexcol include-numbers');
  expect(journal).toContain('journal-entry-viewer');
  expect(journal).toContain('journalSelection(filtered, selectedId)');
  expect(journal).toContain('adapter.updateJournalEntry(character.id, id, revision, entry)');
  expect(journal).not.toContain('dangerouslySetInnerHTML');
});
