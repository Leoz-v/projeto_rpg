import { type Spell, SpellSchema } from '../schemas/spell';
import { parseArea } from './areas';
import { cleanLines, compactDice, flat, snake } from './text';

/**
 * Colar e converter uma magia (nota 0148): o texto de uma magia no formato do
 * SRD 5.2.1 vira os dados dela, com as mesmas regras de
 * `srd-source/tools/import_spells.py` (um teste confere que as 339 magias do
 * SRD chegam ao mesmo JSON, menos a curadoria). A resolução (o ataque ou a
 * salvaguarda, o dano, a cura e as condições) vem como sugestão, lida das
 * frases de sempre do SRD, para o usuário revisar: no SRD ela é curada à mão.
 */

type Json = Record<string, unknown>;

export interface SpellConversion {
  /** A magia validada pelo schema, com a sugestão, se o texto deu uma. */
  spell: Spell | undefined;
  /** Os dados como lidos, antes do schema (para o formulário), com a sugestão. */
  data: Json | undefined;
  /** Os campos de `data` que são sugestão, para o editor pedir a confirmação. */
  suggested: string[];
  /** O que o texto não deixou ler. */
  problems: string[];
}

const SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation'];
const HEADER = new RegExp(`^(?:Level ([1-9]) (${SCHOOLS.join('|')})|(${SCHOOLS.join('|')}) Cantrip) \\(([^)]+)\\)$`);
// O SRD às vezes escreve "Component:" no singular.
const FIELDS = /^Casting Time: (.+?) Range: (.+?) Components?: (.+?) Duration: (.+)$/;
const COMPONENTS = /^(V)?(?:, )?(S)?(?:, )?(?:M \((.+)\))?$/;

