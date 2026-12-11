import { describe, expect, it } from 'vitest';
import { projectGroupMember } from './tidy-group-member';
import type { SessionCharacter } from '../../../shared/protocol';

// Identity-only input exercises the early return without constructing a rules sheet.
const character = {
  id: 'member', name: 'Personagem', portrait: null,
} satisfies Pick<SessionCharacter, 'id' | 'name' | 'portrait'>;

describe('group member privacy projection', () => {
  it('does not disclose statistics for an unauthorized member', () => {
    const projected = projectGroupMember(character as SessionCharacter, false);
    expect(projected).toEqual({
      id: character.id, name: character.name, image: null, actorType: 'character', isCharacter: true,
      canObserve: false, contributesStatistics: false, hpKnown: false, subtitle: 'Visualização limitada',
      hp: { value: 0, max: 0 },
    });
  });
  it('keeps statistics unavailable until the authorized sheet is loaded', () => {
    const projected = projectGroupMember(character as SessionCharacter, true);
    expect(projected.canObserve).toBe(true);
    expect(projected.contributesStatistics).toBe(false);
    expect(projected.hpKnown).toBe(false);
    expect(projected).not.toHaveProperty('abilities');
    expect(projected).not.toHaveProperty('skills');
    expect(projected).not.toHaveProperty('traits');
    expect(projected).not.toHaveProperty('inspiration');
  });
});
