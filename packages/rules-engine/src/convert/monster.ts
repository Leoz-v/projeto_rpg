import { type Creature, CreatureSchema } from '../schemas/creature';
import { parseArea } from './areas';
import { BOOSTS, build, CAST_ACTIONS, CHARM_NOTES, REACTIONS, TRAIT_EFFECTS } from './monster-patterns';
import { abilityModifier, cleanLines, compactDice, diceAverage, flat, snake, splitList } from './text';

/**
 * Colar e converter um bloco de monstro (nota 0148): o texto de um bloco no
 * formato do SRD 5.2.1 vira os dados do monstro, com as mesmas regras de
 * `srd-source/tools/import_monsters.py` (um teste confere que os 330 blocos
 * do SRD chegam ao mesmo JSON, menos a curadoria presa a um monstro). O que o
 * texto não deixa ler vira um problema para o usuário revisar; o que só cabe
 * como texto fica na descrição, para o mestre.
 */

type Json = Record<string, unknown>;

/** Os nomes que o conversor procura no compêndio (o do SRD e o homebrew da mesa). */
export interface ConvertLookups {
  spellId: (name: string) => string | undefined;
  itemId: (name: string) => string | undefined;
}

export interface MonsterConversion {
  /** O monstro validado pelo schema, se o texto deu um. */
  creature: Creature | undefined;
  /** Os dados como lidos, antes do schema (para o formulário). */
  data: Json | undefined;
  /** O que o texto não deixou ler, ou não bateu com a conferência (o dano médio, os PV). */
  problems: string[];
  /** Erros do próprio texto publicado (a iniciativa, o XP): ficam como publicados. */
  errata: string[];
}

const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
const TYPES = ['Aberration', 'Beast', 'Celestial', 'Construct', 'Dragon', 'Elemental', 'Fey', 'Fiend', 'Giant', 'Humanoid', 'Monstrosity', 'Ooze', 'Plant', 'Undead'];
const ABILITY_NAMES: Record<string, string> = { Strength: 'str', Dexterity: 'dex', Constitution: 'con', Intelligence: 'int', Wisdom: 'wis', Charisma: 'cha' };
const SKILLS: Record<string, string> = {
  Acrobatics: 'acrobatics',
  'Animal Handling': 'animal_handling',
  Arcana: 'arcana',
  Athletics: 'athletics',
  Deception: 'deception',
  History: 'history',
  Insight: 'insight',
  Intimidation: 'intimidation',
  Investigation: 'investigation',
  Medicine: 'medicine',
  Nature: 'nature',
  Perception: 'perception',
  Performance: 'performance',
  Persuasion: 'persuasion',
  Religion: 'religion',
  'Sleight of Hand': 'sleight_of_hand',
  Stealth: 'stealth',
  Survival: 'survival',
};
const SKILL_ABILITY: Record<string, string> = {
  acrobatics: 'dex',
  animal_handling: 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  sleight_of_hand: 'dex',
  stealth: 'dex',
  survival: 'wis',
};
const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];
const CONDITIONS = ['blinded', 'charmed', 'deafened', 'exhaustion', 'frightened', 'grappled', 'incapacitated', 'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious'];
const SENSES = ['blindsight', 'darkvision', 'tremorsense', 'truesight'];
/** A tabela de ND do SRD 5.2.1 (p. 256): o ND (em fração decimal) → XP e bônus de proficiência. */
const CR_TABLE = new Map<number, [number, number]>([
  [0, [10, 2]],
  [0.125, [25, 2]],
  [0.25, [50, 2]],
  [0.5, [100, 2]],
  [1, [200, 2]],
  [2, [450, 2]],
  [3, [700, 2]],
  [4, [1100, 2]],
  [5, [1800, 3]],
  [6, [2300, 3]],
  [7, [2900, 3]],
  [8, [3900, 3]],
  [9, [5000, 4]],
  [10, [5900, 4]],
  [11, [7200, 4]],
  [12, [8400, 4]],
  [13, [10000, 5]],
  [14, [11500, 5]],
  [15, [13000, 5]],
  [16, [15000, 5]],
  [17, [18000, 6]],
  [18, [20000, 6]],
  [19, [22000, 6]],
  [20, [25000, 6]],
  [21, [33000, 7]],
  [22, [41000, 7]],
  [23, [50000, 7]],
  [24, [62000, 7]],
  [25, [75000, 8]],
  [26, [90000, 8]],
  [27, [105000, 8]],
  [28, [120000, 8]],
  [29, [135000, 8]],
  [30, [155000, 9]],
]);
const capitalizeWord = (s: string): string => (s[0]?.toUpperCase() ?? '') + s.slice(1);
const SECTIONS: Record<string, string | null> = { Traits: null, Actions: 'action', 'Bonus Actions': 'bonus_action', Reactions: 'reaction', 'Legendary Actions': 'legendary' };
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const NUM = `(${Object.keys(NUMBERS).join('|')})`;

const sizeAlt = SIZES.join('|');
const HEADER = new RegExp(`^((?:${sizeAlt})(?: or (?:${sizeAlt}))*) (?:Swarm of (${sizeAlt}) (Beasts|Undead)|(${TYPES.join('|')})(?: \\(([^)]+)\\))?), (.+)$`);
/** Nome de entrada: começa com letra maiúscula (uma tabela "1-4. The target..." é continuação). */
const ENTRY = /^([A-Z][\w'-]*(?: (?:[A-Z0-9][\w'-]*|of|the|and|to|in|a|on|or|from|with))*)(?: \(([^)]+)\))?\. (.+)$/;
const DAMAGE = new RegExp(`(\\d+)(?: \\(([\\dd +-]+)\\))? (${DAMAGE_TYPES.map((t) => capitalizeWord(t)).join('|')}) damage`, 'y');
const SPELL_LIST = /^(?:At Will|\d+\/Day(?: Each)?):/;
const capitalize = (s: string): string => (s[0]?.toUpperCase() ?? '') + s.slice(1);

/** O que se conhece de um texto publicado: o que é erro dele, não do conversor. */
class Notes {
  readonly problems: string[] = [];
  readonly errata: string[] = [];
  constructor(private readonly known: ReadonlySet<string>) {}
  problem(msg: string): void {
    this.problems.push(msg);
  }
  erratum(msg: string): void {
    if (this.known.has(msg)) this.errata.push(msg);
    else this.problems.push(msg);
  }
}