const ABILITIES: Record<string, string> = { Strength: 'str', Dexterity: 'dex', Constitution: 'con', Intelligence: 'int', Wisdom: 'wis', Charisma: 'cha' };
const DAMAGE_TYPES = ['Acid', 'Bludgeoning', 'Cold', 'Fire', 'Force', 'Lightning', 'Necrotic', 'Piercing', 'Poison', 'Psychic', 'Radiant', 'Slashing', 'Thunder'];
const CONDITIONS = ['Blinded', 'Charmed', 'Deafened', 'Frightened', 'Grappled', 'Incapacitated', 'Invisible', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Stunned', 'Unconscious'];
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const NUM = Object.keys(NUMBERS).join('|');
const DICE = String.raw`\d+d\d+(?: [+-] \d+)?`;
const TYPE = `(?:${DAMAGE_TYPES.join('|')})`;
// "2d8 Poison damage", "Fire damage equal to 3d6 plus your spellcasting ability modifier".
const DAMAGE = new RegExp(String.raw`(?:(${DICE}|\d+) (${TYPE}) damage|(${TYPE}) damage equal to (${DICE})( plus your spellcasting ability modifier)?)`, 'g');
// O tipo à escolha: "3d8 damage of the chosen type", "1d8 damage of a type you choose: Acid, Cold, or Fire".
const CHOSEN = new RegExp(String.raw`(${DICE}) damage of (?:the chosen type|a type you choose: (${TYPE}(?:,? (?:or )?${TYPE})+))`);
const TYPE_LIST = new RegExp(String.raw`[Cc]hoose (${TYPE}(?:,? (?:or )?${TYPE})+)`);
// O dano que vem depois, num turno seguinte: não é o da parte.
const LATER = /^ (?:at the (?:end|start) of its next turn|at the start of each of its turns)/;
const COND = `(?:${CONDITIONS.join('|')})`;
const CONDITION_LIST = new RegExp(String.raw`(can't (?:have|benefit from) the |isn't )?(${COND}(?:(?:,| or| and|, or|, and) (?:the )?${COND})*) conditions?( \(your choice\))?`, 'g');
const UPCAST = 'Using a Higher-Level Spell Slot.';
const UPGRADE = 'Cantrip Upgrade.';

const typesOf = (list: string): string[] => list.split(/,? (?:or )?/).map((t) => t.toLowerCase());

/** O dano de uma frase; dois danos de mesmos dados ligados por "or" são um tipo à escolha (Spirit Guardians). */
function damageIn(region: string, whole: string): Json[] {
  const out: Json[] = [];
  let lastEnd = 0;
  for (const m of region.matchAll(DAMAGE)) {
    const at = m.index;
    if (LATER.test(region.slice(at + m[0].length))) continue;
    const d: Json = m[1] ? { dice: compactDice(m[1]), type: (m[2] ?? '').toLowerCase() } : { dice: compactDice(m[4] ?? ''), type: (m[3] ?? '').toLowerCase() };
    if (m[5]) d.addModifier = true;
    const prev = out[out.length - 1];
    const gap = region.slice(lastEnd, at);
    if (prev && prev.dice === d.dice && / or /.test(gap) && !/[.;]| and /.test(gap)) {
      const types = Array.isArray(prev.type) ? (prev.type as string[]) : [String(prev.type)];
      prev.type = [...types, d.type];
    } else out.push(d);
    lastEnd = at + m[0].length;
  }
  if (out.length > 0) return out;
  const chosen = CHOSEN.exec(region);
  const types = chosen?.[2] ? typesOf(chosen[2]) : typesOf(TYPE_LIST.exec(whole)?.[1] ?? '');
  if (chosen && types.length > 1) out.push({ dice: compactDice(chosen[1] ?? ''), type: types });
  return out;
}

/** As condições de uma frase ("has the Blinded or Deafened condition (your choice)"), menos as negadas. */
function conditionsIn(region: string): { conditions: string[]; choice: boolean } {
  const conditions: string[] = [];
  let choice = false;
  for (const m of region.matchAll(CONDITION_LIST)) {
    if (m[1]) continue;
    for (const c of (m[2] ?? '').match(new RegExp(COND, 'g')) ?? []) if (!conditions.includes(c.toLowerCase())) conditions.push(c.toLowerCase());
    if (m[3]) choice = true;
  }
  return { conditions, choice };
}

/** Até quando a condição dura, pela frase dela. */
function conditionsEnd(region: string): string | undefined {
  if (/until the end of your next turn/.test(region)) return 'caster_turn_end';
  if (/until the start of your next turn/.test(region)) return 'caster_turn_start';
  if (/for the duration|until the spell ends/.test(region)) return 'spell';
  return undefined;
}

/**
 * O acréscimo por círculo do dano: "The damage increases by 1d6", "The Fire
 * damage and the Radiant damage increase by 1d6", "The initial damage", "All
 * the damage", "Both types of damage".
 */
function upcastDamage(damage: Json[], upcast: string): void {
  const typed = new RegExp(String.raw`The (${TYPE} damage(?: and the ${TYPE} damage)*) increases? by (\d+d\d+)`).exec(upcast);
  const any = /\b(?:The|Both types of|All the) (initial |base )?(?:healing and )?damage\b[^.]*? increases? by (\d+d\d+)/.exec(upcast);
  if (!typed && !any) return;
  const types = typed?.[1]?.match(new RegExp(TYPE, 'g'))?.map((t) => t.toLowerCase());
  const initial = any?.[1] === 'initial ';
  const dice = typed?.[2] ?? any?.[2];
  damage.forEach((d, i) => {
    const dt = Array.isArray(d.type) ? (d.type as string[]) : [String(d.type)];
    if (types ? dt.some((t) => types.includes(t)) : !initial || i === 0) d.perSlot = dice;
  });
}

/** A quantidade: alvos a mais por círculo e o máximo de alvos ("Up to six creatures"). */
function targetCount(text: string, upcast: string, projectile: string | undefined): Json | undefined {
  const per = /(?:one additional|one more) ([\w-]+) for each spell slot level above/.exec(upcast);
  if (projectile) {
    const base = new RegExp(String.raw`\b(${NUM}) [\w-]* ?${projectile}s?\b`, 'i').exec(text);
    const n = base ? NUMBERS[(base[1] ?? '').toLowerCase()] : undefined;
    if (n !== undefined) return { base: n, ...(per ? { perSlot: 1 } : {}) };
    return undefined;
  }
  const upTo = new RegExp(String.raw`\b(?:[Uu]p to (${NUM}) creatures|(${NUM}) or fewer creatures)`).exec(text);
  if (upTo) return { base: NUMBERS[upTo[1] ?? upTo[2] ?? ''], ...(per ? { perSlot: 1 } : {}) };
  if (per) return { base: 1, perSlot: 1 };
  return undefined;
}

/** As frases do texto corrido. */
const sentencesOf = (text: string): string[] => text.split(/(?<=[.!?]"?) (?=[A-Z"])/);

