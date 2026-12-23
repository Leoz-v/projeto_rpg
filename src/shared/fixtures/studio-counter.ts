/** Interrupção por círculo no formato v1, sem texto de livro. */
export function checkProgram(spellId: string, name: string) {
  const level = { ref: 'event.cast.level' };
  const cancel = { op: 'cancel_cast', target: 'event.cast', refundSlot: false, refundAction: false };
  return {
    version: 1, spellId, source: { name, edition: 'HB' }, baseLevel: 3,
    generation: { kind: 'verified_adapter' }, compatibility: 'replace_resolution',
    cost: { reaction: 1, spellResource: 'normal_cast' },
    capabilities: ['spell_interrupt', 'conditional_branch', 'spellcasting_ability_check'],
    trigger: { event: 'spell_cast_started', stage: 'before_resolution',
      actor: { kind: 'creature', rangeFeet: 60, requiresSight: true } },
    steps: [{
      op: 'branch', condition: { left: level, operator: 'lte', right: { ref: 'cast.slotLevel' } },
      then: [cancel],
      else: [{ op: 'ability_check', actor: 'caster', ability: { ref: 'caster.spellcastingAbility' },
        dc: { base: 10, add: level }, onSuccess: [cancel] }],
    }] as const,
  };
}

export function breakPackage() {
  const name = 'Signal Break';
  const automation = checkProgram('break_spell', name);
  return {
    'manifest.json': { formatVersion: 2, id: 'signal_break', source: 'signal_break', title: name,
      version: '1', ruleset: 'dnd5e-2024', catalog: 'catalog.json', assets: 'assets/index.json',
      report: 'conversion-report.json', dependencies: 'dependencies.json',
      packs: [{ id: 'spells', title: 'Reactions', type: 'spell', count: 1, format: 'rules-engine', path: 'packs/spells.json', supplement: 'supplements/spells.json' }] },
    'assets/index.json': {}, 'dependencies.json': {},
    'catalog.json': { break_spell: { name, collection: 'spells', sourcePack: 'signal', sourceId: 'break_spell', links: {} } },
    'conversion-report.json': { converted: { spells: 1 }, spellAutomation: { version: 1, count: 1, path: 'spell-automation.json' } },
    'packs/spells.json': [{ id: 'break_spell', name, level: 3, school: 'abjuration', castingTime: '1 reaction', range: '60 ft',
      duration: 'Instantaneous', components: { verbal: false, somatic: true }, classes: [],
      description: 'Interrompa uma conjuração visível. Acima do círculo usado, faça um teste do atributo de conjuração contra CD 10 + círculo alvo. A magia anulada mantém os custos.' }],
    'supplements/spells.json': { break_spell: { _id: 'break_spell', flags: { compendiumStudio: { automation } } } },
    'spell-automation.json': { format: 'compendium-studio/spell-automation', version: 1, spells: { break_spell: automation } },
  };
}
