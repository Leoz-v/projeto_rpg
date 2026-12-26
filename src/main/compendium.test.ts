import { DraftItemDefinitionSchema, type Token } from '../shared/protocol';
import { npcBlockKey } from '../shared/ipc';
import { loadSrdCompendium, shapeShiftOf } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { monsterActions, monsterBlock, npcDefenseView, searchItems, searchMonsters, spellCatalog } from './compendium';

describe('searchMonsters (SRD compendium)', () => {
  const { creatures } = loadSrdCompendium();

  it('finds monsters by part of the name, the ones starting with it first', () => {
    const results = searchMonsters(creatures, 'goblin');
    // Os que começam com "goblin" primeiro; os Hobgoblins (que só contêm) depois.
    expect(results.map((r) => r.id)).toEqual(['goblin_boss', 'goblin_minion', 'goblin_warrior', 'hobgoblin_captain', 'hobgoblin_warrior']);
    expect(results[0]).toMatchObject({ name: 'Goblin Boss', size: 'small' });
    expect(results.every((r) => r.name.toLowerCase().includes('goblin'))).toBe(true);
    const dragons = searchMonsters(creatures, 'dragon', 100);
    expect(dragons.length).toBeGreaterThan(5);
    // Quem começa com "dragon" vem antes de "Adult Red Dragon".
    const firstContains = dragons.findIndex((r) => !r.name.toLowerCase().startsWith('dragon'));
    expect(dragons.slice(firstContains).every((r) => !r.name.toLowerCase().startsWith('dragon'))).toBe(true);
  });

  it('ignores case and accents, returns nothing for an empty query and respects the limit', () => {
    expect(searchMonsters(creatures, 'GOBLÍN').length).toBe(searchMonsters(creatures, 'goblin').length);
    expect(searchMonsters(creatures, '   ')).toEqual([]);
    expect(searchMonsters(creatures, 'a', 5)).toHaveLength(5);
  });
});

describe('searchItems (SRD compendium)', () => {
  const compendium = loadSrdCompendium();

  it('finds mundane and magic items with what the inventory needs to choose', () => {
    const rope = searchItems(compendium, 'rope').find((i) => i.id === 'rope');
    expect(rope).toEqual({ id: 'rope', name: 'Rope', kind: 'gear', attunement: false, variants: [], bases: [], cost: { amount: 1, coin: 'gp' } });
    const weapon = searchItems(compendium, 'weapon, +').find((i) => i.id === 'weapon_plus');
    expect(weapon?.variants.map((v) => v.id)).toEqual(['plus_1', 'plus_2', 'plus_3']);
    expect(weapon?.bases.map((b) => b.id)).toContain('longsword');
    expect(weapon?.rarity).toEqual(['uncommon', 'rare', 'very_rare']);
    expect(searchItems(compendium, 'ring of protection')[0]).toMatchObject({ attunement: true });
    expect(searchItems(compendium, '   ')).toEqual([]);
  });

  it('searches only actual compendium tools and returns their ability and use', () => {
    const tools = searchItems(compendium, 'tool:');
    expect(tools.length).toBeGreaterThan(10);
    expect(tools.every(item => item.kind === 'tool' && item.tool)).toBe(true);
    expect(searchItems(compendium, 'tool:thieves')).toEqual([expect.objectContaining({
      id: 'thieves_tools', tool: { id: 'thieves_tools', name: "Thieves' Tools", ability: 'dex', utilize: 'Pick a lock (DC 15), or disarm a trap (DC 15)' },
    })]);
    expect(searchItems(compendium, 'tool:longsword')).toEqual([]);
  });

  it('marks services and links mounts to their stat block (note 0130)', () => {
    expect(searchItems(compendium, 'messenger')[0]).toMatchObject({ service: { per: 'mile' }, cost: { amount: 2, coin: 'cp' } });
    expect(searchItems(compendium, 'meal (modest)')[0]?.service).toEqual({});
    expect(searchItems(compendium, 'riding horse')[0]).toMatchObject({ mount: { monsterId: 'riding_horse', monsterName: 'Riding Horse', carryingCapacity: 480 } });
  });
});