/** A frase onde o padrão aparece e as seguintes que a completam ("On a failed save, ..."). */
function region(sentences: string[], pattern: RegExp, follows: RegExp): [string[], RegExpExecArray, number] | undefined {
  for (let i = 0; i < sentences.length; i++) {
    const m = pattern.exec(sentences[i] ?? '');
    if (!m) continue;
    const parts = [(sentences[i] ?? '').slice(m.index)];
    for (let j = i + 1; j < sentences.length && follows.test(sentences[j] ?? ''); j++) parts.push(sentences[j] ?? '');
    return [parts, m, i];
  }
  return undefined;
}

/** A salvaguarda repetida (nota 0144), nas frases de sempre. */
function repeatOf(text: string): Json | undefined {
  const repeat: Json = {};
  const turn = /(?:At|at) the (end|start) of each of its turns(?:,| and each time it takes damage,)? (?:the target |it |the [\w ]+ target )?(?:repeats the save|makes another \w+ saving throw)|makes another \w+ saving throw at the (end|start) of each of its turns|repeats the save at the (end|start) of each of its turns/.exec(text);
  if (turn) repeat.at = (turn[1] ?? turn[2] ?? turn[3]) === 'end' ? 'turn_end' : 'turn_start';
  else if (/can take an action to [\w ]*repeat the save/.test(text)) repeat.at = 'action';
  if (/each time it takes damage, it makes another \w+ saving throw\. The target has Advantage on the save if the save is triggered by damage/.test(text)) repeat.onDamage = 'advantage';
  else if (/Whenever the target takes damage, it repeats the save/.test(text)) repeat.onDamage = 'normal';
  const whileCond = new RegExp(String.raw`A creature (${COND}) by this spell makes another`).exec(text);
  if (whileCond && repeat.at) repeat.whileCondition = (whileCond[1] ?? '').toLowerCase();
  return Object.keys(repeat).length > 0 ? repeat : undefined;
}

const SAVE = new RegExp(String.raw`(?:makes?|succeed on|make) an? (${Object.keys(ABILITIES).join('|')}) saving throw`);
const ATTACK = /\b[Mm]ake (?:an?|one) (melee|ranged) spell attack/;
const HEAL = new RegExp(String.raw`(?:regains? (?:a number of )?Hit Points equal to (${DICE})( plus your spellcasting ability modifier)?|regains? (${DICE}|\d+) Hit Points|restoring (\d+) Hit Points)`);
const TEMP = new RegExp(String.raw`gains? (${DICE}) Temporary Hit Points`);
const EXTRA = new RegExp(String.raw`takes an extra (${DICE}) (${TYPE}) damage`);
// O que completa a salvaguarda: "On a failed save, ...", "A creature takes 2d10 Bludgeoning damage ... on a failed save",
// "While Charmed, the creature has the Incapacitated condition", o sucesso e a Vantagem na salvaguarda.
const SUCCESS = /^On a success/;
const SAVE_FOLLOWS = new RegExp(String.raw`^(?:On a failed save|On a failure|On failed save|While ${COND},|A creature takes [^.]* on a failed save|On a success|It does so with Advantage|The target has Advantage on the save)`);

/**
 * A resolução sugerida (nota 0148): a primeira parte que o texto deixa ler,
 * um ataque de magia, uma salvaguarda, uma cura ou o dano a mais de um
 * golpe; o resto fica com o mestre.
 */