function parseCr(s: string): number {
  if (s.includes('/')) {
    const [a, b] = s.split('/').map(Number);
    return (a ?? 0) / (b ?? 1);
  }
  return Number(s);
}

function parseLimit(note: string | undefined): [Json | undefined, string | undefined] {
  if (note === undefined) return [undefined, undefined];
  let m = /^Recharge (\d)(?:-6)?$/.exec(note);
  if (m) return [{ recharge: Number(m[1]) }, undefined];
  if (note === 'Recharge after a Short or Long Rest') return [{ per: 'short_rest', count: 1 }, undefined];
  m = /^(\d+)\/Day(?:, or (\d+)\/Day in Lair)?(?:; (.+))?$/.exec(note);
  if (m) {
    const limit: Json = { per: 'day', count: Number(m[1]) };
    if (m[2]) limit.lairCount = Number(m[2]);
    return [limit, m[3]];
  }
  // Parênteses que não são limite (a forma do licantropo): ficam no nome.
  return [undefined, note];
}

/** `12 (2d6 + 5) Bludgeoning damage plus 3 (1d6) Fire damage` no início do texto. */
function parseDamageChain(s: string): [Json, number][] {
  const out: [Json, number][] = [];
  let pos = 0;
  for (;;) {
    DAMAGE.lastIndex = pos;
    const m = DAMAGE.exec(s);
    if (!m) break;
    const avg = Number(m[1]);
    const expr = m[2] ? compactDice(m[2]) : String(avg);
    out.push([{ dice: expr, type: (m[3] ?? '').toLowerCase() }, avg]);
    pos = m.index + m[0].length;
    if (s.startsWith(' plus ', pos)) {
      pos += ' plus '.length;
      continue;
    }
    break;
  }
  return out;
}

function checkDamage(notes: Notes, who: string, parsed: [Json, number][]): Json[] {
  for (const [dmg, avg] of parsed) {
    if (diceAverage(String(dmg.dice)) !== avg) notes.problem(`${who}: dano médio ${String(avg)} não bate com ${String(dmg.dice)}`);
  }
  return parsed.map(([d]) => d);
}

function conditionsIn(sentence: string): string[] {
  // O que acontece quando o monstro solta quem engoliu não é da falha.
  const s = sentence.split(/ If the [\w ]+? takes \d+/)[0] ?? '';
  return CONDITIONS.filter((c) => new RegExp(`\\b(?:has|have) the (?:\\w+ and )?${capitalize(c)}(?: and \\w+)? conditions?\\b`).test(s));
}

/** Textos em que a condição depende de algo que a mesa não resolve (nota 0065): ficam com o mestre. */
const IMPOSE_SKIP = /swallow|engulf|possess|demiplane|Hit Points or fewer|song ends|until the end of its turn\b/;
const IMPOSE_SKIP_SENTENCE = / moved \d+\+ feet|reduce[sd]? the target to 0|is reduced to 0|attach/;
const sentencesOf = (text: string): string[] => text.split(/(?<=\.) /);