describe('monsterActions', () => {
  it('lists the attack and save actions of a stat block', () => {
    const compendium = loadSrdCompendium();
    expect(monsterActions(compendium, 'goblin_warrior')).toEqual([
      { kind: 'attack', id: 'scimitar', name: 'Scimitar', toHit: 4, damage: [{ dice: '1d6+2', type: 'slashing' }], reach: 5 },
      { kind: 'attack', id: 'shortbow', name: 'Shortbow', toHit: 4, damage: [{ dice: '1d6+2', type: 'piercing' }], range: 80 },
    ]);
    expect(monsterActions(compendium, 'ankheg').find((a) => a.id === 'acid_spray')).toEqual({
      kind: 'save',
      id: 'acid_spray',
      name: 'Acid Spray',
      ability: 'dex',
      dc: 12,
      damage: [{ dice: '4d6', type: 'acid' }],
      onSuccess: 'half',
      conditions: [],
      limit: { recharge: 6 },
      // A área do alvo, para o gabarito no mapa (nota 0099).
      area: { shape: 'line', length: 30, width: 5 },
    });
    expect(monsterActions(compendium, 'nao_existe')).toEqual([]);
  });
});

describe('monsterBlock', () => {
  it('publishes spell details and actual NPC casting numbers without inventing slot pools', () => {
    const block = monsterBlock(loadSrdCompendium(), 'mage');
    const entry = block?.spells.find(spell => spell.spellId === 'fireball');
    expect(entry).toMatchObject({
      level: 4,
      use: { id: 'spell_fireball', perDay: 2 },
      casting: { saveDc: 14 },
      effectPreview: { initialParts: [0], area: { shape: 'sphere', radius: 20 } },
      presentation: { level: 3, school: 'evocation', resolutions: [{ kind: 'save', saveAbility: 'dex' }] },
    });
    expect(entry?.presentation?.body).toContain('Fire damage');
    expect(entry?.presentation?.classNames).toEqual(expect.arrayContaining(['Sorcerer', 'Wizard']));
    expect(entry?.presentation?.definition).toBeUndefined();
    expect(entry?.presentation?.effectDeclarations).toMatchObject([{ kind: 'save', ability: 'dex' }]);
  });
  it('projects explicit component exceptions and structured target counts', () => {
    const block = monsterBlock(loadSrdCompendium(), 'adult_red_dragon');
    const fireball = block?.spells.find(spell => spell.spellId === 'fireball');
    expect(fireball?.presentation).toMatchObject({ components: 'V, S', target: 'Esfera de 20 ft de raio' });
    expect(fireball?.presentation?.materials).toBeUndefined();
    const scorchingRay = block?.spells.find(spell => spell.spellId === 'scorching_ray');
    expect(scorchingRay?.presentation?.target).toMatch(/ataques?/);
    expect(fireball?.presentation).toMatchObject({areaDescription:'Esfera: 20 ft de raio',targetParts:[{kind:'save',mode:'targets'}]});
    expect(scorchingRay?.presentation?.targetParts?.[0]).toMatchObject({mode:'attacks',base:3,perSlot:1});
    expect(scorchingRay?.presentation?.targetParts?.[0]?.effective).toBeGreaterThanOrEqual(3);
  });

  it('gives the whole stat block with modifiers and saves', () => {
    const block = monsterBlock(loadSrdCompendium(), 'adult_red_dragon');
    expect(block?.abilities).toMatchObject({ str: { modifier: 8, save: 8 }, dex: { modifier: 0, save: 6 } });
    expect(block?.spells.find((s) => s.spellId === 'fireball')).toMatchObject({ name: 'Fireball', structured: true, use: { id: 'spell_fireball', perDay: 1 } });
    expect(block?.creature.traits.map((t) => t.id)).toContain('legendary_resistance');
    expect(block?.defenses?.immunities).toContain('Fogo');
    expect(block?.defenses?.senseEntries.some(entry => entry.feet > 0)).toBe(true);
    expect(block?.skillEntries).toHaveLength(18);
    expect(block?.skillEntries?.find(entry => entry.key === 'perception')).toMatchObject({ ability: 'wis', passive: block?.creature.passivePerception });
    expect(block?.skillEntries?.find(entry => entry.key === 'athletics')).toMatchObject({ ability: 'str', bonus: block?.creature.skills.athletics ?? 8 });
    expect(monsterBlock({ creatures: [], spells: [] }, 'x')).toBeNull();
  });
});


