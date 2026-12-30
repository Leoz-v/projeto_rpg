import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, DEFAULT_HOMEBREW_RULES, type HomebrewRules, SpellSchema } from 'rules-engine/schemas';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import elfWizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { characterSheet } from '../character-sheet';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { HostSession, type IntentOutcome } from './executor';

const baseCompendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BRUNO = { playerId: randomUUID(), displayName: 'Bruno' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const rejection = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.code : undefined);
function required<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) throw new Error(`Missing test fixture: ${label}`);
  return value;
}

function makeTable(rolls: number[], customCompendium = baseCompendium) {
  let index = 0;
  const session = new HostSession({ id: randomUUID(), name: 'Campanha Homebrew' }, GM, {
    rng: { roll: () => rolls[index++ % rolls.length] ?? 1 },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => customCompendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, customCompendium).sheet ?? undefined,
    monsterHpMax: (id) => customCompendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => customCompendium.creatures.find((c) => c.id === id),
    item: (id) => customCompendium.items.find((x) => x.id === id),
    spell: (id) => customCompendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.connect(BRUNO);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';

  const createHero = (
    name: string,
    ownerId: string,
    fixtureJson: unknown,
    pos: { x: number; y: number },
  ) => {
    session.handle(ownerId, { kind: 'character.create', data: { name } });
    const charId = Object.values(session.state.characters).find((c) => c.name === name)?.id ?? '';
    const fixture = fixtureJson as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
    session.handle(ownerId, {
      kind: 'character.update',
      data: {
        characterId: charId,
        baseScores: fixture.character.baseScores ?? undefined,
        steps: CharacterSchema.shape.steps.parse(fixture.character.steps),
      },
    });
    session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId, name, position: pos, size: 'medium', characterId: charId, ownerIds: [ownerId] },
    });
    const tokenId = Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    return { charId, tokenId };
  };

  const equipWeapon = (charId: string, ownerId: string, itemId = 'warhammer') => {
    expect(applied(session.handle(ownerId, { kind: 'inventory.add', data: { characterId: charId, itemId, quantity: 1 } }))).toBe(true);
    const entry = session.state.characters[charId]?.inventory.items.find((i) => i.itemId === itemId);
    if (!entry) throw new Error('missing weapon');
    expect(applied(session.handle(ownerId, { kind: 'inventory.update', data: { characterId: charId, instanceId: entry.instanceId, equipped: true } }))).toBe(true);
    return entry.instanceId;
  };

  const setRules = (patch: Partial<HomebrewRules>, by = GM.playerId) =>
    session.handle(by, { kind: 'homebrew_rules.configure', data: { ...DEFAULT_HOMEBREW_RULES, ...patch } });

  return { session, mapId, createHero, equipWeapon, setRules };
}

