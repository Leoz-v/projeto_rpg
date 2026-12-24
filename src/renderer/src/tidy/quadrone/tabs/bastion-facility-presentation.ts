import type { BastionFacilityRecord, BastionOrder, BastionTemplate, BastionTemplateDetails, TidyItemSheetData } from '../host-api';

export const FACILITY_SIZE = { cramped: 'Apertada', roomy: 'Espaçosa', vast: 'Vasta' } as const;
export const FACILITY_ORDER: Record<BastionOrder, string> = { Craft: 'Fabricar', Empower: 'Fortalecer', Harvest: 'Colher', Maintain: 'Manter', Recruit: 'Recrutar', Research: 'Pesquisar', Trade: 'Comerciar' };
export function facilityRewardLabel(reward: BastionTemplateDetails['reward']): string {
  switch (reward.kind) {
    case 'manual': return 'Resultado manual';
    case 'gold': return `${reward.gp} PO`;
    case 'defenders': return `${reward.count} defensor(es)`;
    case 'item': return `${reward.quantity} × ${reward.itemId}`;
  }
}
export function facilityTemplateItem(template: BastionTemplateDetails, id: string): TidyItemSheetData {
  return { id, name: template.name || 'Nova instalação', subtype: 'facility',
    subtitle: `Modelo · ${template.kind === 'basic' ? 'Básica' : 'Especial'} · ${FACILITY_SIZE[template.size]}`,
    description: 'Modelo da campanha. A aquisição copia as regras vigentes para a instalação do personagem.',
    details: { facilityType: template.kind, facilitySize: template.size, minLevel: template.minimumLevel,
      hirelings: template.hirelings, order: template.order ? FACILITY_ORDER[template.order] : undefined,
      'Custo da construção (PO)': template.costGp, 'Duração (dias)': template.days, 'Custo da ordem (PO)': template.orderCostGp, 'Recompensa': facilityRewardLabel(template.reward) },
  };
}
export function facilityItem(facility: BastionFacilityRecord): TidyItemSheetData {
  const template: BastionTemplate | undefined = facility.template;
  return { id: facility.id, name: facility.name, subtype: 'facility',
    subtitle: `${facility.kind === 'basic' ? 'Básica' : 'Especial'} · ${FACILITY_SIZE[facility.size]}`,
    description: facility.notes,
    details: { facilityType: facility.kind, facilitySize: facility.size, minLevel: template?.minimumLevel, hirelings: facility.hirelings, defenders: facility.defenders,
      disabled: facility.disabled, order: facility.order ? FACILITY_ORDER[facility.order] : undefined,
      'Custo (PO)': facility.costGp, 'Dias restantes': facility.daysRemaining,
      'Modelo de origem': template?.name, 'Revisão do modelo': template?.revision,
      'Custo da ordem (PO)': template?.orderCostGp, 'Recompensa': template ? facilityRewardLabel(template.reward) : undefined,
    },
  };
}
export function facilityOperational(facility: BastionFacilityRecord): boolean {
  return !facility.disabled && facility.daysRemaining === 0 && facility.kind === 'special' && facility.hirelings >= Math.max(1, facility.template?.hirelings ?? 1);
}