it('publishes exact-id NPC capabilities without changing normal searches', () => {
  const compendium = loadSrdCompendium();
  expect(searchItems(compendium, 'id:potion_of_healing')).toHaveLength(1);
  expect(searchItems(compendium, 'id:potion_of_healing')[0]?.npcCapabilities).toContainEqual({ variantId: 'healing', healing: true, defense: false });
  expect(searchItems(compendium, 'id:ring_of_protection')[0]?.npcCapabilities).toEqual([{ healing: false, defense: true, saveBonus: true }]);
  expect(searchItems(compendium, 'id:rope')[0]?.npcCapabilities).toBeUndefined();
  expect(searchItems(compendium, 'id:unknown')).toEqual([]);
});


it('derives effective NPC defenses without mutating the published statblock', () => {
  const compendium = loadSrdCompendium();
  const token: Token = {
    id: '00000000-0000-4000-8000-000000000001', mapId: '00000000-0000-4000-8000-000000000002', name: 'Goblin', position: { x: 0, y: 0 }, size: 'small', monsterId: 'goblin_warrior', image: null, ownerIds: [], characterId: null,
    hp: { max: 10, damage: 0, temp: 0 }, conditions: { active: [], exhaustion: 0 }, spellEffects: [], concentration: null, uses: { spent: {}, lair: false },
    visionFeet: null, visionMode: null, visionStatuses: [], rotation: 0, elevation: 0, hidden: false, dead: false, summon: null, form: null, shift: null, mounted: null, underwater: false, resized: null,
    npcInventory: { revision: 1, inventory: { items: [{ instanceId: 'ring', itemId: 'ring_of_protection', quantity: 1, equipped: true, attuned: true }], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } }, defensiveItemIds: ['ring'] },
  };
  const original = monsterBlock(compendium, 'goblin_warrior')?.creature.ac;
  expect(original).toBeDefined();
  const effective = npcDefenseView(compendium, token);
  expect(effective).toMatchObject({ baseAc: original, ac: (original ?? 0) + 1 });
  expect(effective?.reminders).toContain('Acessório defensivo adicional: Ring of Protection');
  expect(effective?.acBreakdown).toEqual([
    { label: 'CA do bloco', value: original, kind: 'base' },
    { label: 'Ring of Protection', value: 1, kind: 'bonus' },
  ]);
  const adjusted: Token = { ...token, conditions: { active: [], exhaustion: 1 }, spellEffects: [{ id: '00000000-0000-4000-8000-000000000003', name: 'Spell', effects: [{ type: 'minimum_ac', value: 20 }, { type: 'grant_speed', speed: 'fly', value: 60 }, { type: 'flat_bonus', target: 'speed.walk', value: 10 }] }] };
  const changed = npcDefenseView(compendium, adjusted);
  expect(changed?.ac).toBe(20);
  expect(changed?.acBreakdown?.at(-1)).toEqual({ label: 'Spell (mínimo 20)', value: 20 - ((original ?? 0) + 1), kind: 'minimum' });
  expect(changed?.acBreakdown?.reduce((sum, entry) => sum + entry.value, 0)).toBe(changed?.ac);
  expect(changed?.speed).toMatchObject({ walk: 35, fly: 55 });
  const withSpecialSpeeds = { ...compendium, creatures: compendium.creatures.map(creature => creature.id === 'goblin_warrior' ? { ...creature, speed: { ...creature.speed, swim: 20, burrow: 15 } } : creature) };
  expect(npcDefenseView(withSpecialSpeeds, adjusted)?.speed).toMatchObject({ walk: 35, fly: 55, swim: 15, burrow: 10 });
  const grappled = npcDefenseView(withSpecialSpeeds, { ...adjusted, conditions: { ...adjusted.conditions, active: [{ condition: 'grappled' }] } });
  expect(grappled?.speed).toMatchObject({ walk: 0, swim: 0, burrow: 0 });
  expect(changed?.senseEntries).toContainEqual({ sense: 'darkvision', feet: 60 });
  const blinded = npcDefenseView(compendium, { ...adjusted, conditions: { ...adjusted.conditions, active: [{ condition: 'blinded' }] } });
  expect(blinded?.senseEntries).not.toContainEqual({ sense: 'darkvision', feet: 60 });
  const dead = npcDefenseView(compendium, { ...adjusted, dead: true });
  expect(dead?.speed?.walk).toBe(0);
  expect(dead?.senseEntries).toEqual([]);
  expect(effective?.resolved?.key).toBe(npcBlockKey(token));
  expect(effective?.resolved?.block.creature.id).toBe('goblin_warrior');
  const shape = monsterBlock(compendium, 'wolf')?.creature;
  const own = monsterBlock(compendium, 'goblin_warrior')?.creature;
  const shapeSize = shape?.size[0];
  if (!shape || !own || !shapeSize) throw new Error('Missing SRD creature fixture');
  const transformed: Token = { ...token, size: shapeSize, form: {
    monsterId: shape.id, name: shape.name, source: { featureId: 'test_form' }, sourceName: 'Test form',
    keepItems: false, keepMental: true, spells: false,
  } };
  const resolved = npcDefenseView(compendium, transformed)?.resolved;
  expect(resolved?.key).toBe(npcBlockKey(transformed));
  expect(resolved?.formLabel).toBe(shape.name);
  expect(resolved?.block.creature.abilities.str).toBe(shape.abilities.str);
  expect(resolved?.block.creature.abilities.int).toBe(own.abilities.int);
  expect(resolved?.block.creature.hp).toEqual(own.hp);
  expect(resolved?.block.creature.size).toEqual([transformed.size]);
  expect(resolved?.actions.map(action => action.id)).toEqual(monsterActions(compendium, shape.id).map(action => action.id));
  const injured: Token = { ...transformed, hp: { max: 8, damage: 2, temp: 1 } };
  expect(npcBlockKey(injured)).toBe(npcBlockKey(transformed));
  expect(npcBlockKey(transformed)).not.toBe(npcBlockKey(token));
  if (!transformed.form) throw new Error('Missing transformed token form');
  expect(npcDefenseView(compendium, { ...transformed, form: { ...transformed.form, monsterId: 'missing_form' } })?.resolved).toBeUndefined();

  const shifting = compendium.creatures.find(creature => shapeShiftOf(creature)?.shift.forms.some(form => form.noActions));
  if (!shifting) throw new Error('SRD fixture without a no-actions form');
  const definition = shapeShiftOf(shifting);
  const variant = definition?.shift.forms.find(form => form.noActions);
  if (!definition || !variant) throw new Error('Missing no-actions form');
  const shifted: Token = { ...token, monsterId: shifting.id, shift: { formId: variant.id, size: token.size }, size: variant.size ?? token.size };
  const variantBlock = npcDefenseView(compendium, shifted)?.resolved;
  expect(variantBlock?.formLabel).toBe(variant.name);
  expect(variantBlock?.block.creature.actions.map(action => action.id)).toEqual([definition.actionId]);
  expect(variantBlock?.actions).toEqual([]);
  if (variant.speed) expect(variantBlock?.block.creature.speed).toEqual(variant.speed);

  expect(monsterBlock(compendium, 'goblin_warrior')?.creature.ac).toBe(original);
  expect(npcDefenseView(compendium, { ...token, npcInventory: { revision: 2, inventory: { items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } } } })?.ac).toBe(original);
});