function suggest(description: string, level: number): { resolution: Json[]; cantripUpgrade?: string } {
  const upcastAt = description.indexOf(UPCAST);
  const upgradeAt = description.indexOf(UPGRADE);
  const cut = [upcastAt, upgradeAt].filter((i) => i >= 0);
  const whole = flat(cut.length > 0 ? description.slice(0, Math.min(...cut)) : description);
  const upcast = upcastAt >= 0 ? flat(description.slice(upcastAt)) : '';
  const upgrade = upgradeAt >= 0 ? flat(description.slice(upgradeAt)) : '';
  const sentences = sentencesOf(whole);
  const found = [
    ['attack', region(sentences, ATTACK, /^(?:On a hit|Hit or miss)/)],
    ['save', region(sentences, SAVE, SAVE_FOLLOWS)],
    ['heal', region(sentences, HEAL, /^$/)],
    ['temp', region(sentences, TEMP, /^$/)],
    ['extra', region(sentences, EXTRA, /^$/)],
  ] as const;
  const first = found.filter(([, r]) => r !== undefined).sort((a, b) => (a[1]?.[2] ?? 0) - (b[1]?.[2] ?? 0))[0];
  let part: Json | undefined;
  if (first?.[1]) {
    const [kind, [parts, m]] = [first[0], first[1]];
    const text = parts.join(' ');
    if (kind === 'attack') {
      const hit = /On a hit,.*/.exec(text)?.[0] ?? '';
      const damage = damageIn(hit, whole);
      const projectile = /spell attack for each (\w+)/.exec(text)?.[1];
      const { conditions } = conditionsIn(hit);
      part = { kind: 'attack', attackKind: m[1] };
      if (damage.length > 0) part.damage = damage;
      if (/On a miss,[^.]*half as much/.test(whole)) part.onMiss = 'half';
      if (conditions.length > 0) {
        part.onHitConditions = conditions;
        const end = conditionsEnd(hit);
        if (end) part.conditionsEnd = end;
      }
      const count = projectile ? targetCount(whole, upcast, projectile) : /creates (?:two|one more|an additional)/.test(upgrade) ? { base: 1 } : undefined;
      if (count) part.count = count;
      if (damage.length === 0 && conditions.length === 0) part = undefined;
    } else if (kind === 'save') {
      const failure = parts.filter((x) => !SUCCESS.test(x)).join(' ');
      const damage = damageIn(failure, whole);
      const { conditions, choice } = conditionsIn(failure);
      part = { kind: 'save', ability: ABILITIES[m[1] ?? ''], onSuccess: damage.length > 0 && (/half (?:as much|the)/.test(text) || /On a successful save, [^.]*half (?:as much|the)/.test(whole)) ? 'half' : 'none' };
      if (damage.length > 0) part.damage = damage;
      if (conditions.length > 0) {
        part.onFailConditions = conditions;
        if (choice) part.conditionChoice = true;
        const end = conditionsEnd(failure);
        if (end) part.conditionsEnd = end;
      }
      const repeat = repeatOf(whole);
      if (repeat && conditions.length > 0) part.repeat = repeat;
      const count = targetCount(whole, upcast, undefined);
      if (count) part.count = count;
      if (damage.length === 0 && conditions.length === 0) part = undefined;
    } else if (kind === 'heal') {
      const healing: Json = { dice: compactDice(m[1] ?? m[3] ?? m[4] ?? '') };
      const per = /The healing(?: and damage)? increases? by (\d+d\d+|\d+) for each spell slot level above/.exec(upcast);
      if (per) healing.perSlot = per[1];
      if (m[2]) healing.addModifier = true;
      part = { kind: 'heal', healing };
      const endConditions = new RegExp(String.raw`ends the (${COND}(?:(?:,|, and| and) ${COND})*) conditions?`).exec(whole);
      if (endConditions) part.endConditions = (endConditions[1] ?? '').match(new RegExp(COND, 'g'))?.map((c) => c.toLowerCase());
      const count = targetCount(whole, upcast, undefined);
      if (count) part.count = count;
    } else if (kind === 'temp') {
      const healing: Json = { dice: compactDice(m[1] ?? '') };
      const per = /gains? (\d+) additional Temporary Hit Points for each spell slot level above/.exec(upcast);
      if (per) healing.perSlot = per[1];
      part = { kind: 'heal', healing, temporary: true };
    } else {
      part = { kind: 'damage', damage: [{ dice: compactDice(m[1] ?? ''), type: (m[2] ?? '').toLowerCase() }] };
    }
  }
  if (part && 'damage' in part) upcastDamage(part.damage as Json[], upcast);
  const out: { resolution: Json[]; cantripUpgrade?: string } = { resolution: part ? [part] : [] };
  if (level === 0 && upgrade && part) {
    if (/damage increases/.test(upgrade) && 'damage' in part) out.cantripUpgrade = 'damage';
    else if (part.count) out.cantripUpgrade = 'count';
  }
  return out;
}

