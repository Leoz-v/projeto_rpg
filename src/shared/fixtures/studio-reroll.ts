export function shiftPackage() {
  const name = 'Signal Shift';
  const automation = rerollProgram('shift', name);
  return {
    'manifest.json': { formatVersion: 2, id: 'signal_shift', source: 'signal_shift', title: name,
      version: '1', ruleset: 'dnd5e-2024', catalog: 'catalog.json', assets: 'assets/index.json',
      report: 'conversion-report.json', dependencies: 'dependencies.json',
      packs: [{ id: 'spells', title: 'Reactions', type: 'spell', count: 1, format: 'rules-engine', path: 'packs/spells.json', supplement: 'supplements/spells.json' }] },
    'assets/index.json': {}, 'dependencies.json': {},
    'catalog.json': { shift: { name, collection: 'spells', sourcePack: 'signal', sourceId: 'shift', links: {} } },
    'conversion-report.json': { converted: { spells: 1 }, spellAutomation: { version: 1, count: 1, path: 'spell-automation.json' } },
    'packs/spells.json': [{ id: 'shift', name, level: 1, school: 'enchantment', castingTime: '1 reaction', range: '60 ft',
      duration: 'Instantaneous', components: { verbal: true, somatic: false }, classes: [],
      description: 'Reaja ao sucesso de uma criatura à vista. Ela rola outro d20 e mantém o menor. Outra criatura pode receber Vantagem uma vez em até dez rodadas.' }],
    'supplements/spells.json': { shift: { _id: 'shift', flags: { compendiumStudio: { automation } } } },
    'spell-automation.json': { format: 'compendium-studio/spell-automation', version: 1, spells: { shift: automation } },
  };
}

/** Programa sintético de interrupção, no formato v1 do Studio. */
export function rerollProgram(spellId: string, name: string) {
  const rolls = ['attack', 'check', 'save'];
  const actor = { kind: 'creature', rangeFeet: 60, requiresSight: true };
  return {
    version: 1, spellId, source: { name, edition: 'HB' }, baseLevel: 1,
    generation: { kind: 'verified_adapter' }, compatibility: 'replace_resolution',
    cost: { reaction: 1, spellResource: 'normal_cast' },
    capabilities: ['successful_roll_interrupt', 'lower_d20_reroll', 'one_use_advantage'],
    trigger: { event: 'roll_resolved', outcome: 'success', rolls, actor, stage: 'before_consequences' },
    steps: [
      { op: 'reroll_d20', target: 'event.roll', dice: '1d20', keep: 'lower', preserveOtherModifiers: true, recheckOutcome: true },
      { op: 'grant_roll_advantage', target: { ...actor, choose: 1, optional: true, differentFrom: 'event.actor', allowCaster: true },
        rolls, uses: 1, expires: { seconds: 60 }, stacking: { mode: 'nonstacking', key: 'silvery_barbs' } },
    ] as const,
  };
}
