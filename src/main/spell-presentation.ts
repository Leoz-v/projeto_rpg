import { spellAreaDescription, spellTargetParts } from '../shared/spell-target-presentation';
import { spellActivityFormula } from '../shared/spell-activity-formula';
import type { Spell } from 'rules-engine/schemas';
import { resolveSpellParts } from 'rules-engine/spells';
import type { SpellPresentation } from '../shared/ipc';
import { spellConditionReferences } from './sheet-condition-reference';

function templateLabel(area: NonNullable<Spell['area']>): string {
  switch (area.shape) {
    case 'cube': return 'Cubo de ' + String(area.size) + ' ft';
    case 'cone': return 'Cone de ' + String(area.length) + ' ft';
    case 'cylinder': return 'Cilindro de ' + String(area.radius) + ' ft de raio x ' + String(area.height) + ' ft de altura';
    case 'sphere': return 'Esfera de ' + String(area.radius) + ' ft de raio';
    case 'emanation': return 'Emanação de ' + String(area.radius) + ' ft de raio';
    case 'line': return 'Linha de ' + String(area.length) + ' x ' + String(area.width) + ' ft';
  }
}

/** One catalog presentation for character and NPC sheets. Only characters need
 * the entire definition for their existing local choice previews. */
export type SpellComponentExemption = 'all' | 'material';

/** Known block exceptions are explicit in the published prose; do not infer
 * exemptions from creature/spell identity or a missing field. */
export function npcComponentExemption(description: string | undefined, note: string | undefined): SpellComponentExemption | undefined {
  const text = [description, note].filter(Boolean).join(' ');
  if (/\b(?:no (?:spell )?components|without (?:any |spell )?components)\b/i.test(text)) return 'all';
  if (/\b(?:no material components|without material components)\b/i.test(text)) return 'material';
  return undefined;
}

export function presentSpell(spell: Spell, includeDefinition = false, npc?: { level: number; modifier: number; exemption?: SpellComponentExemption },
  classes: readonly { id: string; name: string }[] = []): SpellPresentation {
  const { level, ritual, concentration, school, castingTime, range } = spell;
  const material = npc?.exemption ? undefined : spell.components.material;
  const components = npc?.exemption === 'all' ? 'Sem' : [spell.components.verbal ? 'V' : '', spell.components.somatic ? 'S' : '', material ? 'M' : ''].filter(Boolean).join(', ');
  const parts = resolveSpellParts(spell, { slotLevel: npc?.level ?? spell.level, characterLevel: 1, modifier: npc?.modifier ?? 0 });
  const counts = new Set(parts.flatMap(part => {
    if (!('count' in part) || part.count === undefined) return [];
    const count = part.count;
    if (part.kind === 'attack') return [String(count) + (count === 1 ? ' ataque' : ' ataques')];
    if (part.kind === 'damage') return [String(count) + (count === 1 ? ' aplicação' : ' aplicações')];
    return ['Até ' + String(count) + (count === 1 ? ' alvo' : ' alvos')];
  }));
  const target = spell.area ? ('count' in spell.area && spell.area.count ? String(spell.area.count) + ' x ' : '') + templateLabel(spell.area)
    : counts.size ? [...counts].join(' / ') : spell.range === 'Self' ? 'Pessoal' : undefined;
  const conditions = spellConditionReferences(spell.resolution);
  const damageTypes = [...new Set(spell.resolution.flatMap(part =>
    'damage' in part ? part.damage.flatMap(damage => Array.isArray(damage.type) ? damage.type : [damage.type]) : []))];
  return {
    level, ritual, concentration, school, castingTime, range, components,
    classNames: [...new Set(spell.classes.map(id => classes.find(entry => entry.id === id)?.name ?? id))],
    ...(includeDefinition ? { definition: spell } : { effectDeclarations: spell.resolution }),
    duration: spell.duration, body: spell.description,
    ...(spell.chatDescription === undefined ? {} : { chatDescription: spell.chatDescription }),
    ...(damageTypes.length ? { damageTypes } : {}),
    ...(npc ? { npcDamage: parts.flatMap(part => 'damage' in part ? part.damage.map(({dice,type})=>({dice,type})) : []) } : {}),
    ...(conditions.length ? { conditionReferences: conditions } : {}),
    ...(target !== undefined ? { target } : {}),
    areaDescription:spellAreaDescription(spell.area),
    targetParts:spellTargetParts(spell.resolution,npc?parts:undefined),
    ...(material ? { materials: material, ...(spell.materialRequirements?.length ? { materialRequirements: spell.materialRequirements } : {}) } : {}),
    ...(npc?.exemption ? { componentNote: npc.exemption === 'all' ? 'O bloco dispensa todos os componentes.' : 'O bloco dispensa componentes materiais.' } : {}),
    resolutions: spell.resolution.map((part, index) => {
      const formula = spellActivityFormula(npc ? parts[index] : part);
      return { kind: part.kind, label: part.label, ...(formula ? { formula } : {}), ...(part.kind === 'save' ? { saveAbility: part.ability } : {}) };
    }),
  };
}