import type { Ability } from '../schemas/common';
import type { Effect } from '../schemas/effect';

/**
 * Os padrões de traços, reações e efeitos diretos dos monstros (nota 0148):
 * pelo nome da entrada e um texto de apoio, os mesmos da curadoria de
 * `srd-source/tools/import_monsters.py`. No texto colado, valem como
 * sugestão: o editor mostra para o usuário revisar.
 */

type Json = Record<string, unknown>;
type Build<T> = T | ((m: RegExpMatchArray) => T);
export type Pattern<T> = [Build<T>, RegExp];

const ABILITY_NAMES: Record<string, Ability> = { Strength: 'str', Dexterity: 'dex', Constitution: 'con', Intelligence: 'int', Wisdom: 'wis', Charisma: 'cha' };
const CHECKS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const g = (m: RegExpMatchArray, i: number): string => m[i] ?? '';
const num = (m: RegExpMatchArray, i: number): number => Number(m[i]);

const CORROSIVE_WEAPON = {
  type: 'contact_damage',
  on: 'hit',
  note: 'Corrosive Form: munição não mágica é destruída; arma não mágica sofre -1 cumulativo nos ataques (destruída em -5; Mending remove)',
} as const;
const ALL_CHECKS_DIS = CHECKS.map((a) => ({ type: 'disadvantage', target: `check.${a}`, note: 'Na luz do sol' }));

export function build<T>(b: Build<T>, m: RegExpMatchArray): T {
  return typeof b === 'function' ? (b as (m: RegExpMatchArray) => T)(m) : b;
}