it('publishes supported NPC weapon modes and ammunition', () => {
  const compendium = loadSrdCompendium();
  expect(searchItems(compendium, 'id:shortbow')[0]?.npcCapabilities?.[0]?.weapon).toEqual({ versatile: false, range: { normal: 80, long: 320 }, ammunition: 'arrows' });
  expect(searchItems(compendium, 'id:spear')[0]?.npcCapabilities?.[0]?.weapon).toMatchObject({ versatile: true, reach: 5, range: { normal: 20, long: 60 }, thrown: true });
});


it('publishes magical NPC weapon capabilities for the selected base and variant', () => {
  const compendium = loadSrdCompendium();
  const plus = searchItems(compendium, 'id:weapon_plus')[0]?.npcCapabilities;
  expect(plus?.find(c => c.baseItemId === 'shortbow' && c.variantId === 'plus_2')?.weapon).toMatchObject({ ammunition: 'arrows', attackBonus: 2, damageBonus: 2 });
  expect(searchItems(compendium, 'id:frost_brand')[0]?.npcCapabilities?.find(c => c.baseItemId === 'scimitar')?.weapon).toMatchObject({ requiresAttunement: true, manual: true });
  expect(searchItems(compendium, 'id:energy_bow')[0]?.npcCapabilities).toBeUndefined();
});


