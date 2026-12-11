import type { TidyGroupSheetData, TidyGroupSheetProps } from 'tidy5e-sheet';
import { bastionSpecialSlots } from 'rules-engine/bastions';
import { COIN_VALUE_CP, purseInCp } from 'rules-engine/coins';
import type { CharacterSheetView, TableView } from '../../../shared/ipc';
import type { BastionOrder, Intent, PartyGroup } from '../../../shared/protocol';

type Bastion = NonNullable<TidyGroupSheetData['bastions']>[number];
type Update = Parameters<NonNullable<NonNullable<TidyGroupSheetProps['presentationActions']>['onUpdateField']>>[0];
const ORDER: Record<BastionOrder, string> = { Craft:'Fabricar', Empower:'Fortalecer', Harvest:'Colher', Maintain:'Manter', Recruit:'Recrutar', Research:'Pesquisar', Trade:'Comerciar' };
const SIZE = { cramped:'Apertada', roomy:'Espaçosa', vast:'Vasta' } as const;

export function groupWealth(currency: PartyGroup['inventory']['currency']) {
  return { value: purseInCp(currency) / COIN_VALUE_CP.gp, denomination: 'PO' };
}

/** Never show a partial mean as if all group members were observed. */
export function groupAverageLevel(ids: readonly string[], sheets: ReadonlyMap<string, CharacterSheetView> | undefined): number | undefined {
  if (!ids.length || !sheets) return undefined;
  const levels = ids.map(id => sheets.get(id)?.sheet?.level);
  if (levels.some(level => level === undefined)) return undefined;
  return Math.round(levels.reduce<number>((total, level) => total + (level ?? 0), 0) / levels.length * 10) / 10;
}

/** Bastions are public in the VTT protocol, but the group view limits details
 * to the same owner/GM access used by group statistics. Counts are not caps. */
export function projectGroupBastions(group: PartyGroup, view: TableView, sheets?: ReadonlyMap<string, CharacterSheetView>): Bastion[] {
  return Object.values(view.state.bastions ?? {}).flatMap(b => {
    const owner = view.state.characters[b.characterId];
    if (!group.memberIds.includes(b.characterId) || !owner || (view.info.role !== 'gm' && owner.ownerId !== view.info.playerId)) return [];
    const level = sheets?.get(owner.id)?.sheet?.level;
    return [{
      id:b.id, name:b.name, ownerId:b.characterId, ownerName:owner.name, revision:b.revision,
      summary:`Turno ${b.turn} · ${b.facilities.length} instalações`,
      ...(level === undefined ? {} : { level, specialCapacity: bastionSpecialSlots(level) }),
      hirelings:{ count:b.facilities.reduce((n,f)=>n+f.hirelings,0) },
      defenders:{ count:b.facilities.reduce((n,f)=>n+f.defenders,0) },
      facilities:b.facilities.map(f=>({
        id:f.id, name:f.name, kind:f.kind, disabled:f.disabled, building:f.daysRemaining>0,
        subtitle:[f.kind==='special'?'Especial':'Básica',SIZE[f.size],f.daysRemaining>0?`${f.daysRemaining} dias restantes`:undefined].filter(Boolean).join(' · '),
        ...(f.order === null ? {} : { order:{key:f.order,label:ORDER[f.order]} }),
        hirelings:{count:f.hirelings}, defenders:{count:f.defenders},
      })),
    }];
  });
}

export function groupUpdateIntent(group: PartyGroup, request: Update, gm: boolean): Intent | undefined {
  if (!gm || request.groupId !== group.id || request.expectedRevision !== group.revision || typeof request.value !== 'string') return undefined;
  const name = request.field === 'name' ? request.value.trim() : group.name;
  const description = request.field === 'description' ? request.value : group.description;
  if ((request.field !== 'name' && request.field !== 'description') || !name || name.length > 100 || description.length > 4000) return undefined;
  return { kind:'group.update', data:{ groupId:group.id, expectedRevision:group.revision, name, description, memberIds:group.memberIds } };
}