/** Efeitos passivos de traços: (efeitos, texto de apoio). Vários pares: vale o primeiro que bate. */
export const TRAIT_EFFECTS: Record<string, Pattern<Json[]>[]> = {
  'Loathsome Limbs': [
    [
      [{ type: 'severed_limb', monsterId: 'troll_limb', damageType: 'slashing', min: 15, note: '1 nível de Exaustão por membro perdido; os membros crescem de novo quando recupera PV' }],
      /If the troll ends any turn Bloodied and took 15\+ Slashing damage during that turn, one of the troll's limbs is severed/,
    ],
  ],
  'Magic Resistance': [[[{ type: 'advantage', target: 'save.all', when: { against: { source: 'magic' } } }], /^The [\w -]+ has Advantage on saving throws against spells and other magical effects\.$/]],
  'Greater Magic Resistance': [
    [
      [
        { type: 'd20_rule', rule: 'auto_success', target: 'save.all', when: { against: { source: 'magic' } } },
        { type: 'attacks_against', mode: 'miss', when: { attackKind: 'spell' } },
      ],
      /^The [\w -]+ automatically succeeds on saving throws against spells and other magical effects, and the attack rolls of spells automatically miss it\./,
    ],
  ],
  Invisibility: [[[{ type: 'condition', condition: 'invisible' }], /has the Invisible condition\.$/]],
  'Sunlight Sensitivity': [[[{ type: 'disadvantage', target: 'attack.all', note: 'Na luz do sol' }, ...ALL_CHECKS_DIS], /^While in sunlight, the [\w -]+ has Disadvantage on ability checks and attack rolls\.$/]],
  'Light Sensitivity': [[[{ type: 'disadvantage', target: 'attack.all', note: 'Na Luz Plena' }], /^While in Bright Light, the [\w -]+ has Disadvantage on attack rolls\.$/]],
  Evasion: [[[{ type: 'evasion', ability: 'dex' }], /^If the [\w -]+ is subjected to an effect that allows it to make a Dexterity saving throw to take only half damage, /]],
  'Pack Tactics': [
    [
      [{ type: 'advantage', target: 'attack.all', when: { allyNearTarget: true } }],
      /^The [\w -]+ has Advantage on (?:an attack roll|attack rolls) against a creature if at least one of the [\w -]+'s allies is within 5 feet of the creature and the ally doesn't have the Incapacitated condition\.$/,
    ],
  ],
  'Blood Frenzy': [[[{ type: 'advantage', target: 'attack.all', when: { targetInjured: true } }], /^The [\w -]+ has Advantage on attack rolls against any creature that doesn't have all its Hit Points\.$/]],
  'Bloodied Frenzy': [
    [
      [
        { type: 'advantage', target: 'attack.all', when: { bloodied: true } },
        { type: 'advantage', target: 'save.all', when: { bloodied: true } },
      ],
      /^While Bloodied, the [\w -]+ has Advantage on attack rolls and saving throws\.$/,
    ],
  ],
  'Bloodied Fury': [
    [[{ type: 'advantage', target: 'attack.melee', when: { bloodied: true } }], /^The [\w -]+ has Advantage on melee attack rolls while it is Bloodied\.$/],
    [[{ type: 'advantage', target: 'attack.all', when: { bloodied: true } }], /^While Bloodied, the [\w -]+ has Advantage on attack rolls\.$/],
  ],
  'Blurred Form': [[[{ type: 'attacks_against', mode: 'disadvantage', when: { not: { hasCondition: 'incapacitated' } } }], /^Attack rolls against the [\w -]+ are made with Disadvantage unless the [\w -]+ has the Incapacitated condition\.$/]],
  'Reflective Carapace': [
    [
      [{ type: 'spell_reflection', spellIds: ['magic_missile'], rangedSpellAttacks: true, die: 6, reflectOn: 6 }],
      /^If the [\w -]+ is targeted by a Magic Missile spell or a spell that requires a ranged attack roll, roll 1d6\. On a 1-5, the [\w -]+ is unaffected\. On a 6, /,
    ],
  ],
  'Acid Absorption': [[[{ type: 'damage_absorption', damageType: 'acid' }], /^Whenever the [\w -]+ is subjected to Acid damage, it takes no damage and instead regains a number of Hit Points equal to the Acid damage dealt\.$/]],
  'Fire Absorption': [[[{ type: 'damage_absorption', damageType: 'fire' }], /^Whenever the [\w -]+ is subjected to Fire damage, it regains a number of Hit Points equal to the Fire damage dealt\.$/]],
  'Lightning Absorption': [[[{ type: 'damage_absorption', damageType: 'lightning' }], /^Whenever the [\w -]+ is subjected to Lightning damage, it regains a number of Hit Points equal to the Lightning damage dealt\.$/]],
  'Undead Fortitude': [
    [
      [{ type: 'zero_hp_save', ability: 'con', dc: 5, unlessDamageTypes: ['radiant'], unlessCritical: true }],
      /^If damage reduces the [\w -]+ to 0 Hit Points, it makes a Constitution saving throw \(DC 5 plus the damage taken\) unless the damage is Radiant or from a Critical Hit\. On a successful save, the [\w -]+ drops to 1 Hit Point instead\.$/,
    ],
  ],
  'Aversion to Fire': [
    [
      [{ type: 'on_damage', damageTypes: ['fire'], effects: [{ type: 'disadvantage', target: 'attack.all' }, ...CHECKS.map((a) => ({ type: 'disadvantage', target: `check.${a}` }))] }],
      /^If the [\w -]+ takes Fire damage, it has Disadvantage on attack rolls and ability checks until the end of its next turn\.$/,
    ],
  ],
  Freeze: [
    [
      [{ type: 'on_damage', damageTypes: ['cold'], effects: [{ type: 'reminder', on: 'turn_start', note: 'Deslocamento 20 ft menor neste turno' }] }],
      /^If the [\w -]+ takes Cold damage, its Speed decreases by 20 feet until the end of its next turn\.$/,
    ],
  ],
  Swarm: [[[{ type: 'no_healing' }], /The swarm can't regain Hit Points or gain Temporary Hit Points\.$/]],
  'Corrosive Form': [
    [
      [{ type: 'contact_damage', on: 'melee_hit', dice: '1d8', damageType: 'acid' }, CORROSIVE_WEAPON],
      /^A creature that hits the [\w -]+ with a melee attack roll takes 4 \(1d8\) Acid damage\. Nonmagical ammunition is destroyed immediately after hitting/,
    ],
    [[CORROSIVE_WEAPON], /^Nonmagical ammunition is destroyed immediately after hitting the [\w -]+ and dealing any damage\. Any nonmagical weapon takes a cumulative -1 penalty/],
  ],
  'Fire Aura': [
    [
      (m) => [
        {
          type: 'aura',
          radius: num(m, 2),
          on: 'owner_turn_end',
          damage: [{ dice: g(m, 3), type: 'fire' }],
          ...(m[4] ? { notWhileIncapacitated: true } : {}),
          ...(m[1] ? { note: 'Só as criaturas que ele escolher: descarte as outras propostas' } : {}),
        },
      ],
      /^At the end of each of the [\w -]+'s turns, each creature (of the [\w -]+'s choice )?in a (\d+)-foot Emanation originating from the [\w -]+ takes \d+ \((\d+d\d+)\) Fire damage( unless the [\w -]+ has the Incapacitated condition)?/,
    ],
  ],
  'Heat Aura': [
    [
      (m) => [{ type: 'aura', radius: num(m, 1), on: 'owner_turn_end', damage: [{ dice: g(m, 2), type: 'fire' }] }],
      /^At the end of each of the [\w -]+'s turns, each creature in a (\d+)-foot Emanation originating from the [\w -]+ takes \d+ \((\d+d\d+)\) Fire damage\.$/,
    ],
  ],
  'Fear Aura': [
    [
      (m) => [{ type: 'aura', radius: num(m, 1), on: 'turn_start', save: { ability: 'wis', dc: num(m, 2) }, conditions: ['frightened'], immuneOnSuccess: true, enemiesOnly: true, notWhileIncapacitated: true }],
      /^The [\w -]+ emanates an aura in a (\d+)-?foot Emanation while it doesn't have the Incapacitated condition\. Wisdom Saving Throw: DC (\d+), any enemy that starts its turn in the aura\. Failure: The target has the Frightened condition until the start of its next turn\. Success: The target is immune to this [\w -]+'s aura for 24 hours\.$/,
    ],
  ],
  Stench: [
    [
      (m) => [{ type: 'aura', radius: num(m, 2), on: 'turn_start', save: { ability: 'con', dc: num(m, 1) }, conditions: ['poisoned'], ...(m[3] ? { immuneOnSuccess: true } : {}) }],
      /^Constitution Saving Throw: DC (\d+), any creature that starts its turn in a (\d+)-foot Emanation originating from the [\w -]+\. Failure: The target has the Poisoned condition until the start of its next turn\.( Success: The target is immune)?/,
    ],
  ],
  Gibbering: [
    [
      (m) => [
        {
          type: 'aura',
          radius: num(m, 2),
          on: 'turn_start',
          save: { ability: 'wis', dc: num(m, 1) },
          notWhileIncapacitated: true,
          note: 'Na falha, role 1d8: 1-4, nada neste turno; 5-6, sem ação nem Ação Bônus e todo o movimento numa direção aleatória; 7-8, ataque corpo a corpo numa criatura aleatória ao alcance (ou nada)',
        },
      ],
      /^The [\w -]+ babbles incoherently while it doesn't have the Incapacitated condition\. Wisdom Saving Throw: DC (\d+), any creature that starts its turn within (\d+) feet of the [\w -]+ while it is babbling\./,
    ],
  ],
  'Vile Appearance': [
    [
      (m) => [
        { type: 'aura', radius: num(m, 2), on: 'turn_start', save: { ability: 'wis', dc: num(m, 1) }, conditions: ['frightened'], immuneOnSuccess: true, note: 'Só Bestas e Humanoides que veem a forma verdadeira da bruxa' },
      ],
      /^Wisdom Saving Throw: DC (\d+), any Beast or Humanoid that starts its turn within (\d+) feet of the [\w -]+ and can see the [\w -]+'s true form\. Failure: The target has the Frightened condition until the start of its next turn\. Success: The target is immune/,
    ],
  ],
  'Death Burst': [
    [
      (m) => [
        { type: 'aura', radius: num(m, 3), on: 'owner_death', save: { ability: ABILITY_NAMES[g(m, 1)], dc: num(m, 2) }, damage: [{ dice: g(m, 4), type: g(m, 5).toLowerCase() }], onSuccess: 'half' },
      ],
      /^The [\w -]+ explodes when it dies\. (\w+) Saving Throw: DC (\d+), each creature in a (\d+)-foot Emanation originating from the [\w -]+\. Failure: \d+ \((\d+d\d+)\) (\w+) damage\. Success: Half damage\.$/,
    ],
  ],
  'Death Throes': [
    [
      (m) => [
        {
          type: 'aura',
          radius: num(m, 3),
          on: 'owner_death',
          save: { ability: ABILITY_NAMES[g(m, 1)], dc: num(m, 2) },
          damage: [
            { dice: g(m, 4), type: g(m, 5).toLowerCase() },
            { dice: g(m, 6), type: g(m, 7).toLowerCase() },
          ],
          onSuccess: 'half',
          note: 'Fora do Abismo, ele volta com todos os PV num lugar do Abismo',
        },
      ],
      /^The [\w -]+ explodes when it dies\. (\w+) Saving Throw: DC (\d+), each creature in a (\d+)-foot Emanation originating from the [\w -]+\. Failure: \d+ \((\d+d\d+)\) (\w+) damage plus \d+ \((\d+d\d+)\) (\w+) damage\. Success: Half damage\./,
    ],
  ],
  'Mucus Cloud': [
    [
      (m) => [{ type: 'aura', radius: num(m, 2), on: 'owner_turn_end', save: { ability: 'con', dc: num(m, 1) }, underwaterOnly: true }],
      /^While underwater, the [\w -]+ is surrounded by mucus\. Constitution Saving Throw: DC (\d+), each creature in a (\d+)-foot Emanation originating from the [\w -]+ at the end of the [\w -]+'s turn\./,
    ],
  ],
  'Aura of Authority': [
    [
      (m) => [
        {
          type: 'aura',
          radius: num(m, 1),
          on: 'passive',
          notWhileIncapacitated: true,
          effects: [
            { type: 'advantage', target: 'attack.all' },
            { type: 'advantage', target: 'save.all' },
          ],
        },
      ],
      /^While in a (\d+)-foot Emanation originating from the [\w -]+, the [\w -]+ and its allies have Advantage on attack rolls and saving throws, provided the [\w -]+ doesn't have the Incapacitated condition\.$/,
    ],
  ],
  'Barbed Hide': [
    [
      [{ type: 'contact_damage', on: 'grapple_turn_start', dice: '1d10', damageType: 'piercing' }],
      /^At the start of each of its turns, the [\w -]+ deals 5 \(1d10\) Piercing damage to any creature it is grappling or any creature grappling it\.$/,
    ],
  ],
  Regeneration: [
    ...[15, 5].map(
      (value): Pattern<Json[]> => [
        [{ type: 'turn_start_heal', value, bloodiedOnly: false, fromZero: true, suppressedBy: ['acid', 'fire'] }],
        new RegExp(
          `^The [\\w -]+ regains ${String(value)} Hit Points at the start of each of its turns\\. If the [\\w -]+ takes Acid or Fire damage, this trait doesn't function on the [\\w -]+'s next turn\\. The [\\w -]+ dies only if it starts its turn with 0 Hit Points and doesn't regenerate\\.$`,
        ),
      ],
    ),
    [[{ type: 'turn_start_heal', value: 10, bloodiedOnly: false }], /^The [\w -]+ regains 10 Hit Points at the start of each of its turns if it has at least 1 Hit Point\.$/],
  ],
  Berserk: [
    [
      [{ type: 'turn_start_roll', id: 'berserk', name: 'Berserk', dice: '1d6', min: 6, when: { bloodied: true }, note: 'Ataca a criatura mais próxima que vê; sem ninguém ao alcance, um objeto' }],
      /^Whenever the [\w -]+ starts its turn Bloodied, roll 1d6\. On a 6, the [\w -]+ goes berserk\./,
    ],
  ],
};

const WEAPON_NOTE = 'Só segurando uma arma';

/** Reações dos monstros (nota 0095): o que o mestre usa depois, na entrada do chat. */
export const REACTIONS: Record<string, Pattern<Json>> = {
  Parry: [
    (m) => ({ trigger: 'melee_hit', acBonus: num(m, 1), note: WEAPON_NOTE }),
    /^Trigger: The [\w -]+ is hit by a melee attack roll while holding a weapon\. Response: The [\w -]+ adds (\d) to its AC against that attack, possibly causing it to miss\.$/,
  ],
  Riposte: [
    (m) => ({ trigger: 'melee_hit', acBonus: num(m, 1), then: { actionId: 'rapier', onlyOnMiss: true }, note: WEAPON_NOTE }),
    /^Trigger: The [\w -]+ is hit by a melee attack roll while holding a weapon\. Response: The [\w -]+ adds (\d) to its AC against that attack, possibly causing it to miss\. On a miss, the [\w -]+ makes one Rapier attack against the triggering creature if within range\.$/,
  ],
  Protection: [
    { trigger: 'ally_hit', range: 5, acBonus: 5, untilNextTurn: true, note: 'Só em quem usa o amuleto do guardião' },
    /^Trigger: An attack roll hits the wearer of the guardian's amulet while the wearer is within 5 feet of the guardian\. Response: The wearer gains a \+5 bonus to AC, including against the triggering attack/,
  ],
  'Whirlwind of Sand': [
    { trigger: 'hit', acBonus: 2, note: 'Teleporta até 60 ft; quem ela escolher a até 5 ft do destino fica Cego até o fim do próximo turno dela (o mestre aplica)' },
    /^Trigger: The [\w -]+ is hit by an attack roll\. Response: The [\w -]+ adds 2 to its AC against the attack, possibly causing the attack to miss, and the [\w -]+ teleports up to 60 feet/,
  ],
  'Protective Magic': [
    { trigger: 'hit', acBonus: 5, untilNextTurn: true, counterspell: true, note: 'Shield (também contra Magic Missile)' },
    /^The [\w -]+ casts Counterspell or Shield in response to the spell's trigger/,
  ],
  'Reflexive Antennae': [{ trigger: 'hit', then: { actionId: 'antennae' } }, /^Trigger: An attack roll hits the [\w -]+\. Response: The [\w -]+ uses Antennae\.$/],
  'Burst of Ingenuity': [
    { trigger: 'roll', range: 30, rollBonus: 2 },
    /^Trigger: The [\w -]+ or another creature within 30 feet makes an ability check or a saving throw\. Response: The [\w -]+ adds 2 to the roll\.$/,
  ],
};

/** Efeitos diretos de uma ação (nota 0097). */
export const BOOSTS: Record<string, Pattern<Json>> = {
  'War Cry': [
    { target: 'self_or_other', tempHp: '2d10+5', effects: [{ type: 'advantage', target: 'attack.all' }], until: 'turn_start', note: 'Em quem pode ver ou ouvir o gigante' },
    /^The [\w -]+ or one creature of its choice that can see or hear it gains 16 \(2d10 \+ 5\) Temporary Hit Points and has Advantage on attack rolls until the start of the [\w -]+'s next turn\.$/,
  ],
  'Shimmering Shield': [
    { target: 'self_or_other', range: 60, tempHp: '3d6', effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }], until: 'turn_end' },
    /^The [\w -]+ targets itself or one creature it can see within 60 feet of itself\. The target gains 10 \(3d6\) Temporary Hit Points, and its AC increases by 2 until the end of the [\w -]+'s next turn\./,
  ],
  Vanish: [
    { target: 'self', conditions: ['invisible'], note: 'Acaba ao atacar, ao usar Consume Life ou com o fim da Concentração (o mestre tira)' },
    /^The wisp and its light have the Invisible condition until the wisp's Concentration ends on this effect/,
  ],
  'Psychic Drain': [
    { target: 'other', range: 30, selfHeal: '1d10', then: { actionId: 'consume_memories' }, note: 'Só com alguma criatura Enfeitiçada ou Agarrada pelo aboleth' },
    /^If the aboleth has at least one creature Charmed or Grappled, it uses Consume Memories and regains 5 \(1d10\) Hit Points\.$/,
  ],
  Rampage: [
    (m) => ({ target: 'other', then: { actionId: g(m, 1).toLowerCase() }, note: 'Logo depois de causar dano a quem já estava Sangrando; antes, move até metade do deslocamento' }),
    /^Immediately after dealing damage to a creature that (?:is|was) already Bloodied, the [\w -]+ (?:can )?moves? up to half its Speed, and it makes one (Rend|Bite) attack\.$/,
  ],
};

/** As ações que conjuram uma magia (nota 0096), com a ressalva em pt-BR (ou nenhuma). */
export const CAST_ACTIONS: Record<string, string | null> = {
  Beguile: null,
  Charm: null,
  'Divine Aid': null,
  'Dread Command': null,
  Etherealness: null,
  'Frightening Gaze': null,
  'Frightful Presence': null,
  Invisibility: 'Só em si mesmo',
  'Illusory Appearance': 'Dura 24 horas',
  'Magic of the Spider Queen': null,
  'Misty Step': null,
  Phantasms: 'Acaba se começar ou terminar o turno na Luz Plena',
  'Read Thoughts': null,
  Sleep: null,
  Slow: null,
  'Spiritual Weapon': null,
  "Unicorn's Blessing": 'Em outra criatura, pelo toque do chifre',
  'Ice Wall': null,
  'Fog Cloud': null,
  'Hellfire Spellcasting': null,
};
export const CHARM_NOTES: Record<string, string> = { charm_person: 'Dura 24 horas; o dano da Mordida do vampiro não encerra a magia, e o alvo não sabe que foi Enfeitiçado' };

export type { Effect };
