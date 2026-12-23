// Programas sintéticos com o formato v1 do Studio. Nenhum texto de livro.
export function guardProgram(spellId: string, name: string, ids: string[], value = 3) {
  const expires = { event: 'turn_start', actor: 'caster', occurrence: 'next' };
  const spell = { name: 'Signal', ids };
  return {
    version: 1 as const, spellId, source: { name, edition: 'HB' }, baseLevel: 1,
    generation: { kind: 'verified_adapter' }, compatibility: 'replace_resolution',
    cost: { reaction: 1, spellResource: 'normal_cast' },
    capabilities: ['attack_interrupt', 'timed_effect', 'spell_damage_immunity'],
    trigger: { any: [
      { event: 'attack_hit', target: 'caster', stage: 'before_damage' },
      { event: 'spell_targeted', target: 'caster', spell, stage: 'before_damage' },
    ] },
    steps: [
      { op: 'grant_ac_bonus', target: 'caster', value, expires },
      { op: 'grant_spell_damage_immunity', target: 'caster', spell, expires },
      { op: 'recheck_trigger', target: 'event', includeTriggeringAttack: true },
    ],
  };
}

export function interruptProgram(spellId: string, name: string) {
  return {
    version: 1 as const, spellId, source: { name, edition: 'HB' }, baseLevel: 3,
    generation: { kind: 'verified_adapter' }, compatibility: 'replace_resolution',
    cost: { reaction: 1, spellResource: 'normal_cast' }, capabilities: ['spell_interrupt'],
    trigger: { event: 'spell_cast_started', actor: { kind: 'creature', rangeFeet: 60, requiresSight: true },
      componentsAny: ['verbal', 'somatic', 'material'], stage: 'before_resolution' },
    steps: [{ op: 'saving_throw', target: 'event.actor', ability: 'con', dc: 'caster.spellSaveDc',
      onFailure: [{ op: 'cancel_cast', target: 'event.cast', refundSlot: true, refundAction: false }] }],
  };
}