describe('HostSession: homebrew rules (note 0384)', () => {
  it('allows only GM to configure rules and shares active rules with players', () => {
    const t = makeTable([10]);
    expect(rejection(t.setRules({ criticalHit: 'max_plus_roll' }, ANA.playerId))).toBe('not_allowed');
    expect(applied(t.setRules({ criticalHit: 'max_plus_roll', flanking: 'bonus_2' }))).toBe(true);
    expect(t.session.viewFor(ANA.playerId).homebrewRules).toMatchObject({
      criticalHit: 'max_plus_roll',
      flanking: 'bonus_2',
    });
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });

  it('applies critical hit damage variants and optional monster exemption', () => {
    // Thorin attacks a Goblin with his Warhammer (1d8+3 -> natural 20 crit)
    // With max_plus_roll: 8 (fixed max) + rolled 3 + bonus 3 = 14
    const t = makeTable([20, 3]);
    const thorin = t.createHero('Thorin', ANA.playerId, dwarfFighter, { x: 100, y: 100 });
    t.equipWeapon(thorin.charId, ANA.playerId, 'warhammer');
    t.session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId: t.mapId, name: 'Goblin', position: { x: 200, y: 100 }, size: 'small', monsterId: 'goblin_warrior' },
    });
    const goblinId = Object.values(t.session.state.tokens).find((tok) => tok.name === 'Goblin')?.id ?? '';
    const sheet = required(characterSheet(required(t.session.state.characters[thorin.charId], 'thorin'), baseCompendium).sheet, 'sheet');
    const melee = required(sheet.attacks.find((a) => a.kind === 'melee' && a.instanceId !== 'unarmed'), 'melee');

    expect(applied(t.setRules({ criticalHit: 'max_plus_roll', criticalHitAppliesToMonsters: false }))).toBe(true);
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'attack.make',
      data: { attacker: { characterId: thorin.charId, instanceId: melee.instanceId }, targetTokenId: goblinId, visibility: 'public' },
    }))).toBe(true);
    const attackEntry = [...t.session.state.chat].reverse().find((e): e is Extract<ChatEntry, { kind: 'attack_roll' }> => e.kind === 'attack_roll');
    expect(attackEntry?.critical).toBe(true);
    expect(attackEntry?.notes).toContain('Crítico brutal: dados máximos + rolagem');
    const firstGroup = attackEntry?.damage?.groups[0];
    expect(firstGroup?.rolls[0]?.fixed).toBe(true);
    expect(firstGroup?.rolls[0]?.value).toBe(firstGroup?.rolls[0]?.sides);

    // Monster crit falls back to SRD when criticalHitAppliesToMonsters is false
    const tMonster = makeTable([20, 2, 2]);
    const hero = tMonster.createHero('Thorin', ANA.playerId, dwarfFighter, { x: 100, y: 100 });
    tMonster.session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId: tMonster.mapId, name: 'Goblin', position: { x: 200, y: 100 }, size: 'small', monsterId: 'goblin_warrior' },
    });
    const mGoblinId = Object.values(tMonster.session.state.tokens).find((tok) => tok.name === 'Goblin')?.id ?? '';
    const goblinBlock = required(baseCompendium.creatures.find((c) => c.id === 'goblin_warrior'), 'goblin_warrior');
    const scimitar = required(goblinBlock.actions.find((a) => a.kind === 'attack'), 'scimitar');
    expect(applied(tMonster.setRules({ criticalHit: 'max_all', criticalHitAppliesToMonsters: false }))).toBe(true);
    expect(applied(tMonster.session.handle(GM.playerId, {
      kind: 'attack.make',
      data: { attacker: { tokenId: mGoblinId, actionId: scimitar.id }, targetTokenId: hero.tokenId, visibility: 'public' },
    }))).toBe(true);
    const monsterAttack = [...tMonster.session.state.chat].reverse().find((e): e is Extract<ChatEntry, { kind: 'attack_roll' }> => e.kind === 'attack_roll');
    expect(monsterAttack?.critical).toBe(true);
    // Scimitar is 1d6+2 -> SRD crit = 2d6+2 with rolls [2, 2] -> 6 (not maxed 14)
    expect(monsterAttack?.damage?.groups[0]?.rolls.every((r) => !r.fixed)).toBe(true);
    expect(monsterAttack?.damage?.total).toBe(6);

    // double_total doubles both dice and flat weapon bonus (dwarfFighter has Savage Attacker -> rolls damage twice)
    const tDouble = makeTable([20, 3, 3]);
    const hDouble = tDouble.createHero('Thorin', ANA.playerId, dwarfFighter, { x: 100, y: 100 });
    tDouble.equipWeapon(hDouble.charId, ANA.playerId, 'warhammer');
    tDouble.session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId: tDouble.mapId, name: 'Goblin', position: { x: 200, y: 100 }, size: 'small', monsterId: 'goblin_warrior' },
    });
    const dGoblinId = Object.values(tDouble.session.state.tokens).find((tok) => tok.name === 'Goblin')?.id ?? '';
    const dSheet = required(characterSheet(required(tDouble.session.state.characters[hDouble.charId], 'hDouble'), baseCompendium).sheet, 'dSheet');
    const dMelee = required(dSheet.attacks.find((a) => a.kind === 'melee' && a.instanceId !== 'unarmed'), 'dMelee');
    expect(applied(tDouble.setRules({ criticalHit: 'double_total' }))).toBe(true);
    expect(applied(tDouble.session.handle(ANA.playerId, {
      kind: 'attack.make',
      data: { attacker: { characterId: hDouble.charId, instanceId: dMelee.instanceId }, targetTokenId: dGoblinId, visibility: 'public' },
    }))).toBe(true);
    const dEntry = [...tDouble.session.state.chat].reverse().find((e): e is Extract<ChatEntry, { kind: 'attack_roll' }> => e.kind === 'attack_roll');
    expect(dEntry?.damage?.bonus).toBe(dMelee.damage.bonus.total * 2);
    expect(dEntry?.damage?.groups[0]?.total).toBe(6);
  });

  it('applies anti-yo-yo exhaustion on dropping to 0 HP (respecting combat_only and death at 6)', () => {
    const t = makeTable([10]);
    const thorin = t.createHero('Thorin', ANA.playerId, dwarfFighter, { x: 100, y: 100 });
    const hpMax = required(characterSheet(required(t.session.state.characters[thorin.charId], 'thorin'), baseCompendium).sheet, 'sheet').hpMax.total;

    // combat_only: no exhaustion outside combat
    expect(applied(t.setRules({ zeroHpExhaustion: 'combat_only' }))).toBe(true);
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'hp.change',
      data: { target: { characterId: thorin.charId }, change: { kind: 'damage', amount: hpMax } },
    }))).toBe(true);
    expect(t.session.state.characters[thorin.charId]?.conditions.exhaustion).toBe(0);

    // Heal back up, switch to 'always', drop to 0 HP -> +1 exhaustion
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'hp.change',
      data: { target: { characterId: thorin.charId }, change: { kind: 'healing', amount: 10 } },
    }))).toBe(true);
    expect(applied(t.setRules({ zeroHpExhaustion: 'always' }))).toBe(true);
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'hp.change',
      data: { target: { characterId: thorin.charId }, change: { kind: 'damage', amount: 10 } },
    }))).toBe(true);
    expect(t.session.state.characters[thorin.charId]?.conditions.exhaustion).toBe(1);

    // Taking damage while already at 0 HP does NOT add another level of exhaustion
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'hp.change',
      data: { target: { characterId: thorin.charId }, change: { kind: 'damage', amount: 5 } },
    }))).toBe(true);
    expect(t.session.state.characters[thorin.charId]?.conditions.exhaustion).toBe(1);

    // Dropping to 0 HP at Exhaustion 5 pushes to 6 and kills
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'hp.change',
      data: { target: { characterId: thorin.charId }, change: { kind: 'healing', amount: 10 } },
    }))).toBe(true);
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'exhaustion.set',
      data: { target: { characterId: thorin.charId }, level: 5 },
    }))).toBe(true);
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'hp.change',
      data: { target: { characterId: thorin.charId }, change: { kind: 'damage', amount: 10 } },
    }))).toBe(true);
    expect(t.session.state.characters[thorin.charId]?.conditions.exhaustion).toBe(6);
    expect(t.session.state.characters[thorin.charId]?.deathSaves.dead).toBe(true);
  });

  it('filters spell material requirements according to priced_only, priced_consumed_only, and none', () => {
    const magicMissile = required(baseCompendium.spells.find((s) => s.id === 'magic_missile'), 'magic_missile');
    const candle = required(baseCompendium.items.find((i) => i.id === 'candle'), 'candle');
    const priceyItem = {
      id: 'homebrew_diamond',
      name: 'Diamond',
      kind: 'gear' as const,
      consumable: false,
      cost: { amount: 300, coin: 'gp' as const },
      activation: 'carried' as const,
      effects: [],
      contents: [],
    };
    const freeSpell = SpellSchema.parse({
      ...magicMissile,
      components: { ...magicMissile.components, material: 'Uma vela' },
      materialRequirements: [{ itemId: candle.id, quantity: 1, costGp: 0, consumed: true }],
    });
    const shieldSpell = required(baseCompendium.spells.find((s) => s.id === 'shield'), 'shield');
    const pricedSpell = SpellSchema.parse({
      ...shieldSpell,
      components: { ...shieldSpell.components, material: 'Um diamante de 300 PO' },
      materialRequirements: [{ itemId: priceyItem.id, quantity: 1, costGp: 300, consumed: true }],
    });
    const customCompendium = {
      ...baseCompendium,
      items: [...baseCompendium.items, priceyItem],
      spells: baseCompendium.spells.map((s) => (s.id === freeSpell.id ? freeSpell : s.id === pricedSpell.id ? pricedSpell : s)),
    };

    const t = makeTable([10], customCompendium);
    const elaria = t.createHero('Elaria', ANA.playerId, elfWizard, { x: 100, y: 100 });

    // SRD: casting freeSpell without candle fails
    expect(rejection(t.session.handle(ANA.playerId, {
      kind: 'spell.cast',
      data: { characterId: elaria.charId, spellId: freeSpell.id, using: { slot: { level: 1 } } },
    }))).toBe('rule_violation');

    // priced_only: freeSpell succeeds without candle, pricedSpell still requires diamond
    expect(applied(t.setRules({ spellMaterials: 'priced_only' }))).toBe(true);
    const viewPriced = characterSheet(required(t.session.state.characters[elaria.charId], 'elaria'), customCompendium, undefined, t.session.state.homebrewRules);
    expect(viewPriced.spellDetails?.[freeSpell.id]?.materialSupplies).toBeUndefined();
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'spell.cast',
      data: { characterId: elaria.charId, spellId: freeSpell.id, using: { slot: { level: 1 } } },
    }))).toBe(true);
    expect(rejection(t.session.handle(ANA.playerId, {
      kind: 'spell.cast',
      data: { characterId: elaria.charId, spellId: pricedSpell.id, using: { slot: { level: 1 } } },
    }))).toBe('rule_violation');

    // none: even pricedSpell casts without diamond
    expect(applied(t.setRules({ spellMaterials: 'none' }))).toBe(true);
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'spell.cast',
      data: { characterId: elaria.charId, spellId: pricedSpell.id, using: { slot: { level: 1 } } },
    }))).toBe(true);
  });

  it('handles healing potion bonus action (roll) vs full action (max) and always_max', () => {
    const t = makeTable([1, 1]); // lowest possible 2d4+2 roll = 4
    const thorin = t.createHero('Thorin', ANA.playerId, dwarfFighter, { x: 100, y: 100 });
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'inventory.add',
      data: { characterId: thorin.charId, itemId: 'potion_of_healing', variantId: 'healing', quantity: 3 },
    }))).toBe(true);
    const instanceId = required(
      required(t.session.state.characters[thorin.charId], 'thorin').inventory.items.find((i) => i.itemId === 'potion_of_healing'),
      'potion_of_healing',
    ).instanceId;

    // Hurt Thorin by 30 HP
    expect(applied(t.session.handle(GM.playerId, {
      kind: 'hp.change',
      data: { target: { characterId: thorin.charId }, change: { kind: 'damage', amount: 30 } },
    }))).toBe(true);

    // SRD rejects potionAction: 'action'
    expect(rejection(t.session.handle(ANA.playerId, {
      kind: 'item.use',
      data: { characterId: thorin.charId, instanceId, self: true, targetTokenIds: [], potionAction: 'action' },
    }))).toBe('rule_violation');

    // Enable bonus_roll_action_max
    expect(applied(t.setRules({ healingPotions: 'bonus_roll_action_max' }))).toBe(true);

    // Bonus action rolls 1+1+2 = 4 HP healed (damage 30 -> 26)
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'item.use',
      data: { characterId: thorin.charId, instanceId, self: true, targetTokenIds: [], potionAction: 'bonus' },
    }))).toBe(true);
    expect(t.session.state.characters[thorin.charId]?.hp.damage).toBe(26);

    // Full action heals maximum 2d4+2 = 10 HP (damage 26 -> 16)
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'item.use',
      data: { characterId: thorin.charId, instanceId, self: true, targetTokenIds: [], potionAction: 'action' },
    }))).toBe(true);
    expect(t.session.state.characters[thorin.charId]?.hp.damage).toBe(16);

    // always_max heals maximum 10 HP without specifying potionAction (damage 16 -> 6)
    expect(applied(t.setRules({ healingPotions: 'always_max' }))).toBe(true);
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'item.use',
      data: { characterId: thorin.charId, instanceId, self: true, targetTokenIds: [] },
    }))).toBe(true);
    expect(t.session.state.characters[thorin.charId]?.hp.damage).toBe(6);
  });

  it('applies flanking tweaks (+2, advantage, opposite sides vs any adjacent, and anti-conga-line)', () => {
    const t = makeTable([10, 12, 10, 12, 10, 12]);
    // Goblin at (2, 2) -> (200, 200)
    // Thorin at (1, 2) -> (100, 200) [West]
    // Elaria at (3, 2) -> (300, 200) [East] -> Opposite sides!
    const thorin = t.createHero('Thorin', ANA.playerId, dwarfFighter, { x: 100, y: 200 });
    t.equipWeapon(thorin.charId, ANA.playerId, 'warhammer');
    t.createHero('Elaria', BRUNO.playerId, elfWizard, { x: 300, y: 200 });
    t.session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId: t.mapId, name: 'Goblin', position: { x: 200, y: 200 }, size: 'small', monsterId: 'goblin_warrior' },
    });
    const goblinId = Object.values(t.session.state.tokens).find((tok) => tok.name === 'Goblin')?.id ?? '';
    const sheet = required(characterSheet(required(t.session.state.characters[thorin.charId], 'thorin'), baseCompendium).sheet, 'sheet');
    const melee = required(sheet.attacks.find((a) => a.kind === 'melee' && a.instanceId !== 'unarmed'), 'melee');

    // Flanking +2
    expect(applied(t.setRules({ flanking: 'bonus_2', flankingRequiresOppositeSides: true }))).toBe(true);
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'attack.make',
      data: { attacker: { characterId: thorin.charId, instanceId: melee.instanceId }, targetTokenId: goblinId, visibility: 'public' },
    }))).toBe(true);
    const plus2 = [...t.session.state.chat].reverse().find((e): e is Extract<ChatEntry, { kind: 'attack_roll' }> => e.kind === 'attack_roll');
    expect(plus2?.modifier).toBe(melee.attack.total + 2);
    expect(plus2?.advantage).not.toContain('Flanqueamento');

    // Flanking Advantage
    expect(applied(t.setRules({ flanking: 'advantage', flankingRequiresOppositeSides: true }))).toBe(true);
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'attack.make',
      data: { attacker: { characterId: thorin.charId, instanceId: melee.instanceId }, targetTokenId: goblinId, visibility: 'public' },
    }))).toBe(true);
    const adv = [...t.session.state.chat].reverse().find((e): e is Extract<ChatEntry, { kind: 'attack_roll' }> => e.kind === 'attack_roll');
    expect(adv?.mode).toBe('advantage');
    expect(adv?.advantage).toContain('Flanqueamento');

    // Anti-conga-line: put a second Goblin at (0, 2) -> (0, 200) flanking Thorin (at 100, 200) with Goblin at (200, 200)
    t.session.handle(GM.playerId, {
      kind: 'token.create',
      data: { mapId: t.mapId, name: 'Goblin 2', position: { x: 0, y: 200 }, size: 'small', monsterId: 'goblin_warrior' },
    });
    expect(applied(t.setRules({ flanking: 'advantage', flankingRequiresOppositeSides: true, flankingBlockedWhenFlanked: true }))).toBe(true);
    expect(applied(t.session.handle(ANA.playerId, {
      kind: 'attack.make',
      data: { attacker: { characterId: thorin.charId, instanceId: melee.instanceId }, targetTokenId: goblinId, visibility: 'public' },
    }))).toBe(true);
    const blocked = [...t.session.state.chat].reverse().find((e): e is Extract<ChatEntry, { kind: 'attack_roll' }> => e.kind === 'attack_roll');
    expect(blocked?.advantage).not.toContain('Flanqueamento');
  });
});