/** Only suggest the unambiguous single-sentence self/instantaneous pattern.
 * Multi-target, recurring, conditional, or cross-map teleportation stays manual.
 * The user must review suggestions before publication. */
export function suggestSelfTeleport(description:string, range:string, duration:string):Json|undefined{
  if(range.trim().toLowerCase()!=='self'||duration.trim().toLowerCase()!=='instantaneous')return undefined;
  const m=/^(?:Briefly surrounded by [^.,;]+, )?you teleport up to (\\d{1,5}) (?:feet|ft\\.?) to an unoccupied (?:space|location)(?: that you can see)?\\.?$/i.exec(flat(description).trim());
  if(!m)return undefined;
  const distanceFeet=Number(m[1]);
  if(distanceFeet<1||distanceFeet>10000)return undefined;
  return {kind:'teleport',subject:'self',distanceFeet,requiresSight:/that you can see/i.test(m[0]),requiresUnoccupiedSpace:true};
}

export function convertSpell(raw: string): SpellConversion {
  const problems: string[] = [];
  const lines = cleanLines(raw, { modSave: true });
  const name = lines[0] ?? '';
  const header = HEADER.exec(lines[1] ?? '');
  if (!name || !header) {
    return { spell: undefined, data: undefined, suggested: [], problems: ['A segunda linha precisa ter o círculo, a escola e as classes: "Level 3 Evocation (Sorcerer, Wizard)" ou "Evocation Cantrip (Wizard)"'] };
  }
  const level = header[1] ? Number(header[1]) : 0;
  const school = (header[2] ?? header[3] ?? '').toLowerCase();
  const classes = (header[4] ?? '').split(',').map((c) => snake(c.trim()));
  const body = lines.slice(2);
  // Os campos podem vir partidos em várias linhas: junta até achar "Duration: ...".
  let fieldsText = '';
  let k = 0;
  while (k < body.length) {
    fieldsText = `${fieldsText} ${body[k] ?? ''}`.trim();
    k += 1;
    if (fieldsText.includes('Duration:')) break;
  }
  const f = FIELDS.exec(fieldsText);
  if (!f) return { spell: undefined, data: undefined, suggested: [], problems: [`${name}: campos não reconhecidos (Casting Time, Range, Components, Duration): ${fieldsText.slice(0, 120)}`] };
  let castingTime = (f[1] ?? '').trim();
  const range = (f[2] ?? '').trim();
  const comps = (f[3] ?? '').trim();
  const duration = (f[4] ?? '').trim();
  const ritual = castingTime.endsWith(' or Ritual');
  if (ritual) castingTime = castingTime.slice(0, -' or Ritual'.length);
  const cm = COMPONENTS.exec(comps);
  if (!cm || !(cm[1] || cm[2] || cm[3])) return { spell: undefined, data: undefined, suggested: [], problems: [`${name}: componentes não reconhecidos: ${comps}`] };
  const components: Json = { verbal: Boolean(cm[1]), somatic: Boolean(cm[2]) };
  if (cm[3]) components.material = cm[3];
  const description = body.slice(k).join('\n').trim();
  if (!description) problems.push(`${name}: sem descrição`);
  const data: Json = { id: snake(name), name, level, school, castingTime, range, components, duration };
  if (duration.startsWith('Concentration, ')) data.concentration = true;
  if (ritual) data.ritual = true;
  data.classes = classes;
  data.description = description;
  const suggested: string[] = [];
  const teleport=suggestSelfTeleport(description,range,duration);
  const suggestion = teleport ? {resolution:[teleport]} : suggest(description, level);
  if (suggestion.cantripUpgrade) {
    data.cantripUpgrade = suggestion.cantripUpgrade;
    suggested.push('cantripUpgrade');
  }
  if (suggestion.resolution.length > 0) {
    data.resolution = suggestion.resolution;
    suggested.push('resolution');
  }
  // A área de efeito (nota 0098); a do tamanho de um objeto ou de algo criado é o usuário que tira.
  const area = parseArea(description);
  if (area) data.area = area;
  const parsed = SpellSchema.safeParse(data);
  if (!parsed.success) problems.push(`${name}: o resultado não passa no schema (${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')})`);
  return { spell: parsed.success ? parsed.data : undefined, data, suggested, problems };
}

