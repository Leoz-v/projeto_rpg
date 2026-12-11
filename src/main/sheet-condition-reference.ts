import { conditionSource, type Condition, type DerivedSheet, type Effect, type SpellPart } from 'rules-engine';
import type { SheetConditionReference } from '../shared/ipc';

// Resumos próprios em pt-BR do Glossário de Regras do SRD 5.2.1 (CC BY 4.0).
// São referência para leitura, não regras executáveis. Ver a atribuição de SRD do app.
const SUMMARIES: Record<Condition, string> = {
  blinded: 'Você não enxerga e falha nos testes que exigem visão. Seus ataques têm Desvantagem; ataques contra você têm Vantagem.',
  charmed: 'Você não pode atacar quem o enfeitiçou nem escolhê-lo como alvo de efeitos nocivos. Essa criatura tem Vantagem nos testes para interagir socialmente com você.',
  deafened: 'Você não ouve e falha nos testes que exigem audição.',
  exhaustion: 'Cada nível impõe −2 aos Testes d20 e reduz seu Deslocamento em 5 ft. O sexto nível é fatal. Um Descanso Longo normalmente remove um nível.',
  frightened: 'Enquanto a fonte do medo estiver à vista, você tem Desvantagem em testes de atributo e jogadas de ataque. Você não pode se aproximar voluntariamente dela.',
  grappled: 'Seu Deslocamento é 0 e não recebe bônus. Seus ataques contra outros alvos têm Desvantagem. Quem o agarra pode arrastá-lo ou carregá-lo, pagando movimento adicional salvo as exceções de tamanho.',
  incapacitated: 'Você não pode falar, agir, usar Ações Bônus ou Reações, e perde a Concentração. Se estiver Incapacitado ao rolar Iniciativa, a rolagem tem Desvantagem.',
  invisible: 'Você tem Vantagem na Iniciativa. Contra quem não o vê, seus ataques têm Vantagem e os ataques contra você têm Desvantagem. Uma criatura que não o vê não pode escolhê-lo como alvo de um efeito que exige visão.',
  paralyzed: 'Você está Incapacitado, tem Deslocamento 0 e falha em salvaguardas de Força e Destreza. Ataques contra você têm Vantagem e acertos feitos a até 5 ft são críticos.',
  petrified: 'Você e seu equipamento não mágico viram matéria sólida inanimada: seu peso aumenta dez vezes e você para de envelhecer. Você está Incapacitado, tem Deslocamento 0 e falha em salvaguardas de Força e Destreza. Ataques contra você têm Vantagem; você resiste a todos os danos e é imune a Envenenado.',
  poisoned: 'Você tem Desvantagem em jogadas de ataque e testes de atributo.',
  prone: 'Você se move rastejando ou gasta metade do Deslocamento para se levantar. Seus ataques têm Desvantagem. Ataques contra você têm Vantagem a até 5 ft e Desvantagem a distâncias maiores.',
  restrained: 'Seu Deslocamento é 0 e não recebe bônus. Seus ataques e salvaguardas de Destreza têm Desvantagem. Ataques contra você têm Vantagem.',
  stunned: 'Você está Incapacitado e falha em salvaguardas de Força e Destreza. Ataques contra você têm Vantagem.',
  unconscious: 'Você está Incapacitado e Caído, tem Deslocamento 0, solta o que segura e não percebe o ambiente. Falha em salvaguardas de Força e Destreza; ataques contra você têm Vantagem e acertos feitos a até 5 ft são críticos.',
};

function references(ids: readonly Condition[]): SheetConditionReference[] {
  return [...new Set(ids)].map(id => ({
    id, name: conditionSource(id).name, terms: [id], summary: SUMMARIES[id],
  }));
}

function effectIds(effect: Effect): Condition[] {
  switch (effect.type) {
    case 'condition': return [effect.condition];
    case 'immunity': return effect.condition ? [effect.condition] : [];
    case 'condition_ward':
    case 'hit_retaliation': return effect.conditions;
    default: return [];
  }
}

export function spellConditionReferences(parts: readonly SpellPart[]): SheetConditionReference[] {
  const ids = parts.flatMap((part): Condition[] => {
    switch (part.kind) {
      case 'attack': return part.onHitConditions;
      case 'save': return [...part.onFailConditions, ...part.onFailEffects.flatMap(effectIds),
        ...part.options.flatMap(option => [...option.effects, ...option.upcast].flatMap(effectIds)),
        ...(part.repeat?.whileCondition ? [part.repeat.whileCondition] : []),
        ...(part.autoSuccessIfImmune ? [part.autoSuccessIfImmune] : [])];
      case 'condition': return part.conditions;
      case 'heal':
      case 'revive': return part.endConditions;
      case 'buff': return [...part.endConditions, ...part.effects.flatMap(effectIds), ...part.upcast.flatMap(effectIds),
        ...part.casterEffects.flatMap(effectIds), ...part.variants.flatMap(variant => variant.effects.flatMap(effectIds)),
        ...part.options.flatMap(option => [...option.effects, ...option.upcast].flatMap(effectIds))];
      case 'cure': return part.options.flatMap(option => option.conditions ?? (option.exhaustion ? ['exhaustion'] : []));
      default: return [];
    }
  });
  return references(ids);
}

/** Only exact derived owner/source combinations, never labels or description keywords. */
export function featureConditionReferences(sheet: Pick<DerivedSheet, 'features' | 'featureUses'>): Record<string, SheetConditionReference[]> {
  const byOrigin = new Map<string, Condition[]>();
  for (const use of sheet.featureUses) {
    if (!use.originFeatureId) continue;
    const key = JSON.stringify([use.source.kind, use.source.id, use.originFeatureId]);
    const ids = use.parts.flatMap((part): Condition[] => {
      if ('conditions' in part) return part.conditions;
      if (part.kind === 'buff') return [...part.effects.flatMap(effectIds), ...(part.endsOn ?? []).flatMap(id => id === 'heavy_armor' ? [] : [id])];
      return [];
    });
    if (ids.length) byOrigin.set(key, [...(byOrigin.get(key) ?? []), ...ids]);
  }
  const result: Record<string, SheetConditionReference[]> = {};
  for (const { source, feature } of sheet.features) {
    const key = JSON.stringify([source.kind, source.id, feature.id]);
    const linked = references([...feature.effects.flatMap(effectIds), ...(byOrigin.get(key) ?? [])]);
    if (linked.length) result[key] = linked;
  }
  return result;
}