it('publishes NPC armor formulas and shield enhancement without treating them as additive accessories', () => {
  const compendium = loadSrdCompendium();
  expect(searchItems(compendium, 'id:chain_shirt')[0]?.npcCapabilities?.[0]?.armor).toMatchObject({ category: 'medium', base: 13, dexterity: true, dexCap: 2 });
  expect(searchItems(compendium, 'id:shield_plus')[0]?.npcCapabilities?.find(c => c.variantId === 'plus_3' && c.baseItemId === 'shield')?.armor).toMatchObject({ category: 'shield', bonus: 5 });
  expect(searchItems(compendium, 'id:adamantine_armor')[0]?.npcCapabilities).toBeUndefined();
});

it('publishes unconditional save bonuses separately from defense effects', () => {
  const compendium = loadSrdCompendium();
  expect(searchItems(compendium, 'id:stone_of_good_luck')[0]?.npcCapabilities?.[0]?.saveBonus).toBe(true);
  expect(searchItems(compendium, 'id:mantle_of_spell_resistance')[0]?.npcCapabilities?.some(c => c.saveBonus)).not.toBe(true);
});

it('publishes NPC spell costs and charge recovery separately from attunement-restricted casting', () => {
  const compendium = loadSrdCompendium();
  const wand = searchItems(compendium, 'id:wand_of_magic_missiles')[0]?.npcCapabilities?.[0];
  expect(wand?.charges).toMatchObject({ max: 7, regain: '1d6+1' });
  expect(wand?.casting?.spells[0]?.choices).toEqual([{ charges: 1, level: 1 }, { charges: 2, level: 2 }, { charges: 3, level: 3 }]);
  const restricted = searchItems(compendium, 'id:wand_of_fireballs')[0]?.npcCapabilities?.[0];
  expect(restricted?.charges?.max).toBe(7);
  expect(restricted?.casting?.requiresSpellcaster).toBe(true);
  expect(searchItems(compendium, 'id:staff_of_fire')[0]?.npcCapabilities?.[0]?.casting).toBeUndefined();
});

it('publishes restoration only for a bounded homebrew definition, not from the item name', () => {
  const compendium = loadSrdCompendium();
  const definition = DraftItemDefinitionSchema.parse({ id: 'homebrew_restore', name: 'Restoration', kind: 'magic_item',
    category: 'potion', rarity: 'rare', activation: 'carried', consumable: true,
    use: { targets: 'one', parts: [{ kind: 'restore', conditions: ['poisoned'], exhaustion: true }] } });
  expect(searchItems({ ...compendium, items: [...compendium.items, definition] }, 'id:homebrew_restore')[0]?.npcCapabilities)
    .toEqual([{ healing: false, defense: false, restoration: true }]);
  expect(searchItems(compendium, 'id:elixir_of_health')[0]?.npcCapabilities?.some(c => c.restoration)).not.toBe(true);
});

it('advertises new homebrew passive capabilities separately from defense and saves', () => {
  const compendium = loadSrdCompendium();
  const definition = DraftItemDefinitionSchema.parse({ id: 'homebrew_passive', name: 'Charm', kind: 'magic_item',
    category: 'wondrous', rarity: 'uncommon', activation: 'equipped',
    effects: [{ type: 'flat_bonus', target: 'initiative', value: 2 }, { type: 'immunity', condition: 'poisoned' }] });
  expect(searchItems({ ...compendium, items: [...compendium.items, definition] }, 'id:homebrew_passive')[0]?.npcCapabilities)
    .toEqual([{ healing: false, defense: false, passive: true }]);
  expect(searchItems(compendium, 'id:ring_of_protection')[0]?.npcCapabilities?.some(c => c.passive)).not.toBe(true);
});

describe('spellCatalog', () => {
  it('returns only spells from the requested circle, including read-only display data', () => {
    const data = loadSrdCompendium();
    const levelOne = spellCatalog(data, 1);
    expect(levelOne.every(spell => spell.level === 1)).toBe(true);
    expect(levelOne.find(spell => spell.id === 'healing_word')).toMatchObject({ name: 'Healing Word', castingTime: 'Bonus Action', level: 1 });
    expect(levelOne.some(spell => spell.id === 'poison_spray')).toBe(false);
    expect(spellCatalog(data, 0).some(spell => spell.id === 'poison_spray')).toBe(true);
  });
});
