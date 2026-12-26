import type { DerivedSheet } from 'rules-engine';
import { availableSpellSlots, NO_SPELL_SLOTS_SPENT } from 'rules-engine/spell-slots';
import { spellSourceAbilities, sourceClassId, sourceGrantName } from '../../../../../shared/spell-source-routes';
import type { TidyCharacterContext } from '../types';
import type { TidySpellCastingProfile, TidySpellResourceRow, TidyItemSheetData } from '../host-api';

type Header = NonNullable<TidyItemSheetData['spellHeader']>;
type Resource = NonNullable<Header['uses']>;
const RECOVERY: Readonly<Record<string,string>> = {
  short_rest: 'Descanso curto ou longo', long_rest: 'Descanso longo', short_rest_one: '1 por descanso curto',
  turn_start: 'Início do turno', dawn: 'Amanhecer', manual: 'Recuperação manual',
};

export function characterSpellCasting(ctx: TidyCharacterContext, id: string, sourceKey: string | undefined, level: number | undefined) {
  // The adapter receives a full host-derived sheet; never infer source
  // abilities or balances from names or the spell's catalogue classes.
  const casting = (ctx.sheet as unknown as DerivedSheet).spellcasting;
  const classId = sourceClassId(sourceKey);
  const name = sourceGrantName(sourceKey);
  const klass = casting.classes.find(c => c.classId === classId);
  const allGrants = (casting.granted ?? []).filter(g => g.spellId === id);
  const grants = name === undefined ? [] : allGrants.filter(g => g.source.name === name);
  const neutral = classId === undefined && name === undefined;
  const classes = neutral ? casting.classes.filter(c => c.cantrips?.includes(id) || c.spells?.includes(id)) : klass ? [klass] : [];
  const profiles: TidySpellCastingProfile[] = [
    ...classes.flatMap(c => c.ability && c.attack && c.saveDc ? [{
      source: ctx.sheetView.names?.[c.classId] ?? c.classId, ability: c.ability, saveDc: c.saveDc.total, attackBonus: c.attack.total,
    }] : []),
    ...(neutral ? allGrants : grants).flatMap(g => g.ability && typeof g.saveDc === 'number' && typeof g.attackBonus === 'number'
      ? [{ source: g.source.name, ability: g.ability, saveDc: g.saveDc, attackBonus: g.attackBonus }] : []),
  ];
  const unique = [...new Map(profiles.map(profile => [JSON.stringify(profile), profile])).values()];
  const known = casting.castable?.find(spell => spell.spellId === id);
  const permits = (mode: 'free'|'slots'|'ritual') => {
    if (!known?.casters?.length) return false;
    const allowed = spellSourceAbilities(casting, id, sourceKey, mode);
    return allowed === undefined || allowed.length > 0;
  };
  const free = known?.free;
  const slots = known?.slots === true && permits('slots');
  const ritual = known?.ritual === true && known.level > 0 && permits('ritual');
  const resources: TidySpellResourceRow[] = [];
  const methodNames: string[] = [];
  let uses: Resource | undefined;
  const pools = availableSpellSlots({ slots: casting.slots ?? [], pactSlots: casting.pactSlots }, ctx.character.spellSlotsSpent ?? NO_SPELL_SLOTS_SPENT);
  const pact = klass && level !== undefined && level > 0 && ctx.sheetView.pactClassIds?.includes(klass.classId) ? pools.pact : undefined;
  const grantAtWill = grants.length > 0 && grants.every(g => g.uses === 'at_will');
  const grantLimited = grants.length > 0 && grants.every(g => typeof g.uses === 'object' && g.uses !== null);
  const sourceItem = grants.length === 1 && grants[0]?.source.kind === 'item' ? grants[0].source.name : undefined;
  const method: Header['method'] = pact ? 'pact' : grantAtWill ? 'atwill' : grantLimited ? 'limited' : klass || grants.length ? 'spell' : undefined;
  if (free && permits('free')) {
    if (free === 'cantrip' || free === 'at_will') {
      const label = free === 'cantrip' ? 'Truque' : 'À vontade';
      methodNames.push(label); resources.push({ label, note: 'Sem gastar espaço ou uso' });
    } else {
      const resource = (ctx.sheet as unknown as DerivedSheet).resources?.find(r => r.id === free.resourceId);
      methodNames.push('Uso sem espaço');
      if (resource) {
        const balance = Math.max(0, resource.max - (ctx.character.resourcesSpent[resource.id] ?? 0));
        const recovery = RECOVERY[resource.recharge] ?? resource.recharge;
        uses = { available: balance, max: resource.max, recovery };
        resources.push({ label: resource.name || 'Usos sem espaço', available: balance, max: resource.max, recovery,
          note: allGrants.length > 1 || free.resourceId !== 'spell_' + id ? 'Reserva compartilhada do personagem' : 'Uso da magia' });
      }
    }
  }
  if (slots && level !== undefined) {
    const eligible = pools.levels.filter(pool => pool.level >= level);
    if (eligible.length) methodNames.push('Espaços de magia');
    for (const pool of eligible) resources.push({ label: pool.level + 'º círculo', available: pool.available, max: pool.total, recovery: 'Descanso longo', note: 'Espaços compartilhados' });
    if (pools.pact && pools.pact.level >= level) {
      methodNames.push('Magia de pacto');
      const balance = { available: pools.pact.available, max: pools.pact.total, recovery: 'Descanso curto ou longo' };
      resources.push({ label: 'Pacto · ' + pools.pact.level + 'º círculo', ...balance, note: 'Reserva compartilhada' });
      if (pact && !uses) uses = balance;
    }
  }
  if (ritual) { methodNames.push('Ritual'); resources.push({ label: 'Ritual', note: 'Sem espaço · +10 min' }); }
  if (!resources.length && (klass || grants.length)) resources.push({ label: 'Disponibilidade', note: klass?.preparedSpellIds && !klass.preparedSpellIds.includes(id) && level !== 0 ? 'Não preparada nesta origem' : 'Nenhuma reserva de conjuração compatível nesta origem' });
  const methodText = methodNames.length ? methodNames.join(' / ') : level === 0 && (klass || grants.length) ? 'Truque'
    : method === 'pact' ? 'Magia de pacto' : method === 'limited' ? 'Usos limitados' : method === 'atwill' ? 'À vontade'
    : method === 'spell' ? 'Espaços de magia' : undefined;
  const profile = unique.length === 1 ? unique[0] : undefined;
  return { klass, grants, pact, sourceItem, method, methodText, uses, resourceRows: resources, castingProfiles: unique, profile };
}