/** As condições que o acerto ou a falha impõe na hora (nota 0065). */
function imposesIn(raw: string): Json[] {
  const text = raw.split(/ (?:Second Failure|Failure by 5 or More|Failure or Success):/)[0] ?? '';
  if (IMPOSE_SKIP.test(text)) return [];
  const out: Json[] = [];
  for (const sentence of sentencesOf(text)) {
    if (sentence.includes('Saving Throw') || sentence.includes('First Failure') || sentence.includes('is subjected to')) break;
    if (IMPOSE_SKIP_SENTENCE.test(sentence)) continue;
    const later = /^(?:Until the grapple ends|While (\w+)), the target (?:also )?has the (\w+)(?: and (\w+))? conditions?/.exec(sentence);
    if (later) {
      const anchor = (later[1] ?? 'Grappled').toLowerCase();
      for (const entry of out) {
        if ((entry.conditions as string[])[0] === anchor) entry.while = [...((entry.while as string[] | undefined) ?? []), ...[later[2], later[3]].filter((c): c is string => c !== undefined).map((c) => c.toLowerCase())];
      }
      continue;
    }
    const size = /^If (?:the )?target is (?:an? )?(\w+) or smaller(?: creature)?, /.exec(sentence);
    if (!(size || /^(?:\d|The target (?:has|is pushed|takes))/.test(sentence))) continue;
    const found = [...sentence.replace(/(, and (?:it|the target) has the )/g, '.$1').matchAll(/ha(?:s|ve) the (\w+)(?: and (\w+))? conditions?(?: \(escape DC (\d+)\))?([^.]*)/g)];
    const first = found[0];
    if (!first) continue;
    const conditions = [first[1], first[2]].filter((c): c is string => c !== undefined).map((c) => c.toLowerCase());
    if (!conditions.every((c) => CONDITIONS.includes(c) && c !== 'exhaustion')) continue;
    const entry: Json = { conditions };
    if (size) entry.maxSize = (size[1] ?? '').toLowerCase();
    if (first[3]) entry.escapeDc = Number(first[3]);
    const end = /^ until the (start|end) of (its|the [^,.]+?'s) next turn/.exec(first[4] ?? '');
    if (end) entry.end = `${end[2] === 'its' ? 'target' : 'actor'}_turn_${end[1] ?? ''}`;
    for (const m of found.slice(1)) {
      if ((m[4] ?? '').includes('until the grapple ends')) entry.while = [...((entry.while as string[] | undefined) ?? []), ...[m[1], m[2]].filter((c): c is string => c !== undefined).map((c) => c.toLowerCase())];
    }
    out.push(entry);
  }
  // A salvaguarda repetida no fim de cada turno, que o Host rola (nota 0144).
  if (text.includes('repeats the save at the end of each of its turns') || text.includes('At the end of each of its turns, the target repeats the save')) {
    for (const entry of out) entry.repeatSave = true;
  }
  return out;
}

/** A segunda falha (nota 0145). */
function staged(action: Json, text: string): void {
  const second = / Second Failure: The target has the (\w+) condition([^.]*)\.(.*)$/.exec(text);
  const imposes = (action.imposes as Json[] | undefined) ?? [];
  const final = (second?.[1] ?? '').toLowerCase();
  if (!second || imposes.length !== 1 || !CONDITIONS.includes(final)) return;
  const stage: Json = { need: 1, becomes: [final] };
  if ((second[2] ?? '').includes('repeats the save at the end of each of its turns')) stage.then = 'repeat';
  if ((second[3] ?? '').includes('ends for the target if it takes damage')) stage.endsOnDamage = true;
  const first = imposes[0] as Json;
  delete first.end;
  first.repeatSave = true;
  first.stage = stage;
  action.onFailConditions = [...(first.conditions as string[])];
}

function parseSpellcasting(notes: Notes, lookups: ConvertLookups, who: string, entry: Json, body: string): Json | undefined {
  const s = flat(body);
  const m = /using (\w+) as (?:the )?spellcasting ability(?: \(spell save DC (\d+)(?:, ([+-]\d+) to hit with spell attacks)?\))?:/.exec(s);
  const ability = m ? ABILITY_NAMES[m[1] ?? ''] : undefined;
  if (!m || !ability) {
    notes.problem(`${who}: Spellcasting sem atributo/CD reconhecidos`);
    return undefined;
  }
  const action: Json = { ...entry, kind: 'spellcasting', ability };
  if (m[2]) action.dc = Number(m[2]);
  if (m[3]) action.toHit = Number(m[3]);
  const spells: Json[] = [];
  const rest = s.slice(m.index + m[0].length);
  for (const lm of rest.matchAll(/(At Will|\d+\/Day(?: Each)?):\s*(.+?)(?=\s+(?:At Will|\d+\/Day(?: Each)?):|$)/g)) {
    const label = lm[1] ?? '';
    const uses = label === 'At Will' ? 'at_will' : { per: 'day', count: Number(label.split('/')[0]) };
    for (const raw of splitList(lm[2] ?? '', false)) {
      const nm = /^(.+?)(?: \((.+)\))?$/.exec(raw);
      const name = (nm?.[1] ?? raw).trim();
      const note = nm?.[2];
      const id = lookups.spellId(name);
      if (!id) {
        notes.problem(`${who}: magia desconhecida '${name}'`);
        continue;
      }
      const spell: Json = { spellId: id, uses };
      if (note !== undefined) {
        const lv = /^level (\d) version$/.exec(note);
        if (lv) spell.level = Number(lv[1]);
        else spell.note = note;
      }
      spells.push(spell);
    }
  }
  if (spells.length === 0) notes.problem(`${who}: Spellcasting sem magias`);
  action.spells = spells;
  return action;
}

/** A magia (ou as magias) que a ação conjura (nota 0096), com o atributo e a CD publicados. */
function parseCasts(notes: Notes, lookups: ConvertLookups, who: string, body: string): Json | undefined {
  const s = flat(body);
  const m = /\b(?:casts|uses Spellcasting to cast) (?:the )?(.+?)(?: spell)?(?: on (?:itself|that creature))?(?:, (?:requiring|using)|\. |$)/.exec(s);
  if (!m) {
    notes.problem(`${who}: magia da ação não reconhecida`);
    return undefined;
  }
  const spellOf = (raw: string, extra: Json = {}): Json | undefined => {
    const nm = /^(?:the )?(.+?)(?: \(level (\d) version\))?$/.exec(raw.trim());
    const name = (nm?.[1] ?? raw).trim();
    const id = lookups.spellId(name);
    if (!id) {
      notes.problem(`${who}: magia desconhecida '${name}'`);
      return undefined;
    }
    return { spellId: id, ...(nm?.[2] ? { level: Number(nm[2]) } : {}), ...extra };
  };
  let named = m[1] ?? '';
  // "casts Fireball (level 5 version) twice [...] It can replace one Fireball with Hold Monster (level 7 version) or Wall of Fire."
  const twice = named.endsWith(' twice');
  if (twice) named = named.slice(0, -' twice'.length);
  const spells = splitList(named.replace(/, or /g, ', ').replace(/ or /g, ', '), false)
    .map((raw) => spellOf(raw))
    .filter((x): x is Json => x !== undefined);
  if (twice) {
    const swap = /It can replace one (.+?) with (.+?)\.(?: |$)/.exec(s);
    if (!swap || spells.length !== 1 || lookups.spellId((swap[1] ?? '').trim()) !== spells[0]?.spellId) {
      notes.problem(`${who}: troca de magia não reconhecida`);
      return undefined;
    }
    spells.push(
      ...splitList((swap[2] ?? '').replace(/ or /g, ', '), false)
        .map((raw) => spellOf(raw, { replaces: true }))
        .filter((x): x is Json => x !== undefined),
    );
  }
  if (spells.length === 0) return undefined;
  const casts: Json = { spells, ...(twice ? { count: 2 } : {}) };
  const ab = /using (\w+) as the spellcasting ability/.exec(s);
  if (ab) {
    const ability = ABILITY_NAMES[ab[1] ?? ''];
    if (!ability) {
      notes.problem(`${who}: atributo de conjuração desconhecido`);
      return undefined;
    }
    casts.ability = ability;
  } else if (!s.includes('same spellcasting ability as Spellcasting') && !s.includes('uses Spellcasting')) {
    notes.problem(`${who}: ação que conjura sem atributo`);
    return undefined;
  }
  const dc = /spell save DC (\d+)/.exec(s);
  if (dc) casts.dc = Number(dc[1]);
  return casts;
}

/** Engolir (nota 0097): o tamanho, quantos, as condições, o dano por turno e a regurgitação. */
function parseSwallow(notes: Notes, who: string, body: string): Json | undefined {
  const s = flat(body);
  const size = /(Tiny|Small|Medium|Large|Huge) or smaller/.exec(s);
  const conds = /ha(?:s|ve) the (Blinded and Restrained|Restrained) conditions?/.exec(s);
  const digest = /takes \d+ \((\d+d\d+(?: \+ \d+)?)\) (\w+) damage(?: plus \d+ \((\d+d\d+)\) (\w+) damage)? at the (start|end) of (?:each of )?(?:the [\w -]+'s|its)/i.exec(s);
  const frog = /At the end of the [\w -]+'s next turn, the swallowed target takes \d+ \((\d+d\d+)\) (\w+) damage/.exec(s);
  if (!size || !conds || !(digest || frog)) {
    notes.problem(`${who}: Swallow não reconhecido`);
    return undefined;
  }
  const cap = /up to (two|three|four|five|six) creatures swallowed/.exec(s);
  const out: Json = { maxSize: (size[1] ?? '').toLowerCase(), capacity: cap ? (NUMBERS[cap[1] ?? ''] ?? 1) : 1, conditions: (conds[1] ?? '').split(' and ').map((c) => c.toLowerCase()) };
  if (digest) {
    const damage: Json[] = [{ dice: compactDice(digest[1] ?? ''), type: (digest[2] ?? '').toLowerCase() }];
    if (digest[3]) damage.push({ dice: compactDice(digest[3]), type: (digest[4] ?? '').toLowerCase() });
    out.digest = { damage, at: `turn_${(digest[5] ?? '').toLowerCase()}` };
  } else if (frog) {
    out.digest = { damage: [{ dice: frog[1] ?? '', type: (frog[2] ?? '').toLowerCase() }], at: 'turn_end' };
  }
  const reg = /takes (\d+) damage or more on a single turn from (?:the swallowed creature|a creature inside it), the [\w -]+ must succeed on a DC (\d+) Constitution saving throw/.exec(s);
  if (reg) out.note = `Se sofrer ${reg[1] ?? ''} de dano ou mais num turno de quem engoliu: salvaguarda de CON CD ${reg[2] ?? ''} no fim do turno, ou regurgita (Caído, perto dele); morto, o engolido sai pelo corpo`;
  else if (frog) out.note = 'Só no fim do próximo turno do sapo; se o dano não matar, o sapo cospe o alvo (o mestre tira as condições)';
  else out.note = 'Morto o monstro, o engolido sai pelo corpo, Caído';
  return out;
}

function parseAction(notes: Notes, lookups: ConvertLookups, who: string, entry: Json, body: string): Json {
  const first = body.split('\n')[0] ?? '';
  let m = /^(Melee|Ranged|Melee or Ranged) Attack Roll: ([+-]\d+)(?: to hit)?(?: \([^)]*\))?, (.*?)\. Hit: (.*)$/.exec(first);
  if (m) {
    const kind = ({ Melee: 'melee', Ranged: 'ranged', 'Melee or Ranged': 'melee_or_ranged' } as Record<string, string>)[m[1] ?? ''] ?? 'melee';
    const action: Json = { ...entry, kind: 'attack', attackKind: kind, toHit: Number(m[2]) };
    const reach = /reach (\d+) (?:ft|feet)/.exec(m[3] ?? '');
    const rng = /range (\d+)(?:\/(\d+))? (?:ft|feet)/.exec(m[3] ?? '');
    if (reach) action.reach = Number(reach[1]);
    if (rng) {
      action.range = Number(rng[1]);
      if (rng[2]) action.longRange = Number(rng[2]);
    }
    if ((kind !== 'ranged' && !reach) || (kind !== 'melee' && !rng)) notes.problem(`${who}: alcance não reconhecido: ${m[3] ?? ''}`);
    const hit = m[4] ?? '';
    action.damage = checkDamage(notes, who, parseDamageChain(hit));
    action.onHitConditions = conditionsIn(sentencesOf(hit)[0] ?? '');
    const imposes = imposesIn(hit);
    if (imposes.length > 0) action.imposes = imposes;
    return action;
  }
  const oneLine = body.replace(/\n/g, ' ');
  // A salvaguarda pode vir depois de um texto de movimento; "Strength or Dexterity Saving Throw" e "First Failure" ficam como texto.
  m = /(?<!or )\b(\w+) Saving Throw: DC (\d+), [^.]*?\. Failure: (.*?)(?: Success: (.*))?$/.exec(oneLine);
  if (m && ABILITY_NAMES[m[1] ?? '']) {
    const fail = m[3] ?? '';
    const action: Json = { ...entry, kind: 'save', ability: ABILITY_NAMES[m[1] ?? ''], dc: Number(m[2]), damage: checkDamage(notes, who, parseDamageChain(fail)) };
    action.onSuccess = (m[4] ?? '').startsWith('Half damage') ? 'half' : 'none';
    action.onFailConditions = conditionsIn(fail.split(' Failure or Success:')[0] ?? '');
    // A área de efeito do alvo ("each creature in a 60-foot Cone"; nota 0098).
    const target = /Saving Throw: DC \d+, (.*?)\. Failure:/.exec(flat(body));
    const area = target ? parseArea(target[1] ?? '') : undefined;
    if (area) action.area = area;
    const imposes = imposesIn(fail);
    if (imposes.length > 0) action.imposes = imposes;
    staged(action, fail);
    return action;
  }
  // Duas falhas (notas 0101 e 0145).
  m = /(?<!or )\b(\w+) Saving Throw: DC (\d+), ([^.]*?)\. (?:If [^.]*\. )?First Failure: The target has the (\w+) condition( until the end of its next turn)?/.exec(oneLine);
  const condition = (m?.[4] ?? '').toLowerCase();
  if (m && ABILITY_NAMES[m[1] ?? ''] && CONDITIONS.includes(condition)) {
    const action: Json = {
      ...entry,
      kind: 'save',
      ability: ABILITY_NAMES[m[1] ?? ''],
      dc: Number(m[2]),
      damage: [],
      onSuccess: 'none',
      onFailConditions: [condition],
      imposes: [{ conditions: [condition], ...(m[5] ? { end: 'target_turn_end' } : {}) }],
    };
    const area = parseArea(m[3] ?? '');
    if (area) action.area = area;
    staged(action, oneLine);
    return action;
  }
  if (body.startsWith('The ') && first.includes('casts one of the following spells')) {
    const sc = parseSpellcasting(notes, lookups, who, entry, body);
    if (sc) return sc;
  }
  return { ...entry, kind: 'text' };
}

function hasSpell(lookups: ConvertLookups, actions: Json[], name: string): boolean {
  const id = lookups.spellId(name.replace(/ \(.*/, ''));
  const level = /level (\d)/.exec(name);
  return actions.some((a) => a.kind === 'spellcasting' && (a.spells as Json[]).some((s) => s.spellId === id && (!level || s.level === Number(level[1]))));
}

/** Multiattack como opções de passos (nota 0066). */
function parseMultiattack(notes: Notes, lookups: ConvertLookups, text: string, actions: Json[]): Json | undefined {
  const usable = new Map<string, string>();
  for (const a of actions) if (a.kind === 'attack' || a.kind === 'save') usable.set(String(a.name).split(' (')[0] ?? '', String(a.id));
  const known = new Map<string, Json>();
  for (const a of actions) if (a.kind === 'spellcasting') for (const s of a.spells as Json[]) known.set(String(s.spellId), s);
  const ids = (names: string): string[] => {
    const out: string[] = [];
    for (const raw of names.replace(/\([A-Z]\) /g, '').split(/, or |, and |, | or | and /)) {
      const n = raw.trim().replace(/ on itself$/, '');
      const spell = /^Spellcasting to cast ([^(]+?)(?: \(level (\d) version\))?$/.exec(n);
      const id = usable.get(n);
      if (id !== undefined) out.push(id);
      else if (n === 'Spellcasting') out.push(...[...known.keys()].map((sid) => `spell_${sid}`));
      else if (spell) {
        const sid = lookups.spellId(spell[1] ?? '');
        const k = sid !== undefined ? known.get(sid) : undefined;
        if (!k || (spell[2] && k.level !== Number(spell[2]))) notes.problem(`Multiattack: magia fora do Spellcasting do bloco: ${n}`);
        else out.push(`spell_${String(sid)}`);
      }
    }
    return out;
  };
  const sentences = sentencesOf(text);
  const main = sentences[0] ?? '';
  if (main.includes('as many')) return undefined;
  const options: { steps: Json[] }[] = [];
  const pattern = new RegExp(
    `${NUM} (?:other )?attacks, using (?<combo>[A-Z][^.]*?) in any combination|${NUM} (?<attack>[A-Z][\\w' ]*?) attacks?\\b|\\buses? (?:either )?(?<use>[A-Z][\\w' ]*?(?: \\(level \\d version\\))?(?:, [A-Z][\\w' ]*?)*(?:,? or [A-Z][\\w' ]*?)?)(?<twice> twice)?(?=[.,]|$| and (?:makes|uses|one|two|three))`,
    'g',
  );
  for (const raw of main.split(/, or it makes | or (?=uses [A-Z][\w ]+ twice)/)) {
    const steps: Json[] = [];
    const alternative = raw.replace(/ (?:if available|if it used [^.,]*)/g, '');
    for (const m of alternative.matchAll(pattern)) {
      const word = m[1] ?? m[3];
      const count = word !== undefined ? (NUMBERS[word] ?? 1) : m.groups?.twice ? 2 : 1;
      const chosen = ids(m.groups?.combo ?? m.groups?.attack ?? m.groups?.use ?? '');
      if (chosen.length > 0) steps.push({ count, actions: chosen });
    }
    if (steps.length > 0) options.push({ steps });
  }
  if (options.length === 0) return undefined;
  const result: Json = { options };
  for (const s of sentences.slice(1)) {
    const m = /^It can replace (one attack|two attacks|any attack|the (?<from>[A-Z]\w+) attack) with an? (?:use of )?(?<by>.*?)(?: attack)?(?: if available)?\.$/.exec(s);
    if (!m) continue;
    const by = ids(m.groups?.by ?? '');
    if (by.length === 0) continue;
    const replace: Json = { cost: m[1] === 'two attacks' ? 2 : 1, actions: by };
    replace.max = m[1] === 'any attack' ? (options[0]?.steps ?? []).reduce((sum, x) => sum + Number(x.count), 0) : 1;
    const from = m.groups?.from;
    if (from !== undefined) replace.from = usable.get(from);
    result.replace = replace;
  }
  return result;
}

function parseTop(notes: Notes, who: string, top: string, topLines: string[]): [Json, Record<string, number>] {
  const c: Json = {};
  let m = /\bAC (\d+)\b/.exec(top);
  if (m) c.ac = Number(m[1]);
  else notes.problem(`${who}: sem CA`);
  m = /Initiative ([+-]\d+) \((\d+)\)/.exec(top);
  if (m) {
    c.initiative = Number(m[1]);
    if (Number(m[2]) !== 10 + Number(m[1])) notes.erratum(`${who}: iniciativa ${m[1] ?? ''} (${m[2] ?? ''}): o valor entre parênteses não é 10 + bônus`);
  } else notes.problem(`${who}: sem iniciativa`);
  m = /HP (\d+) \(([\dd +-]+)\)/.exec(top);
  if (m) {
    c.hp = { average: Number(m[1]), formula: compactDice(m[2] ?? '') };
    if (diceAverage(compactDice(m[2] ?? '')) !== Number(m[1])) notes.problem(`${who}: PV ${m[1] ?? ''} não bate com ${m[2] ?? ''}`);
  } else {
    m = /HP (\d+)\b/.exec(top);
    if (m) c.hp = { average: Number(m[1]), formula: m[1] };
    else notes.problem(`${who}: sem PV`);
  }
  m = /Speed (.+?)(?= Initiative | Str \d|$)/.exec(top);
  const speed: Json = {};
  if (m) {
    const speedNotes: string[] = [];
    for (const part of splitList(m[1] ?? '')) {
      const sm = /^(?:(Fly|Swim|Climb|Burrow|Climb or Fly) )?(\d+) ft\.( \(hover\))?(?: \((.+)\))?$/.exec(part);
      if (!sm) {
        notes.problem(`${who}: deslocamento não reconhecido: ${part}`);
        continue;
      }
      if (sm[4] || sm[1] === 'Climb or Fly') {
        speedNotes.push(part);
        continue;
      }
      speed[(sm[1] ?? 'walk').toLowerCase()] = Number(sm[2]);
      if (sm[3]) speed.hover = true;
    }
    if (speedNotes.length > 0) speed.note = speedNotes.join('; ');
    if (speed.walk === undefined) speed.walk = 0;
  }
  c.speed = speed;
  // Às vezes o PDF separa modificador e salvaguarda do valor: os pares órfãos vão, na ordem, para os atributos sem eles.
  const found: [string, string, string][] = [];
  const orphans: [string, string][] = [];
  for (const line of topLines) {
    if (/^(?:[+-]\d+ ?)+$/.test(line)) {
      for (const o of line.matchAll(/([+-]\d+) ([+-]\d+)/g)) orphans.push([o[1] ?? '', o[2] ?? '']);
    } else {
      for (const a of line.matchAll(/\b(Str|Dex|Con|Int|Wis|Cha) ?(\d+)((?: [+-]\d+ [+-]?\d+)?)(?!\d)/g)) found.push([a[1] ?? '', a[2] ?? '', a[3] ?? '']);
    }
  }
  const rows: [string, string, string, string][] = [];
  for (const [ab, score, raw] of found) {
    let pair = raw;
    if (/ \d+$/.test(pair)) {
      notes.erratum(`${who}: salvaguarda de ${ab} sem sinal: ${pair.trim()}`);
      const neg = Number(pair.trim().split(' ')[0]) < 0;
      pair = pair.replace(/ (\d+)$/, neg ? ' -$1' : ' +$1');
    }
    if (pair) {
      const [mod, save] = pair.trim().split(' ');
      rows.push([ab, score, mod ?? '', save ?? '']);
    } else if (orphans.length > 0) {
      const [mod, save] = orphans.shift() ?? ['', ''];
      rows.push([ab, score, mod, save]);
    } else notes.problem(`${who}: ${ab} sem modificador`);
  }
  if (rows.length !== 6 || orphans.length > 0) notes.problem(`${who}: ${String(rows.length)} atributos`);
  const abilities: Record<string, number> = {};
  const saves: Record<string, number> = {};
  for (const [ab, score, mod, save] of rows) {
    const k = ab.toLowerCase();
    abilities[k] = Number(score);
    if (abilityModifier(Number(score)) !== Number(mod)) notes.problem(`${who}: modificador de ${ab} ${mod} não bate com ${score}`);
    saves[k] = Number(save);
  }
  c.abilities = abilities;
  return [c, saves];
}

function parseDetails(notes: Notes, lookups: ConvertLookups, who: string, details: string, c: Json, saves: Record<string, number>, pb: number, unmodeled: ReadonlySet<string>): void {
  const keys = ['Skills', 'Resistances', 'Vulnerabilities', 'Immunities', 'Gear', 'Senses', 'Languages', 'CR'];
  const spots: [number, string][] = [];
  for (const k of keys) for (const m of details.matchAll(new RegExp(`(?:^| )${k} `, 'g'))) spots.push([m.index, k]);
  spots.sort((a, b) => a[0] - b[0]);
  const fields: Record<string, string> = {};
  spots.forEach(([pos, k], i) => {
    const end = spots[i + 1]?.[0] ?? details.length;
    fields[k] = details.slice(pos, end).trim().slice(k.length).trim();
  });
  const abilities = c.abilities as Record<string, number>;
  const effects: Json[] = [];
  const skills: Record<string, number> = {};
  for (const part of splitList(fields.Skills ?? '')) {
    const m = /^(.+?) ([+-]\d+)$/.exec(part);
    const sk = m ? SKILLS[m[1] ?? ''] : undefined;
    if (!m || !sk) {
      notes.problem(`${who}: perícia não reconhecida: ${part}`);
      continue;
    }
    skills[sk] = Number(m[2]);
    const base = abilityModifier(abilities[SKILL_ABILITY[sk] ?? ''] ?? 10);
    if (skills[sk] !== base + pb && skills[sk] !== base + 2 * pb) notes.erratum(`${who}: perícia ${part} não é modificador + proficiência (ou especialização)`);
  }
  const noteList: string[] = [];
  const unmodeledDefense = (text: string): void => {
    if (!unmodeled.has(`${who}|${text}`)) notes.problem(`${who}: defesa não reconhecida: ${text}`);
    noteList.push(text);
  };
  const defense = (kind: string, key: string, values: string[], part: string): boolean => {
    const m = /^(\w+)(?: \((.+)\))?$/.exec(part);
    if (!m || !values.includes((m[1] ?? '').toLowerCase())) return false;
    const eff: Json = { type: kind, [key]: (m[1] ?? '').toLowerCase() };
    if (m[2]) eff.note = m[2];
    effects.push(eff);
    return true;
  };
  for (const [kind, field] of [
    ['resistance', 'Resistances'],
    ['vulnerability', 'Vulnerabilities'],
  ] as const) {
    for (const part of splitList(fields[field] ?? '')) if (!defense(kind, 'damageType', DAMAGE_TYPES, part)) unmodeledDefense(`${field}: ${part}`);
  }
  const imm = fields.Immunities ?? '';
  const semi = imm.indexOf(';');
  let dmgPart = semi >= 0 ? imm.slice(0, semi) : imm;
  let condPart = semi >= 0 ? imm.slice(semi + 1) : '';
  if (!condPart && dmgPart && splitList(dmgPart).every((p) => CONDITIONS.includes((p.split(' (')[0] ?? '').toLowerCase()))) {
    condPart = dmgPart;
    dmgPart = '';
  }
  for (const part of splitList(dmgPart)) if (!defense('immunity', 'damageType', DAMAGE_TYPES, part)) unmodeledDefense(`Immunities: ${part}`);
  for (const part of splitList(condPart)) if (!defense('immunity', 'condition', CONDITIONS, part)) unmodeledDefense(`Immunities: ${part}`);
  const sensesField = fields.Senses ?? '';
  const pp = sensesField.indexOf('Passive Perception');
  const sensesText = pp >= 0 ? sensesField.slice(0, pp) : sensesField;
  const passive = pp >= 0 ? sensesField.slice(pp + 'Passive Perception'.length) : '';
  for (const part of splitList(sensesText.trim().replace(/;+$/, ''))) {
    const m = /^(\w+) (\d+) ft\.(?: \((.+)\))?$/.exec(part);
    if (!m || !SENSES.includes((m[1] ?? '').toLowerCase())) {
      notes.problem(`${who}: sentido não reconhecido: ${part}`);
      continue;
    }
    const sense: Json = { type: 'grant_sense', sense: (m[1] ?? '').toLowerCase(), range: Number(m[2]) };
    if (m[3]) sense.note = m[3];
    effects.push(sense);
  }
  const pm = /^\s*(\d+)$/.exec(passive);
  if (pm) {
    c.passivePerception = Number(pm[1]);
    const expected = 10 + (skills.perception ?? abilityModifier(abilities.wis ?? 10));
    if (c.passivePerception !== expected) notes.problem(`${who}: Percepção passiva ${pm[1] ?? ''} não é ${String(expected)}`);
  } else notes.problem(`${who}: sem Percepção passiva`);
  let langs = fields.Languages ?? '';
  const tm = /;?\s*telepathy (\d+) ft\./.exec(langs);
  if (tm) {
    c.telepathy = Number(tm[1]);
    langs = langs.slice(0, tm.index) + langs.slice(tm.index + tm[0].length);
  }
  langs = langs.trim().replace(/;+$/, '').trim();
  if (langs && langs !== 'None') c.languages = langs;
  const gear: Json[] = [];
  for (const part of splitList(fields.Gear ?? '')) {
    const m = /^(.+?)(?: \((\d+)\))?$/.exec(part);
    const name = m?.[1] ?? part;
    const qty = m?.[2] ? Number(m[2]) : undefined;
    const singular = qty !== undefined ? name.replace(/s$/, '') : name;
    const item: Json = { name };
    const id = lookups.itemId(name) ?? lookups.itemId(singular);
    if (id) item.itemId = id;
    if (qty !== undefined) item.quantity = qty;
    gear.push(item);
  }
  if (gear.length > 0) c.gear = gear;
  if (noteList.length > 0) c.notes = noteList;
  const savesOut: Record<string, number> = {};
  for (const [k, v] of Object.entries(saves)) {
    const mod = abilityModifier(abilities[k] ?? 10);
    if (v !== mod) {
      savesOut[k] = v;
      if (v !== mod + pb) notes.problem(`${who}: salvaguarda de ${k} ${v >= 0 ? '+' : ''}${String(v)} não é modificador + proficiência`);
    }
  }
  c.saves = savesOut;
  c.skills = skills;
  c.effects = effects;
}

/** Ordem estável dos campos (a mesma do importador). */
const ORDER = [
  'id',
  'name',
  'size',
  'swarmOf',
  'type',
  'tags',
  'alignment',
  'ac',
  'initiative',
  'hp',
  'speed',
  'abilities',
  'saves',
  'skills',
  'passivePerception',
  'languages',
  'telepathy',
  'gear',
  'cr',
  'xp',
  'lairXp',
  'effects',
  'notes',
  'traits',
  'legendaryActionUses',
  'actions',
];

export interface ConvertMonsterOptions {
  /** Erros conhecidos do texto publicado (o SRD): ficam em `errata`, não em `problems`. */
  knownErrata?: ReadonlySet<string>;
  /** Defesas publicadas que não cabem num efeito, por `"<nome>|<texto>"`: viram nota sem problema. */
  unmodeled?: ReadonlySet<string>;
}

/** Converte o texto de um bloco de monstro (o nome na primeira linha, o tamanho e o tipo na segunda). */
export function convertMonster(raw: string, lookups: ConvertLookups, options: ConvertMonsterOptions = {}): MonsterConversion {
  const notes = new Notes(options.knownErrata ?? new Set());
  const lines = cleanLines(raw);
  const h = lines.findIndex((l) => HEADER.test(l));
  if (h < 1) {
    notes.problem('Não achei a linha do tamanho, do tipo e da tendência ("Large Aberration, Lawful Evil"), com o nome na linha de cima');
    return { creature: undefined, data: undefined, problems: notes.problems, errata: notes.errata };
  }
  const name = lines[h - 1] ?? '';
  const who = name;
  const hm = HEADER.exec(lines[h] ?? '');
  const c: Json = { id: snake(name), name, size: (hm?.[1] ?? '').split(' or ').map((s) => s.toLowerCase()) };
  if (hm?.[2]) {
    c.swarmOf = hm[2].toLowerCase();
    c.type = hm[3] === 'Beasts' ? 'beast' : 'undead';
  } else {
    c.type = (hm?.[4] ?? '').toLowerCase();
    if (hm?.[5]) c.tags = hm[5].split(',').map(snake);
  }
  c.alignment = hm?.[6];
  const body = lines.slice(h + 1);
  const firstSectionAt = body.findIndex((l) => l in SECTIONS);
  const firstSection = firstSectionAt < 0 ? body.length : firstSectionAt;
  const head = body.slice(0, firstSection).join(' ');
  const crm = /CR (\d+(?:\/\d)?) \((?:XP )?([\d,]+)(?: XP)?(?:, or ([\d,]+) in lair)?; PB \+(\d)\)/.exec(head);
  if (!crm) {
    notes.problem(`${who}: ND não reconhecido`);
    return { creature: undefined, data: undefined, problems: notes.problems, errata: notes.errata };
  }
  const cr = parseCr(crm[1] ?? '0');
  const row = CR_TABLE.get(cr < 1 ? cr : Math.trunc(cr));
  if (!row) {
    notes.problem(`${who}: ND ${crm[1] ?? ''} fora da tabela`);
    return { creature: undefined, data: undefined, problems: notes.problems, errata: notes.errata };
  }
  let [xp] = row;
  const [, pb] = row;
  const publishedXp = Number((crm[2] ?? '0').replace(/,/g, ''));
  // ND 0 vale 0 ou 10 XP (p. 256): 0 para quem não tem ataques.
  if (cr === 0 && publishedXp === 0) xp = 0;
  if (publishedXp !== xp) notes.erratum(`${who}: XP ${String(publishedXp)} não é o da tabela de ND (${String(xp)})`);
  if (Number(crm[4]) !== pb) notes.problem(`${who}: PB ${crm[4] ?? ''} não bate com ND ${crm[1] ?? ''}`);
  const splitRe = / (?:Skills|Resistances|Vulnerabilities|Immunities|Gear|Senses) /g;
  splitRe.lastIndex = Math.max(0, head.indexOf('Str '));
  const splitAt = splitRe.exec(head);
  const top = splitAt ? head.slice(0, splitAt.index) : head;
  const details = splitAt ? head.slice(splitAt.index).trim() : '';
  const [stats, saves] = parseTop(notes, who, top, body.slice(0, firstSection));
  Object.assign(c, stats);
  parseDetails(notes, lookups, who, details, c, saves, pb, options.unmodeled ?? new Set());
  c.cr = cr;
  c.xp = xp;
  if (crm[3]) c.lairXp = Number(crm[3].replace(/,/g, ''));

  // Seções de traços e ações: cada entrada começa com "Nome. " ou "Nome (limite). ".
  const traits: Json[] = [];
  const actions: Json[] = [];
  let section: string | undefined;
  let current: { section: string | undefined; name: string; note: string | undefined; body: string } | undefined;
  const entries: NonNullable<typeof current>[] = [];
  const continuation = ['Failure', 'Success', 'Hit:', 'Trigger:', 'Response:'];
  for (const line of body.slice(firstSection)) {
    if (line in SECTIONS) {
      section = line;
      continue;
    }
    const lm = /^Legendary Action Uses: (\d+)(?: \((\d+) in Lair\))?\./.exec(line);
    if (section === 'Legendary Actions' && lm) {
      c.legendaryActionUses = { count: Number(lm[1]), ...(lm[2] ? { lairCount: Number(lm[2]) } : {}) };
      current = undefined;
      continue;
    }
    const em = ENTRY.exec(line);
    const continues = continuation.some((p) => line.startsWith(p));
    if (em && !continues) {
      current = { section, name: em[1] ?? '', note: em[2], body: em[3] ?? '' };
      entries.push(current);
    } else if (current && SPELL_LIST.test(line)) {
      current.body += `\n${line}`;
    } else if (current && !em && SPELL_LIST.test(current.body.split('\n').at(-1) ?? '') && (current.body.endsWith(',') || line.includes(','))) {
      // Lista de magias partida em várias linhas.
      current.body += ` ${line}`;
    } else if (current && (/[.:)]$/.test(line) || continues)) {
      current.body += `\n${line}`;
    } else if (!/^[A-Z][\w'-]*(?: (?:[A-Z][\w'-]*|of))*$/.test(line)) {
      // Só títulos soltos entre blocos ("Black Dragons") podem sobrar; texto com pontuação não.
      notes.problem(`${who}: linha sem entrada: ${line}`);
    }
  }
  const seen = new Set<string>();
  for (const e of entries) {
    const [limit, extra] = parseLimit(e.note);
    const entryName = extra === undefined || limit ? e.name : `${e.name} (${extra})`;
    const base: Json = { id: snake(entryName), name: entryName };
    if (seen.has(String(base.id))) base.id = `${String(base.id)}_${(e.section !== undefined ? SECTIONS[e.section] : null) ?? 'trait'}`;
    seen.add(String(base.id));
    if (limit) base.limit = limit;
    if (extra !== undefined && limit) base.name = `${e.name} (${extra})`;
    const description = e.body;
    if (e.section === 'Traits') {
      const trait: Json = { ...base, description };
      const curated = TRAIT_EFFECTS[e.name];
      if (curated) {
        const hit = curated.map(([effects, evidence]) => ({ effects, m: evidence.exec(description) })).find((x) => x.m !== null);
        if (hit?.m) trait.effects = build(hit.effects, hit.m);
        else notes.problem(`${who} / ${e.name}: traço conhecido com o texto diferente; os efeitos ficam com o mestre`);
      }
      traits.push(trait);
      continue;
    }
    if (e.section === undefined) {
      notes.problem(`${who}: entrada fora de seção: ${e.name}`);
      continue;
    }
    const entry: Json = { ...base, activation: SECTIONS[e.section], description };
    const where = `${who} / ${e.name}`;
    const action = parseAction(notes, lookups, where, entry, description);
    const castName = e.name.split(' (')[0] ?? e.name;
    if (castName === 'Swallow' && (action.kind === 'save' || action.kind === 'text')) {
      const swallow = parseSwallow(notes, where, description);
      if (swallow) action.swallow = swallow;
    }
    const boost = BOOSTS[castName];
    if (boost && action.kind === 'text') {
      const m = boost[1].exec(description);
      if (m) action.boost = build(boost[0], m);
      else notes.problem(`${where}: efeito direto conhecido com o texto diferente; fica com o mestre`);
    }
    if (castName in CAST_ACTIONS && action.kind === 'text') {
      const casts = parseCasts(notes, lookups, where, description);
      if (casts) {
        const note = CAST_ACTIONS[castName] ?? (casts.spells as Json[]).map((x) => CHARM_NOTES[String(x.spellId)]).find((x) => x !== undefined);
        if (note !== undefined) casts.note = note;
        action.casts = casts;
      }
    }
    const reaction = REACTIONS[castName];
    if (reaction && action.kind === 'text') {
      const m = reaction[1].exec(description);
      if (m) action.reaction = build(reaction[0], m);
      else notes.problem(`${where}: reação conhecida com o texto diferente; fica com o mestre`);
    }
    actions.push(action);
  }
  if (traits.length > 0) c.traits = traits;
  for (const a of actions) {
    const legendary = a.activation === 'legendary';
    const description = String(a.description);
    if (legendary && description.replace(/\n/g, ' ').includes("can't take this action again until the start of its next turn")) a.limit = { per: 'turn', count: 1 };
    if (a.kind === 'text' && (String(a.name).startsWith('Multiattack') || legendary)) {
      let text = description.replace(/\n/g, ' ');
      if (legendary) {
        // "casts Command (level 2 version), using the same spellcasting ability as Spellcasting".
        text = text.replace(/casts ([A-Z][\w' ]*?(?: \(level \d version\))?), using the same spellcasting ability as Spellcasting/g, (whole, spell: string) =>
          hasSpell(lookups, actions, spell) ? `uses Spellcasting to cast ${spell}` : whole,
        );
      }
      const multi = parseMultiattack(notes, lookups, text, actions);
      if (multi) a.multiattack = multi;
    }
  }
  c.actions = actions;
  if (actions.length === 0) notes.problem(`${who}: sem ações`);
  const data: Json = {};
  for (const k of ORDER) if (k in c && c[k] !== undefined) data[k] = c[k];
  const parsed = CreatureSchema.safeParse(data);
  if (!parsed.success) notes.problem(`${who}: o resultado não passa no schema (${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')})`);
  return { creature: parsed.success ? parsed.data : undefined, data, problems: notes.problems, errata: notes.errata };
}

