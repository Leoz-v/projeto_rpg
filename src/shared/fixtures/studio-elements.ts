// Programas sintéticos com o formato v1 do Studio. Nenhum texto de livro.
export function elementalProgram(spellId: string, name: string) {
  const damageTypes = ['acid', 'cold', 'fire', 'lightning', 'thunder'];
  const damageType = { ref: 'element' };
  const turn = { actor: 'caster', occurrence: 'next' };
  return {
    version: 1 as const, spellId, source: { name, edition: 'HB' }, baseLevel: 1,
    generation: { kind: 'verified_adapter' }, compatibility: 'replace_resolution',
    cost: { reaction: 1, spellResource: 'normal_cast' },
    capabilities: ['damage_interception', 'timed_effect', 'attack_rider'],
    trigger: { event: 'damage_pending', target: 'caster', stage: 'before_apply', damageTypes, positiveDamage: true },
    bindings: { element: { from: 'event.damageTypes', choose: 1, allowed: damageTypes } },
    steps: [
      { op: 'grant_resistance', target: 'caster', damageType, stacking: 'normal_resistance', expires: { event: 'turn_start', ...turn } },
      { op: 'recalculate_damage', target: 'event.damage', damageType, from: 'pre_defense_components', respectOtherDefenses: true },
      { op: 'schedule_rider', target: 'caster', uses: 1, expires: { event: 'turn_end', ...turn },
        trigger: { event: 'attack_hit', actor: 'caster', attackRange: 'melee', turn },
        effect: { op: 'add_attack_damage', target: 'event.target', damageType, dice: '1d6', perSlot: '1d6', critical: 'normal_attack_rules' } },
    ] as const,
  };
}

/** Pacote mínimo para conferir a compilação e a reação em rede. */
export function elementalPackage() {
  const base = { level: 1, components: { verbal: true, somatic: true }, classes: [] };
  const spells = [
    { ...base, id: 'flash', name: 'Signal Flash', school: 'evocation', castingTime: '1 action', range: '60 ft',
      duration: 'Instantaneous', description: 'Uma criatura sofre 1d6 de fogo e 1d4 de frio.' },
    { ...base, id: 'coil', name: 'Signal Coil', school: 'abjuration', castingTime: '1 reaction', range: 'Self',
      duration: '1 round', description: 'Resista a um elemento até o início do próximo turno. No primeiro acerto corpo a corpo desse turno, some 1d6 do mesmo tipo por círculo.' },
  ];
  const programs = {
    flash: { version: 1, spellId: 'flash', source: { name: 'Signal Flash', edition: 'HB' }, baseLevel: 1,
      compatibility: 'replace_resolution', generation: { kind: 'native_damage' }, cost: { action: 1, spellResource: 'normal_cast' },
      capabilities: ['deal_damage'], trigger: { event: 'spell_cast', actor: 'caster' },
      steps: [{ op: 'deal_damage', target: 'cast.targets', damage: [{ dice: '1d6', type: 'fire' }, { dice: '1d4', type: 'cold' }] }] },
    coil: elementalProgram('coil', 'Signal Coil'),
  };
  return {
    'manifest.json': { formatVersion: 2, id: 'signal_elements', source: 'signal_elements', title: 'Signal Elements',
      version: '1', ruleset: 'dnd5e-2024', catalog: 'catalog.json', assets: 'assets/index.json',
      report: 'conversion-report.json', dependencies: 'dependencies.json',
      packs: [{ id: 'spells', title: 'Elements', type: 'spell', count: 2, format: 'rules-engine', path: 'packs/spells.json', supplement: 'supplements/spells.json' }] },
    'assets/index.json': {}, 'dependencies.json': {},
    'catalog.json': Object.fromEntries(spells.map(s => [s.id, { name: s.name, collection: 'spells', sourcePack: 'signal', sourceId: s.id, links: {} }])),
    'conversion-report.json': { converted: { spells: 2 }, spellAutomation: { version: 1, count: 2, path: 'spell-automation.json' } },
    'packs/spells.json': spells,
    'supplements/spells.json': Object.fromEntries(Object.entries(programs).map(([_id, automation]) => [_id, { _id, flags: { compendiumStudio: { automation } } }])),
    'spell-automation.json': { format: 'compendium-studio/spell-automation', version: 1, spells: programs },
  };
}
